import { screen, within } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import { describe, expect, it } from "vitest";
import type { CrGroup, CrLocation } from "@/types/change-request";
import ChangeGroupPanel from "./ChangeGroupPanel";

const location = (id: string, over: Partial<CrLocation> = {}): CrLocation => ({
  location_id: id,
  path: `x[id=${id}]`,
  section_id: "fixed:1",
  section_title: "Product Overview",
  current_text: "",
  found_by: ["mention"],
  entity_paths: [],
  owner_step: null,
  conclusion: "edit",
  reason: null,
  proposal: { old_text: JSON.stringify({ statement: `old ${id}` }), new_text: JSON.stringify({ statement: `new ${id}` }), comment_text: null, spine_ops: [], assumptions: [] },
  manual: false,
  redo_count: 0,
  verify: null,
  group_id: null,
  ...over,
});

const group = (id: string, location_ids: string[], over: Partial<CrGroup> = {}): CrGroup => ({
  group_id: id,
  title: `Nhóm ${id}`,
  location_ids,
  decision: "approved",
  reason: "Người yêu cầu đã xác nhận ghi vào bản nháp",
  decided_by: "u1",
  decided_at: "2026-11-10T03:00:00.000Z",
  ...over,
});

const LOCATIONS = [
  location("L001"),
  location("L002", { conclusion: "comment", proposal: { old_text: "x", new_text: null, comment_text: "Xác nhận với PM", spine_ops: [], assumptions: [] } }),
  location("L003", { conclusion: null, proposal: null }),
];

const article = (id: string) => screen.getByRole("article", { name: `Nhóm ${id}` });

describe("ChangeGroupPanel - danh sách thay đổi đã ghi, chỉ đọc", () => {
  it("không có nhóm ⇒ không render", () => {
    const { container } = renderWithIntl(<ChangeGroupPanel groups={[]} locations={LOCATIONS} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("mỗi nhóm chỉ liệt kê vị trí của nó: diff cho sửa, comment cho chỉ comment, “-” khi chưa kết luận", () => {
    renderWithIntl(<ChangeGroupPanel groups={[group("G1", ["L001", "L002"]), group("G2", ["L003"])]} locations={LOCATIONS} />);
    expect(screen.getByRole("heading", { name: "Những thay đổi đã ghi (2)" })).toBeInTheDocument();
    const g1 = article("G1");
    // Vị trí hiện theo mục của tài liệu, path Spine để ở tooltip
    expect(within(g1).getByTitle("x[id=L001]")).toHaveTextContent("Product Overview · Sửa");
    // Kiểu so sánh version: chỉ tô từ đổi, phần giữ nguyên để thường
    expect(within(g1).getByText("old").tagName).toBe("DEL");
    expect(within(g1).getByText("new").tagName).toBe("INS");
    expect(within(g1).getByTitle("x[id=L002]")).toHaveTextContent("Product Overview · Chỉ comment");
    expect(within(g1).getByText("Xác nhận với PM")).toBeInTheDocument();
    expect(within(g1).queryByText(/L003/)).not.toBeInTheDocument();
    expect(within(article("G2")).getByTitle("x[id=L003]")).toHaveTextContent("Product Overview · -");
  });

  it("không có nhãn quyết định, lý do tự sinh hay nút duyệt / từ chối trên từng nhóm", () => {
    renderWithIntl(<ChangeGroupPanel groups={[group("G1", ["L001"]), group("G2", ["L003"], { decision: "rejected" })]} locations={LOCATIONS} />);
    expect(screen.queryByText(/Đã duyệt|Chờ duyệt|Từ chối/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Người yêu cầu đã xác nhận/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });
});
