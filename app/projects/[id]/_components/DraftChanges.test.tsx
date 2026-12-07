import { describe, it, expect, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import type { ChangeTurn, ChangeTurnsResult } from "@/types/spine";
import DraftChanges, { type DraftChangesProps } from "./DraftChanges";

const turn = (over: Partial<ChangeTurn>): ChangeTurn => ({
  turn_id: "t1",
  kind: "edit",
  import_review: false,
  step_id: null,
  phase: null,
  loop_key: null,
  started_at: "2026-12-01T01:00:00.000Z",
  at: "2026-12-01T01:00:00.000Z",
  by: "u1",
  by_name: "Quỳnh",
  cr_id: null,
  txns: ["x"],
  sections: ["fixed:2.1"],
  counts: { added: 0, changed: 1, removed: 0 },
  summary: [{ kind: "update", collection: "actors", id: "A01", title_vi: "Founder · tên" }],
  undone: false,
  ...over,
});

const DATA: ChangeTurnsResult = {
  turns: [
    turn({ turn_id: "t1", kind: "step", step_id: "S-3.1", phase: "S-3", sections: ["fixed:2.1", "fixed:2.2"] }),
    turn({ turn_id: "t5", kind: "edit", undone: true }),
    turn({ turn_id: "t7", kind: "undo" }),
  ],
  import_seed_at: "2026-11-30T00:00:00.000Z",
  sections_since_import: ["fixed:2.1", "fixed:3.1"],
};

const setup = (over: Partial<DraftChangesProps> = {}) => {
  const props: DraftChangesProps = {
    data: DATA,
    loading: false,
    error: null,
    loadDetail: vi.fn().mockResolvedValue([{ seq: 1, op: "set", path: "actors[id=A01].name", before: "Founder", value: "Owner", at: "x" }]),
    selected: null,
    showSinceImport: false,
    onSelect: vi.fn(),
    onToggleSinceImport: vi.fn(),
    sectionName: (id) => (id === "fixed:2.2" ? undefined : `§${id}`),
    screenName: () => undefined,
    ...over,
  };
  renderWithIntl(<DraftChanges {...props} />);
  return props;
};

describe("DraftChanges", () => {
  it("nhóm theo giai đoạn, nhãn Sửa trực tiếp / Hoàn tác / đã hoàn tác, không lộ mã bước", () => {
    setup();
    expect(screen.getByText("Sửa trực tiếp")).toBeInTheDocument();
    expect(screen.getByText("Hoàn tác")).toBeInTheDocument();
    expect(screen.getByText("đã hoàn tác")).toBeInTheDocument();
    expect(screen.queryByText(/S-3\.1/)).toBeNull();
  });

  it("chọn lượt ⇒ báo các mục cần tô; lượt đã hoàn tác ⇒ không tô", () => {
    const props = setup();
    fireEvent.click(screen.getAllByRole("button", { expanded: false })[2]);
    expect(props.onSelect).toHaveBeenLastCalledWith("t1", ["fixed:2.1", "fixed:2.2"]);
    fireEvent.click(screen.getByText("Sửa trực tiếp").closest("button")!);
    expect(props.onSelect).toHaveBeenLastCalledWith("t5", []);
  });

  it("lượt đang mở tải trước → sau và báo mục đã bị xoá; Esc bỏ chọn", async () => {
    const props = setup({ selected: "t1" });
    await waitFor(() => expect(screen.getByText(/Founder → Owner/)).toBeInTheDocument());
    expect(props.loadDetail).toHaveBeenCalledWith("t1");
    expect(screen.getByText("1 mục đã bị xoá sau đó")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(props.onSelect).toHaveBeenCalledWith(null, []);
  });

  it("dự án nhập file: nút so với file tải lên tô sections_since_import", () => {
    const props = setup();
    fireEvent.click(screen.getByRole("button", { name: /so với file tải lên \(2 mục\)/ }));
    expect(props.onToggleSinceImport).toHaveBeenCalledWith(true, ["fixed:2.1", "fixed:3.1"]);
  });
});
