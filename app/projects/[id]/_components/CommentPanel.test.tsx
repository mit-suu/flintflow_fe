import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl as render } from "@/test/intl";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import CommentPanel, { type CommentTab } from "./CommentPanel";
import { readChatCrDraft } from "./mode1/prefill";
import type { SrsComment } from "@/types/comment";
import type { OrgRole } from "@/types/organization";
import { http, HttpResponse } from "msw";
import { API_BASE_URL } from "@/lib/api/client";
import { mockServer } from "@/mocks/server";
import type { OrgMember } from "@/types/organization";

/** Thành viên org + user đang đăng nhập (hook thật đọc token + gọi `/orgs/:id/members`). */
const people = vi.hoisted(() => ({ members: [] as OrgMember[], meId: null as string | null }));
vi.mock("../hooks/useOrgMembers", () => ({ useOrgMembers: () => people }));
const member = (userId: string, name: string, role: OrgMember["role"]): OrgMember => ({ userId, name, email: `${userId}@flintflow.test`, role, joinedAt: "2026-10-01T00:00:00.000Z" });

// Chọn lượt thay đổi / xem thay đổi gọi API thật qua msw
beforeAll(() => mockServer.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  mockServer.resetHandlers();
  people.members = [];
  people.meId = null;
});
afterAll(() => mockServer.close());

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const comment = (over: Partial<SrsComment> = {}): SrsComment => ({
  comment_id: "CM-001",
  version: { source: "baseline", baseline_id: "650000000000000000000001", label: "1.0" },
  anchor: { section_id: "feature:F2", block_index: 0, label: "3.2.4 Cancel booking › Block 1", excerpt: "The customer cancels a booking." },
  author: { _id: "u1", name: "Viewer Lan", email: "lan@example.com" },
  author_role: "viewer",
  text: "Cần nói rõ ai được huỷ.",
  status: "open",
  cr_id: null,
  handled_by: null,
  handled_at: null,
  resolution: null,
  replies: [],
  created_at: "2026-10-08T03:00:00.000Z",
  ...over,
});

const renderPanel = (props: {
  role: OrgRole | null;
  comments?: SrsComment[];
  canCreateCr?: boolean;
  anchorExists?: boolean;
  blocked?: string | null;
  tab?: CommentTab;
}) => {
  const onResolve = vi.fn(async () => {});
  const onReply = vi.fn(async () => {});
  const onLocate = vi.fn();
  const onTabChange = vi.fn();
  render(
    <CommentPanel
      projectId="p1"
      comments={props.comments ?? [comment()]}
      role={props.role}
      canCreateCr={props.canCreateCr ?? true}
      commentBlockedReason={props.blocked ?? null}
      commentOnDraft={false}
      versionLabel="1.0"
      anchorExists={() => props.anchorExists ?? true}
      target={null}
      focus={null}
      highlightId={null}
      tab={props.tab ?? "open"}
      onTabChange={onTabChange}
      onClearFocus={() => {}}
      onCancelTarget={() => {}}
      onPost={async () => {}}
      onReply={onReply}
      onResolve={onResolve}
      onLocate={onLocate}
    />
  );
  return { onResolve, onReply, onLocate, onTabChange, card: screen.queryAllByRole("listitem")[0] };
};

/** Mở menu ✓ (xử lý) của thẻ, trả về menu vừa mở. */
const openResolveMenu = (card: HTMLElement) => {
  fireEvent.click(within(card).getByRole("button", { name: "Xử lý comment" }));
  return screen.getByRole("menu");
};

