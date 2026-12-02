/** Khối "Hình gốc sẽ đổi": mỗi hình có ảnh gốc + sơ đồ sau CR để so, nút Thay / Giữ từng chỗ và cả khối. */
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { CrLocation } from "@/types/change-request";
import type { CrChat } from "../../hooks/mode1/useCrChat";
import OriginalDiagramGroup from "./OriginalDiagramGroup";

const fetchImage = vi.fn();
vi.mock("@/lib/api/change-requests", () => ({ fetchCrDiagramImage: (...args: unknown[]) => fetchImage(...args) }));

const image = { kind: "image", text: "Figure 2 - Use case", rows: null, image_ref: "word/media/image2.png", diagram: { kind: "usecase" } };
const loc = (id: string): CrLocation =>
  ({
    location_id: id,
    found_by: ["diagram"],
    conclusion: "edit",
    current_text: JSON.stringify({ blocks: [image] }),
    proposal: { old_text: JSON.stringify({ blocks: [image] }), new_text: JSON.stringify({ blocks: [{ ...image, image_ref: null }] }), spine_ops: [] },
  }) as unknown as CrLocation;

const chat = (over: Partial<CrChat> = {}) =>
  ({
    detail: { change_request: { cr_id: "CR-004" } },
    busy: null,
    isAccepted: () => false,
    accept: vi.fn(),
    acceptMany: vi.fn(),
    reject: vi.fn(),
    rejectMany: vi.fn(),
    ...over,
  }) as unknown as CrChat;

beforeEach(() => {
  fetchImage.mockReset();
  fetchImage.mockImplementation(async (_p: string, _c: string, _l: string, q: { variant: string; part: number }) => ({
    url: `blob:${q.variant}-${q.part}`,
    parts: q.variant === "after" ? 2 : 1,
  }));
});

