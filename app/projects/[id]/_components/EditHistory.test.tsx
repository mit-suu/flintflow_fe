import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import EditHistory from "./EditHistory";
import type { Change } from "@/types/spine";

vi.mock("next/navigation", () => ({ useParams: () => ({ id: "p1" }) }));

const change = (seq: number, over: Partial<Change> = {}): Change => ({
  projectId: "p1",
  seq,
  txn: `t${seq}`,
  op: "set",
  path: "actors[id=A01].name",
  before: "Admin",
  value: "Owner",
  reason: null,
  at: "2026-10-13T11:00:00.000Z",
  by: "u1",
  step_id: null,
  ...over,
});

describe("EditHistory - truy nguồn thay đổi", () => {
  it("lượt thay đổi đã sửa một comment ⇒ dòng nguồn mở comment; lượt khác không có", () => {
    renderWithIntl(
      <EditHistory
        loading={false}
        onLoad={vi.fn()}
        history={[change(1), change(2, { source_comment: { comment_id: "CM-003", author: { _id: "u2", name: "Lan", email: null }, excerpt: "Sai tên actor" } })]}
      />
    );
    const link = screen.getByRole("link", { name: "Nguồn: CM-003 của Lan: “Sai tên actor”" });
    expect(link).toHaveAttribute("href", "/projects/p1/view?comment=CM-003");
    expect(screen.getAllByText(/^Nguồn: CM-/)).toHaveLength(1);
  });
});
