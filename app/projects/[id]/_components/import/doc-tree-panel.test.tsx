import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl, vietnameseLeftovers } from "@/test/intl";
import type { HeadingMapEntry, StructurePreview, TemplateProfile, TextSection } from "@/types/import";
import DocTreePanel from "./doc-tree-panel";
import { buildDocTree } from "./doc-tree";

type Heading = NonNullable<StructurePreview["headings"]>[number];

const h = (block_id: string, number_label: string, title: string, level: number, section_id: string): Heading => ({ block_id, number_label, title, level, section_id });
const entry = (block_id: string, section_id: string, extra: Partial<HeadingMapEntry> = {}): HeadingMapEntry => ({ block_id, heading_text: block_id, section_id, confidence: 1, detected_by: "style", confirmed: true, ...extra });

const headings: Heading[] = [
  h("c1", "1", "Product Overview", 1, "fixed:1"),
  h("r1", "1.1", "Goals", 2, "slot:goals"),
  h("r2", "1.2", "Release Scope", 2, "slot:scope"),
  h("c4", "4", "Non-functional Requirements", 1, "group:4"),
  h("r8", "4.2.2", "Reliability", 2, "fixed:4.2.2"),
  h("r9", "4.2.4", "Security", 2, "fixed:4.2.4"),
  h("c6", "6", "Cost estimate", 1, "custom:CS03"),
];
const profile: TemplateProfile = {
  doc_version: "1",
  table_map: [],
  language: "en",
  layout: [],
  heading_map: [
    entry("c1", "fixed:1"),
    entry("r1", "slot:goals"),
    entry("r2", "slot:scope", { auto_confirmed: true, alternatives: [{ section_id: "slot:features", score: 0.6, matched_title: "Product functions" }] }),
    entry("c4", "group:4"),
    entry("r8", "fixed:4.2.2"),
    entry("r9", "fixed:4.2.4", { auto_confirmed: true }),
    entry("c6", "custom:CS03"),
  ],
} as TemplateProfile;
const preview: StructurePreview = {
  summary: { present: 4, missing: 1, out_of_scope: 1, kind: "written" },
  resolved_mode: 1,
  intent: "fixed",
  computed_at: "2026-12-03T00:00:00.000Z",
  headings,
  sections: [
    { section_id: "fixed:1", title: "Product Overview", status: "present", order: 0, block_id: "c1" },
    { section_id: "slot:goals", title: "Goals", status: "present", order: 1, block_id: "r1" },
    { section_id: "slot:scope", title: "Release Scope", status: "present", order: 2, block_id: "r2" },
    { section_id: "fixed:4.2.2", title: "Reliability", status: "missing", order: 3, block_id: "r8" },
    { section_id: "fixed:4.2.4", title: "Security", status: "present", order: 4, block_id: "r9" },
    { section_id: "custom:CS03", title: "Cost estimate", status: "out_of_scope", order: 5, block_id: "c6" },
    { section_id: "fixed:2.3", title: "Business rules", status: "missing", order: 6, after_block_id: "c1" },
  ],
};
const text: TextSection[] = [
  { key: "r1", title: "Goals", dropped: false },
  { key: "r9", title: "Security", dropped: true },
] as TextSection[];

const setup = (over: Partial<React.ComponentProps<typeof DocTreePanel>> = {}, locale: "vi" | "en" = "vi") => {
  const onPatch = vi.fn().mockResolvedValue({ ok: true });
  const onDropText = vi.fn().mockResolvedValue(true);
  const nodes = buildDocTree(profile, preview, text);
  const view = renderWithIntl(<DocTreePanel nodes={nodes} playKey="t1" onPatch={onPatch} onDropText={onDropText} {...over} />, locale);
  const row = (key: string) => view.container.querySelector<HTMLElement>(`[data-row="${key}"]`)!;
  return { ...view, onPatch, onDropText, row };
};
/** "Chỉ mục cần xem" bật sẵn khi còn mục đoán / chưa xếp ⇒ tắt để thấy mọi dòng. */
const showAll = () => {
  const only = screen.getByRole("switch");
  expect(only).toBeChecked();
  fireEvent.click(only);
};