describe("OriginalDiagramGroup", () => {
  it("mỗi hình: ảnh gốc + đủ các phần của sơ đồ sau CR", async () => {
    renderWithIntl(<OriginalDiagramGroup projectId="p1" locations={[loc("L1")]} chat={chat()} />);
    expect(screen.getByText("Hình gốc sẽ đổi (1)")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByAltText("Ảnh gốc: Sơ đồ use case")).toHaveAttribute("src", "blob:original-0"));
    expect(screen.getByAltText("Sơ đồ use case sau change request (1/2)")).toHaveAttribute("src", "blob:after-0");
    expect(screen.getByAltText("Sơ đồ use case sau change request (2/2)")).toHaveAttribute("src", "blob:after-1");
    expect(fetchImage).toHaveBeenCalledWith("p1", "CR-004", "L1", expect.objectContaining({ kind: "usecase", owner: null, variant: "original" }));
  });

  it("hai hình gốc cùng loại và cùng chủ trong một vị trí ⇒ một thẻ, không trùng key", async () => {
    const second = { ...image, text: "Figure 3 - Use case", image_ref: "word/media/image3.png" };
    const two = {
      ...loc("L1"),
      proposal: { old_text: JSON.stringify({ blocks: [image, second] }), new_text: JSON.stringify({ blocks: [] }), spine_ops: [] },
    } as unknown as CrLocation;
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderWithIntl(<OriginalDiagramGroup projectId="p1" locations={[two]} chat={chat()} />);
    await waitFor(() => expect(screen.getByAltText("Ảnh gốc: Sơ đồ use case")).toHaveAttribute("src", "blob:original-0"));
    expect(screen.getAllByAltText("Ảnh gốc: Sơ đồ use case")).toHaveLength(1);
    expect(error.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
    error.mockRestore();
  });

  describe("FLF-511: mỗi hình gốc một chỗ", () => {
    const slotBlock = (members: string[], imageRef: string | null, caption: string) => [
      { kind: "image", text: "", rows: null, image_ref: imageRef, diagram: { kind: "usecase", source_hash: "h", members, role: "usecase", caption } },
      { kind: "paragraph", text: caption, rows: null, image_ref: null },
    ];
    const slotLoc = (oldBlocks: unknown[], newBlocks: unknown[]): CrLocation =>
      ({
        location_id: "L1",
        path: "custom_sections[id=CS04]",
        found_by: ["diagram"],
        conclusion: "edit",
        current_text: JSON.stringify({ blocks: oldBlocks }),
        proposal: { old_text: JSON.stringify({ blocks: oldBlocks }), new_text: JSON.stringify({ blocks: newBlocks }), spine_ops: [] },
      }) as unknown as CrLocation;
    const oldBlocks = [...slotBlock(["UC01"], "word/media/a.png", "Use Cases - Authentication"), ...slotBlock(["UC02"], "word/media/b.png", "Use Cases - Attendance")];
    const replacedBlocks = [...slotBlock(["UC01"], null, "Use Cases - Authentication"), ...slotBlock(["UC02", "UC31"], null, "Use Cases - Attendance")];

    it("hai chỗ cùng loại ⇒ hai thẻ, mỗi thẻ lấy ảnh gốc và hình sau CR theo đúng khoá chỗ", async () => {
      const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
      renderWithIntl(<OriginalDiagramGroup projectId="p1" locations={[slotLoc(oldBlocks, replacedBlocks)]} chat={chat()} />);
      await waitFor(() => expect(screen.getAllByAltText("Ảnh gốc: Sơ đồ use case")).toHaveLength(2));
      for (const slot of ["CS04:0", "CS04:1"]) {
        expect(fetchImage).toHaveBeenCalledWith("p1", "CR-004", "L1", expect.objectContaining({ kind: "usecase", variant: "original", slot }));
        expect(fetchImage).toHaveBeenCalledWith("p1", "CR-004", "L1", expect.objectContaining({ kind: "usecase", variant: "after", slot }));
      }
      expect(screen.getByText(/Use Cases - Authentication/)).toBeInTheDocument();
      expect(screen.getByText(/Use Cases - Attendance/)).toBeInTheDocument();
      expect(error.mock.calls.some((c) => String(c[0]).includes("same key"))).toBe(false);
      error.mockRestore();
    });

    it("chỗ hình MỚI do CR thêm ⇒ thêm một thẻ chỉ có hình sau CR, không tải ảnh gốc", async () => {
      const withNew = [...replacedBlocks, ...slotBlock(["UC40"], null, "Use Cases - Exam")];
      renderWithIntl(<OriginalDiagramGroup projectId="p1" locations={[slotLoc(oldBlocks, withNew)]} chat={chat()} />);
      await waitFor(() => expect(screen.getAllByAltText("Sơ đồ use case sau change request (1/2)")).toHaveLength(3));
      expect(screen.getAllByAltText("Ảnh gốc: Sơ đồ use case")).toHaveLength(2);
      expect(screen.getByText(/Use Cases - Exam/)).toBeInTheDocument();
      expect(fetchImage).toHaveBeenCalledWith("p1", "CR-004", "L1", expect.objectContaining({ variant: "after", slot: "CS04:2" }));
      expect(fetchImage).not.toHaveBeenCalledWith("p1", "CR-004", "L1", expect.objectContaining({ variant: "original", slot: "CS04:2" }));
    });

    it("chỉ chỗ có phần tử đổi bị thay ⇒ chỉ một thẻ, hình khác giữ ảnh gốc", async () => {
      const onlyOne = [...oldBlocks.slice(0, 2), ...slotBlock(["UC02", "UC31"], null, "Use Cases - Attendance")];
      renderWithIntl(<OriginalDiagramGroup projectId="p1" locations={[slotLoc(oldBlocks, onlyOne)]} chat={chat()} />);
      await waitFor(() => expect(screen.getAllByAltText("Ảnh gốc: Sơ đồ use case")).toHaveLength(1));
      expect(fetchImage).toHaveBeenCalledWith("p1", "CR-004", "L1", expect.objectContaining({ variant: "original", slot: "CS04:1" }));
      expect(fetchImage).not.toHaveBeenCalledWith("p1", "CR-004", "L1", expect.objectContaining({ slot: "CS04:0" }));
    });
  });

  it("không tải được hình ⇒ báo, vẫn quyết được", async () => {
    fetchImage.mockRejectedValue(new Error("422"));
    const c = chat();
    renderWithIntl(<OriginalDiagramGroup projectId="p1" locations={[loc("L1")]} chat={c} />);
    expect(await screen.findAllByText(/Chưa hiện được hình/)).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Giữ hình gốc" }));
    expect(c.reject).toHaveBeenCalledTimes(1);
  });

  it("nhiều hình chưa quyết ⇒ Thay tất cả / Giữ tất cả cho cả khối", async () => {
    const c = chat();
    renderWithIntl(<OriginalDiagramGroup projectId="p1" locations={[loc("L1"), loc("L2")]} chat={c} />);
    fireEvent.click(screen.getByRole("button", { name: "Thay tất cả (2)" }));
    expect((c.acceptMany as ReturnType<typeof vi.fn>).mock.calls[0][0].map((l: CrLocation) => l.location_id)).toEqual(["L1", "L2"]);
    fireEvent.click(screen.getByRole("button", { name: "Giữ tất cả hình gốc" }));
    expect(c.rejectMany).toHaveBeenCalledTimes(1);
  });

  it("đã đồng ý thay ⇒ nhãn đã quyết thay cho nút", () => {
    renderWithIntl(<OriginalDiagramGroup projectId="p1" locations={[loc("L1")]} chat={chat({ isAccepted: () => true } as Partial<CrChat>)} />);
    const block = screen.getByLabelText("Hình gốc sẽ đổi");
    expect(within(block).getByText("Sẽ thay hình")).toBeInTheDocument();
    expect(within(block).queryByRole("button", { name: "Thay hình" })).not.toBeInTheDocument();
  });
});