describe("CommentPanel (UC-49)", () => {
  it("Viewer chỉ có ô trả lời - không nút xử lý, không menu thêm (Tạo CR)", () => {
    const { card } = renderPanel({ role: "viewer" });
    expect(within(card).getByRole("combobox", { name: "Trả lời…" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Xử lý comment" })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Thêm thao tác" })).not.toBeInTheDocument();
  });

  it("ô trả lời: bấm vào mới hiện Gửi, gửi đúng comment rồi thu lại", async () => {
    const { card, onReply } = renderPanel({ role: "viewer" });
    const box = within(card).getByRole("combobox", { name: "Trả lời…" });
    expect(within(card).queryByRole("button", { name: "Gửi" })).not.toBeInTheDocument();
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Đồng ý" } });
    fireEvent.click(within(card).getByRole("button", { name: "Gửi" }));
    expect(onReply).toHaveBeenCalledWith("CM-001", { text: "Đồng ý", mention_ids: [] });
    expect(await within(card).findByRole("combobox", { name: "Trả lời…" })).toHaveValue("");
  });

  it("Analyst: menu xử lý ⇒ Đã sửa chọn lượt thay đổi rồi gửi nhánh fixed kèm txn; Giữ nguyên bắt lý do rồi gửi nhánh kept", async () => {
    mockServer.use(
      http.get(`${API_BASE_URL}/projects/:projectId/comments/:commentId/fix-candidates`, () =>
        HttpResponse.json({
          data: [{ txn: "t7", by: { _id: "u2", name: "Lan", email: null }, at: "2026-10-13T12:00:00.000Z", count: 1, changes: [{ projectId: "p1", seq: 3, txn: "t7", op: "set", path: "actors[id=A01].name", before: "A", value: "B", reason: null, at: "2026-10-13T12:00:00.000Z", by: "u2", step_id: null }] }],
          error: null,
        })
      )
    );
    const { card, onResolve } = renderPanel({ role: "analyst" });
    fireEvent.click(within(openResolveMenu(card)).getByRole("menuitem", { name: "Đã sửa" }));
    expect(onResolve).not.toHaveBeenCalled();
    expect(await within(card).findByRole("radio")).toBeChecked();
    fireEvent.click(within(card).getByRole("button", { name: "Xác nhận đã sửa" }));
    expect(onResolve).toHaveBeenCalledWith("CM-001", { kind: "fixed", txn: "t7" });
    // Nút ✓ khoá trong lúc đang gửi; chờ lượt trước xong mới mở lại menu
    await waitFor(() => expect(within(card).getByRole("button", { name: "Xử lý comment" })).toBeEnabled());

    fireEvent.click(within(openResolveMenu(card)).getByRole("menuitem", { name: "Giữ nguyên…" }));
    const save = within(card).getByRole("button", { name: "Lưu lý do" });
    expect(save).toBeDisabled();
    fireEvent.change(within(card).getByLabelText("Vì sao giữ nguyên?"), { target: { value: "Khách chốt giữ nguyên." } });
    fireEvent.click(save);
    expect(onResolve).toHaveBeenLastCalledWith("CM-001", { kind: "kept", reason: "Khách chốt giữ nguyên." });
  });

  it("Tạo CR (menu ⋯) mở form điền sẵn nguồn Viewer comment, người yêu cầu = tác giả, comment_id", () => {
    push.mockClear();
    const { card } = renderPanel({ role: "analyst" });
    fireEvent.click(within(card).getByRole("button", { name: "Thêm thao tác" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Tạo CR từ comment" }));
    const href = push.mock.calls[0][0] as string;
    expect(href.startsWith("/projects/p1?")).toBe(true);
    const prefill = readChatCrDraft(new URL(href, "http://x").searchParams);
    expect(prefill).toMatchObject({
      source: "viewer_comment",
      ref: "CM-001",
      requester: "Viewer Lan",
      comment_id: "CM-001",
    });
    expect(prefill?.text.split("\n")[0]).toBe("CM-001: 3.2.4 Cancel booking › Block 1");
    expect(prefill?.text).toContain("Cần nói rõ ai được huỷ.");
    expect(prefill?.text).toContain("3.2.4 Cancel booking › Block 1 (bản 1.0)");
  });

  it("chưa có baseline / dự án không có luồng CR ⇒ Lead chỉ có nút xử lý, không có menu thêm", () => {
    const { card } = renderPanel({ role: "lead", canCreateCr: false });
    expect(within(card).getByRole("button", { name: "Xử lý comment" })).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Thêm thao tác" })).not.toBeInTheDocument();
  });

  it("comment đã thành CR: badge mang mã CR, không còn nút xử lý; chỗ ghim mất ở bản này thì báo", () => {
    const { card } = renderPanel({ role: "lead", comments: [comment({ status: "converted", cr_id: "CR-005" })], anchorExists: false, tab: "closed" });
    expect(card.textContent).toContain("Đã thành CR-005");
    expect(card.textContent).toContain("Nội dung được ghim không còn trong phiên bản này.");
    expect(within(card).queryByRole("button", { name: "Xử lý comment" })).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Thêm thao tác" })).not.toBeInTheDocument();
  });

  it("bấm vào thẻ ⇒ cuộn tới chỗ ghim; bấm nút bên trong thẻ thì không", () => {
    const { card, onLocate } = renderPanel({ role: "lead", canCreateCr: false });
    fireEvent.click(within(card).getByText("Cần nói rõ ai được huỷ."));
    expect(onLocate).toHaveBeenCalledTimes(1);
    fireEvent.click(within(card).getByRole("button", { name: "Xử lý comment" }));
    expect(onLocate).toHaveBeenCalledTimes(1);
  });

  it("hai tab Đang mở / Đã đóng có đếm số; mỗi tab chỉ hiện comment của nó", () => {
    const comments = [
      comment(),
      comment({ comment_id: "CM-002", status: "resolved" }),
      comment({ comment_id: "CM-003", status: "converted", cr_id: "CR-001" }),
    ];
    const { onTabChange } = renderPanel({ role: "lead", comments });
    expect(screen.getByRole("tab", { name: "Đang mở (1)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["Comment CM-001"]);

    fireEvent.click(screen.getByRole("tab", { name: "Đã đóng (2)" }));
    expect(onTabChange).toHaveBeenCalledWith("closed");
  });

  it("tab Đã đóng chỉ hiện comment đã xử lý / đã thành CR", () => {
    renderPanel({ role: "lead", comments: [comment(), comment({ comment_id: "CM-002", status: "resolved" })], tab: "closed" });
    expect(screen.getAllByRole("listitem").map((li) => li.getAttribute("aria-label"))).toEqual(["Comment CM-002"]);
  });

  it("không viết được ở bản đang đọc ⇒ hiện lý do", () => {
    renderPanel({ role: "viewer", blocked: "Viewer chỉ comment được trên phiên bản đã phát hành." });
    expect(screen.getByText("Viewer chỉ comment được trên phiên bản đã phát hành.")).toBeInTheDocument();
  });

  it("đã giao cho người khác ⇒ Analyst không thấy nút xử lý lẫn Tạo CR; người được giao thấy đủ", () => {
    const assigned = comment({ assignee: { _id: "u2", name: "Lân", email: null } });
    people.meId = "u3";
    const other = renderPanel({ role: "analyst", comments: [assigned] });
    expect(within(other.card).queryByRole("button", { name: "Xử lý comment" })).not.toBeInTheDocument();
    expect(within(other.card).queryByRole("button", { name: "Thêm thao tác" })).not.toBeInTheDocument();
    expect(other.card.textContent).toContain("Giao cho:");
    cleanup();

    people.meId = "u2";
    const mine = renderPanel({ role: "analyst", comments: [assigned] });
    expect(within(mine.card).getByRole("button", { name: "Xử lý comment" })).toBeInTheDocument();
    expect(within(mine.card).getByRole("button", { name: "Thêm thao tác" })).toBeInTheDocument();
  });

  it("Lead viết comment mới: chọn \"Giao cho\" + tag @ ⇒ onPost nhận đủ; Lead đổi người ngay trên thẻ", async () => {
    people.meId = "u1";
    people.members = [member("u1", "Quỳnh", "lead"), member("u2", "Lân", "analyst"), member("u4", "Vy", "viewer")];
    const onPost = vi.fn(async () => {});
    const onAssign = vi.fn(async () => {});
    render(
      <CommentPanel
        projectId="p1"
        comments={[comment()]}
        role="lead"
        canCreateCr
        commentBlockedReason={null}
        commentOnDraft={false}
        versionLabel="1.0"
        anchorExists={() => true}
        target={{ section_id: "feature:F2", block_index: 0, label: "3.2.4 Cancel booking" }}
        focus={null}
        highlightId={null}
        tab="open"
        onTabChange={() => {}}
        onClearFocus={() => {}}
        onCancelTarget={() => {}}
        onPost={onPost}
        onReply={async () => {}}
        onResolve={async () => {}}
        onAssign={onAssign}
      />
    );
    const box = screen.getByRole("combobox", { name: "Viết comment" }) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "@vy" } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.change(box, { target: { value: `${box.value}xem giúp` } });

    // Ô giao ở form tạo (đầu tiên) - chỉ Lead/Analyst
    const [composerAssign, cardAssign] = screen.getAllByRole("combobox", { name: "Giao cho" });
    fireEvent.click(composerAssign);
    const options = within(screen.getByRole("listbox", { name: "Giao cho" })).getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Chưa giao", "Quỳnh", "Lân"]);
    fireEvent.mouseDown(options[2]);
    fireEvent.click(screen.getByRole("button", { name: "Đăng comment" }));
    await waitFor(() => expect(onPost).toHaveBeenCalledWith({ text: "@Vy xem giúp", mention_ids: ["u4"], assignee_id: "u2" }));

    fireEvent.click(cardAssign);
    fireEvent.mouseDown(within(screen.getByRole("listbox", { name: "Giao cho" })).getByRole("option", { name: "Quỳnh" }));
    await waitFor(() => expect(onAssign).toHaveBeenCalledWith("CM-001", "u1"));
  });

  it("comment đã sửa: Analyst có \"Xem thay đổi\", Viewer thì không (không đọc được lịch sử thay đổi)", () => {
    const fixed = comment({
      status: "resolved",
      resolution: { kind: "fixed", reason: null, txn: "t9", spine_version: null, cr_id: null, changed_by: { _id: "u2", name: "Lân", email: null }, changed_at: "2026-10-08T04:00:00.000Z" },
    });
    renderPanel({ role: "analyst", comments: [fixed], tab: "closed" });
    expect(screen.getByRole("button", { name: "Xem thay đổi" })).toBeInTheDocument();
    cleanup();
    renderPanel({ role: "viewer", comments: [fixed], tab: "closed" });
    expect(screen.queryByRole("button", { name: "Xem thay đổi" })).not.toBeInTheDocument();
    expect(screen.getByText(/Đã sửa bởi Lân/)).toBeInTheDocument();
  });
});