describe("DocTreePanel - cây Tài liệu của bạn (business-flow §3.1.2)", () => {
  // Đã xem hiệu ứng ⇒ vào thẳng trạng thái đã lắng
  beforeEach(() => localStorage.setItem("ff:absorb-seen:t1", "1"));

  it("cây theo thứ tự file; mục FlintFlow thêm đứng trong chương của nó, có nhãn mới và không tích / kéo được", () => {
    const { container, row } = setup();
    showAll();
    const keys = [...container.querySelectorAll("[data-row]")].map((r) => r.getAttribute("data-row"));
    expect(keys).toEqual(["c1", "r1", "r2", "added:fixed:2.3", "c4", "r8", "r9", "c6"]);
    expect(row("added:fixed:2.3")).toHaveTextContent("mới");
    expect(row("added:fixed:2.3")).not.toHaveAttribute("draggable", "true");
    expect(row("added:fixed:2.3").getAttribute("title")).toContain("FlintFlow soạn sau khi bấm Bắt đầu");
  });

  it("vệt đoán / chưa rõ có chữ cho trình đọc màn hình (không chỉ màu); dòng có chữ xám nói chỗ của mục", () => {
    const { row } = setup();
    expect(row("r2")).toHaveTextContent("(FlintFlow tự xếp, chờ duyệt)");
    expect(row("r2")).toHaveTextContent(/Tổng quan · /);
    showAll();
    expect(row("r1")).not.toHaveTextContent("(FlintFlow tự xếp, chờ duyệt)");
    expect(row("r1")).toHaveTextContent(/Tổng quan · /);
  });

  it("tích chương ⇒ tích cả cụm; bỏ một mục con ⇒ ô chương nửa chừng; thanh tối hiện Duyệt khi có mục đoán", () => {
    const { row } = setup();
    showAll();
    fireEvent.click(row("c1"));
    expect(screen.getByText("Đã chọn 3")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Duyệt 1/ })).toBeInTheDocument();
    fireEvent.click(row("r1"));
    expect(screen.getByRole("checkbox", { name: "Chọn Product Overview" })).toHaveProperty("indeterminate", true);
  });

  it("Duyệt trên thanh tối ⇒ một lệnh gửi đúng mục đoán về đúng loại đã đoán", async () => {
    const { row, onPatch } = setup();
    showAll();
    fireEvent.click(row("c4"));
    fireEvent.click(screen.getByRole("button", { name: /Duyệt 1/ }));
    await waitFor(() => expect(onPatch).toHaveBeenCalledWith([{ block_id: "r9", section_id: "fixed:4.2.4" }]));
  });

  it("Duyệt hết ⇒ một lệnh cho mọi mục đoán (không dùng confirm_all)", async () => {
    const { onPatch } = setup();
    fireEvent.click(screen.getByRole("button", { name: /Duyệt tất cả/ }));
    await waitFor(() =>
      expect(onPatch).toHaveBeenCalledWith([
        { block_id: "r2", section_id: "slot:scope" },
        { block_id: "r9", section_id: "fixed:4.2.4" },
      ])
    );
  });

  it("Ngoài phạm vi / Đưa vào phạm vi trên thanh tối", async () => {
    const { row, onPatch } = setup();
    showAll();
    fireEvent.click(row("c6"));
    fireEvent.click(screen.getByRole("button", { name: "Đưa vào phạm vi" }));
    await waitFor(() => expect(onPatch).toHaveBeenCalledWith([{ block_id: "c6", scope: "in_scope" }]));
  });

  it("Bỏ chữ trên thanh tối gửi cả tập khoá (giữ mục đã bỏ trước đó); Chọn tất cả rồi Dùng lại gửi tập rỗng", async () => {
    const { row, onDropText } = setup();
    showAll();
    // Không còn nút Dùng lại / Soạn mới tất cả riêng: chỉ qua thanh tối
    expect(screen.queryByRole("button", { name: "Dùng lại tất cả" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Soạn mới tất cả" })).not.toBeInTheDocument();
    fireEvent.click(row("r1"));
    fireEvent.click(screen.getByRole("button", { name: "Soạn mới" }));
    await waitFor(() => expect(onDropText).toHaveBeenCalledWith(["r9", "r1"]));
    await waitFor(() => expect(screen.queryByText(/^Đã chọn/)).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn tất cả" }));
    fireEvent.click(screen.getByRole("button", { name: "Dùng lại" }));
    await waitFor(() => expect(onDropText).toHaveBeenLastCalledWith([]));
  });

  it("Chọn tất cả theo bộ lọc: chỉ tích các mục đang hiện (Chỉ mục cần xem bật sẵn)", () => {
    setup();
    expect(screen.getByRole("switch")).toBeChecked();
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn tất cả" }));
    expect(screen.getByText("Đã chọn 2")).toBeInTheDocument();
  });

  it("thả chương vào một phần của nhóm ⇒ một lệnh cho cả cụm, mục không có phần hợp ở lại + thông báo có Hoàn tác", async () => {
    const { row, container, onPatch } = setup();
    showAll();
    const dt = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "" };
    fireEvent.dragStart(row("c1"), { dataTransfer: dt });
    await act(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    // Tiêu đề chương không hợp sẵn phần nào của Chức năng ⇒ chọn phần trong bảng
    const bin = [...container.querySelectorAll("li")].find((li) => li.textContent?.includes("Chức năng"))!;
    fireEvent.dragOver(bin, { dataTransfer: dt });
    const part = (await screen.findByRole("listbox")).querySelector<HTMLElement>("[data-kind]")!;
    const kind = part.dataset.kind!;
    fireEvent.dragOver(part, { dataTransfer: dt });
    fireEvent.drop(part, { dataTransfer: dt });
    await waitFor(() => expect(onPatch).toHaveBeenCalledTimes(1));
    // Chương nhận đúng phần đã chọn, Release Scope theo gợi ý vào Product functions; Goals không có phần hợp nên không gửi
    expect(onPatch.mock.calls[0][0]).toEqual([
      { block_id: "c1", section_id: kind },
      { block_id: "r2", section_id: "slot:features" },
    ]);
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Đã chuyển 2/3 mục vào Chức năng.");
    expect(status).toHaveTextContent("Goals ở lại: nhóm này không có phần hợp.");
    expect(screen.getByRole("button", { name: "Hoàn tác" })).toBeInTheDocument();
  });

  it("bóng kéo mang màu của dòng: mục đoán vàng", () => {
    const { row } = setup();
    const dt = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "" };
    fireEvent.dragStart(row("r2"), { dataTransfer: dt });
    const ghost = dt.setDragImage.mock.calls[0][0] as HTMLElement;
    expect(ghost.innerHTML).toContain("bg-accent-gold-soft");
  });

  it("lỗi chồng mục ⇒ báo trùng nêu đúng tiêu đề hai heading của file; Xem mục trùng chọn cả hai", async () => {
    const onPatch = vi.fn().mockResolvedValue({ ok: false, overlaps: [{ section_id: "fixed:1", slot_id: "slot:goals" }] });
    const { row } = setup({ onPatch });
    showAll();
    fireEvent.click(row("c4"));
    fireEvent.click(screen.getByRole("button", { name: /Duyệt 1/ }));
    const status = await screen.findByRole("status");
    expect(status).toHaveTextContent("Chưa chuyển được");
    expect(status).toHaveTextContent(/“Product Overview” đang giữ cả phần chứa .+ Đưa thêm “Goals” vào .+ FlintFlow giữ nguyên như cũ/);
    expect(status).not.toHaveTextContent("Chưa lưu được");
    fireEvent.click(screen.getByRole("button", { name: "Xem mục trùng" }));
    // Chọn đúng hai heading (c1 là chương nên hiện chọn một phần)
    expect(await screen.findByText("Đã chọn 2")).toBeInTheDocument();
    expect(row("r1")).toHaveAttribute("aria-pressed", "true");
  });

  it("cặp trùng có sẵn ⇒ nhãn trùng nội dung cố định ở cả hai heading", () => {
    const { row } = setup();
    showAll();
    expect(row("c1")).toHaveTextContent("trùng nội dung");
    expect(row("r1")).toHaveTextContent("trùng nội dung");
    expect(row("r8")).not.toHaveTextContent("trùng nội dung");
  });

  it("mục chưa xếp được ⇒ chip đỏ riêng, tách khỏi chip mục FlintFlow tự xếp; mục đã tự chọn giữ nguyên thì không tính", () => {
    const withUnsure = { ...profile, heading_map: profile.heading_map.map((e) => (e.block_id === "r8" ? { ...e, section_id: "unmapped", confirmed: false } : e)) } as TemplateProfile;
    const nodes = buildDocTree(withUnsure, preview, text);
    const view = renderWithIntl(<DocTreePanel nodes={nodes} playKey="t1" onPatch={vi.fn()} onDropText={vi.fn()} />, "vi");
    expect(screen.getByRole("button", { name: "1 mục chưa xếp được" })).toBeInTheDocument();
    expect(screen.getByText(/2 mục FlintFlow tự xếp, chờ duyệt/)).toBeInTheDocument();
    view.unmount();
    const kept = { ...withUnsure, heading_map: withUnsure.heading_map.map((e) => (e.block_id === "r8" ? { ...e, confirmed: true } : e)) } as TemplateProfile;
    renderWithIntl(<DocTreePanel nodes={buildDocTree(kept, preview, text)} playKey="t1" onPatch={vi.fn()} onDropText={vi.fn()} />, "vi");
    expect(screen.queryByRole("button", { name: /chưa xếp được/ })).not.toBeInTheDocument();
  });

  it("chỉ xem ⇒ không ô tích, không tay nắm, không Giữ / Bỏ chữ", () => {
    const { row } = setup({ readOnly: true });
    showAll();
    expect(row("r1")).not.toHaveAttribute("draggable", "true");
    expect(row("r1")).not.toHaveAttribute("role", "button");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^(Dùng lại|Soạn mới)$/ })).not.toBeInTheDocument();
  });

  it("bản tiếng Anh không sót tiếng Việt", () => {
    const { container } = setup({}, "en");
    expect(vietnameseLeftovers(container)).toEqual([]);
  });
});

describe("DocTreePanel - hiệu ứng cắt / bay", () => {
  beforeEach(() => localStorage.clear());

  it("lần đầu mở ⇒ trang thô + nút Bỏ qua; Bỏ qua ⇒ trạng thái đã lắng, nhớ đã xem", async () => {
    const { row } = setup();
    expect(await screen.findByRole("button", { name: "Bỏ qua hiệu ứng" })).toBeInTheDocument();
    expect(row("r2")).not.toHaveTextContent("(FlintFlow tự xếp, chờ duyệt)");
    fireEvent.click(screen.getByRole("button", { name: "Bỏ qua hiệu ứng" }));
    expect(row("r2")).toHaveTextContent("(FlintFlow tự xếp, chờ duyệt)");
    expect(localStorage.getItem("ff:absorb-seen:t1")).toBe("1");
  });

  it("mở lại lần sau ⇒ không chạy lại; Xem lại ⇒ chạy lại", async () => {
    localStorage.setItem("ff:absorb-seen:t1", "1");
    setup();
    expect(screen.queryByRole("button", { name: "Bỏ qua hiệu ứng" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Xem lại" }));
    expect(await screen.findByRole("button", { name: "Bỏ qua hiệu ứng" })).toBeInTheDocument();
  });
});
