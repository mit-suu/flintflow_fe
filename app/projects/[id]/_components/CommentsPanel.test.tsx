"use client";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import CommentsPanel from "./CommentsPanel";
import { COMMENT_TEXT_MAX, type SrsComment } from "@/types/comment";
import { http, HttpResponse } from "msw";
import { API_BASE_URL } from "@/lib/api/client";
import { mockServer } from "@/mocks/server";
import type { OrgMember } from "@/types/organization";

/** Thành viên org + user đang đăng nhập cho panel (hook thật đọc token + gọi `/orgs/:id/members`). */
const people = vi.hoisted(() => ({ members: [] as OrgMember[], meId: null as string | null }));
vi.mock("../hooks/useOrgMembers", () => ({ useOrgMembers: () => people }));

const member = (userId: string, name: string, role: OrgMember["role"]): OrgMember => ({ userId, name, email: `${userId}@flintflow.test`, role, joinedAt: "2026-10-01T00:00:00.000Z" });
const LEAD = member("u1", "Quỳnh", "lead");
const LAN = member("u2", "Lân", "analyst");
const BINH = member("u3", "Bình", "analyst");
const VIEWER = member("u4", "Vy", "viewer");
const setPeople = (meId: string | null, members: OrgMember[] = [LEAD, LAN, BINH, VIEWER]) => {
  people.meId = meId;
  people.members = members;
};

// Chọn lượt thay đổi / xem thay đổi gọi API thật qua msw
beforeAll(() => mockServer.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  mockServer.resetHandlers();
  setPeople(null, []);
});
afterAll(() => mockServer.close());

/** Một op đổi nội dung của lượt `txn`, như `GET /changes` trả về. */
const change = (txn: string, seq: number) => ({
  projectId: "p1",
  seq,
  txn,
  op: "set",
  path: "actors[id=A01].name",
  before: "Admin",
  value: "Owner",
  reason: null,
  at: "2026-10-13T11:00:00.000Z",
  by: "u2",
  step_id: null,
});

const serveCandidates = (list: object[]) =>
  mockServer.use(http.get(`${API_BASE_URL}/projects/:projectId/comments/:commentId/fix-candidates`, () => HttpResponse.json({ data: list, error: null })));

const comment = (id: string, over: Partial<SrsComment> = {}): SrsComment => ({
  comment_id: id,
  version: { source: "draft", baseline_id: null, label: "draft" },
  anchor: { section_id: "fixed:2.1", block_index: null, label: "2.1 Actors", excerpt: "Founder manages…" },
  author: { _id: "u1", name: "Quỳnh", email: null },
  author_role: "lead",
  text: `Góp ý ${id}`,
  status: "open",
  cr_id: null,
  handled_by: null,
  handled_at: null,
  resolution: null,
  replies: [],
  created_at: "2026-10-13T10:00:00.000Z",
  ...over,
});

const props = {
  projectId: "p1",
  comments: [] as SrsComment[],
  loading: false,
  error: null as string | null,
  busy: false,
  canResolve: true,
  isLead: false,
  pendingAnchor: null,
  onCancelPending: vi.fn(),
  onSubmit: vi.fn(async () => {}),
  onResolve: vi.fn(async () => {}),
  onClose: vi.fn(),
};

/** Mở menu ✓ (xử lý) của góp ý đầu tiên. */
const openResolveMenu = () => {
  fireEvent.click(screen.getAllByRole("button", { name: "Xử lý comment" })[0]);
  return screen.getByRole("menu");
};

describe("CommentsPanel", () => {
  it("chưa có góp ý ⇒ hiện trạng thái rỗng kèm cách ghim", () => {
    const { container } = renderWithIntl(<CommentsPanel {...props} />);
    expect(container.textContent).toContain("Chưa có góp ý nào đang mở");
    expect(container.textContent).toContain("Bấm “Góp ý” trên một mục");
  });

  it("mặc định chỉ hiện góp ý đang mở; chuyển sang Tất cả thì thấy cả đã xử lý", async () => {
    const { container } = renderWithIntl(
      <CommentsPanel {...props} comments={[comment("CM-001"), comment("CM-002", { status: "resolved" })]} />
    );
    expect(container.textContent).toContain("Góp ý CM-001");
    expect(container.textContent).not.toContain("Góp ý CM-002");

    fireEvent.click(screen.getByRole("tab", { name: /^Tất cả/ }));
    expect(container.textContent).toContain("Góp ý CM-002");
    expect(container.textContent).toContain("Đã xử lý");
  });

  it("FLF-271 (UC-40): nhờ AI sửa gọi onFixByChat với comment; nói trước bước sở hữu sẽ mở lại", () => {
    const onFixByChat = vi.fn();
    renderWithIntl(<CommentsPanel {...props} comments={[comment("CM-001", { step_ids: ["S-2.1"] })]} onFixByChat={onFixByChat} />);
    const menu = openResolveMenu();
    // Câu đầu menu nói trước bước nào sẽ mở lại khi xử lý "đã sửa"
    expect(menu.textContent).toContain("Thuộc bước");
    expect(within(menu).getByRole("menuitem", { name: "Đã sửa" })).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Nhờ AI sửa" }));
    expect(onFixByChat).toHaveBeenCalledWith(expect.objectContaining({ comment_id: "CM-001" }));
  });

  it("không có quyền ⇒ không có nút xử lý góp ý", () => {
    renderWithIntl(<CommentsPanel {...props} canResolve={false} comments={[comment("CM-001")]} />);
    expect(screen.queryByRole("button", { name: "Xử lý comment" })).not.toBeInTheDocument();
  });

  it("Đã sửa ⇒ chọn lượt thay đổi (mới nhất chọn sẵn, đổi được) rồi mới gửi kèm txn", async () => {
    serveCandidates([
      { txn: "t2", by: { _id: "u2", name: "Lan", email: null }, at: "2026-10-13T12:00:00.000Z", count: 3, changes: [change("t2", 5)] },
      { txn: "t1", by: null, at: "2026-10-13T11:00:00.000Z", count: 1, changes: [change("t1", 4)] },
    ]);
    const onResolve = vi.fn(async () => {});
    renderWithIntl(<CommentsPanel {...props} onResolve={onResolve} comments={[comment("CM-001")]} />);
    fireEvent.click(within(openResolveMenu()).getByRole("menuitem", { name: "Đã sửa" }));
    // Chưa gửi gì khi mới bấm: phải chọn lượt thay đổi
    expect(onResolve).not.toHaveBeenCalled();

    const radios = await screen.findAllByRole("radio");
    expect(radios).toHaveLength(2);
    expect(radios[0]).toBeChecked();
    expect(screen.getByText(/\+2 thay đổi khác/)).toBeInTheDocument();
    expect(screen.getByText(/^Lan · /)).toBeInTheDocument();
    expect(screen.getByText(/^Hệ thống · /)).toBeInTheDocument();

    fireEvent.click(radios[1]);
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận đã sửa" }));
    await waitFor(() => expect(onResolve).toHaveBeenCalledWith("CM-001", { kind: "fixed", txn: "t1" }));
  });

  it("chưa có lượt thay đổi nào sau comment ⇒ không đóng Đã sửa được, chỉ còn Giữ nguyên", async () => {
    serveCandidates([]);
    const onResolve = vi.fn(async () => {});
    renderWithIntl(<CommentsPanel {...props} onResolve={onResolve} comments={[comment("CM-001")]} />);
    fireEvent.click(within(openResolveMenu()).getByRole("menuitem", { name: "Đã sửa" }));

    expect(await screen.findByText(/Chưa có lượt sửa nội dung nào sau comment này/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xác nhận đã sửa" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Giữ nguyên…" }));
    expect(screen.getByLabelText("Vì sao giữ nguyên?")).toBeInTheDocument();
    expect(onResolve).not.toHaveBeenCalled();
  });

  it("comment đã sửa có txn ⇒ hiện người sửa + giờ, Xem thay đổi mở đúng lượt đó; comment Đã sửa cũ không txn ⇒ không có link", async () => {
    let askedTxn: string | null = null;
    mockServer.use(
      http.get(`${API_BASE_URL}/projects/:projectId/changes`, ({ request }) => {
        askedTxn = new URL(request.url).searchParams.get("txn");
        // Op tiến độ của cùng lượt không phải nội dung ⇒ không hiện
        return HttpResponse.json({ data: [change("t9", 7), { ...change("t9", 8), path: "progress.percent" }], error: null });
      })
    );
    const fixed = comment("CM-001", {
      status: "resolved",
      resolution: { kind: "fixed", reason: null, txn: "t9", spine_version: 12, cr_id: null, changed_by: { _id: "u2", name: "Lan", email: null }, changed_at: "2026-10-13T12:00:00.000Z" },
    });
    const legacy = comment("CM-002", { status: "resolved", resolution: { kind: "fixed", reason: null } });
    const { container } = renderWithIntl(<CommentsPanel {...props} comments={[fixed, legacy]} />);
    fireEvent.click(screen.getByRole("tab", { name: /^Tất cả/ }));

    expect(container.textContent).toContain("Đã sửa bởi Lan lúc");
    expect(container.textContent).toContain("Đã sửa theo góp ý.");
    const links = screen.getAllByRole("button", { name: "Xem thay đổi" });
    expect(links).toHaveLength(1);

    fireEvent.click(links[0]);
    await waitFor(() => expect(askedTxn).toBe("t9"));
    // Chỉ op nội dung của đúng lượt: một dòng
    const panel = document.getElementById(links[0].getAttribute("aria-controls") as string) as HTMLElement;
    await waitFor(() => expect(within(panel).getAllByRole("listitem")).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Ẩn thay đổi" })).toHaveAttribute("aria-expanded", "true");
  });

  it("Giữ nguyên bắt nhập lý do mới cho lưu, và gửi đúng nhánh kept", async () => {
    const onResolve = vi.fn(async () => {});
    renderWithIntl(<CommentsPanel {...props} onResolve={onResolve} comments={[comment("CM-001")]} />);

    fireEvent.click(within(openResolveMenu()).getByRole("menuitem", { name: "Giữ nguyên…" }));
    // Lý do là thứ duy nhất Lead có để hiểu vì sao không sửa ⇒ quá ngắn thì không lưu được
    fireEvent.change(screen.getByLabelText("Vì sao giữ nguyên?"), { target: { value: "ok" } });
    expect(screen.getByRole("button", { name: "Lưu lý do" })).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Vì sao giữ nguyên?"), {
      target: { value: "  Khách đã xác nhận giữ cách gọi này.  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Lưu lý do" }));
    await waitFor(() =>
      expect(onResolve).toHaveBeenCalledWith("CM-001", { kind: "kept", reason: "Khách đã xác nhận giữ cách gọi này." })
    );
  });

  it("đã xử lý rồi ⇒ hiện kết luận để Lead đọc khi duyệt lại", async () => {
    const { container } = renderWithIntl(
      <CommentsPanel
        {...props}
        comments={[comment("CM-001", { status: "resolved", resolution: { kind: "kept", reason: "Khách chốt giữ nguyên." } })]}
      />
    );
    fireEvent.click(screen.getByRole("tab", { name: /^Tất cả/ }));
    expect(container.textContent).toContain("Giữ nguyên - Khách chốt giữ nguyên.");
  });

  it("góp ý đã thành CR ⇒ hiện mã CR, không có nút xử lý góp ý", async () => {
    const { container } = renderWithIntl(
      <CommentsPanel {...props} comments={[comment("CM-001", { status: "converted", cr_id: "CR-012" })]} />
    );
    fireEvent.click(screen.getByRole("tab", { name: /^Tất cả/ }));
    expect(container.textContent).toContain("CR-012");
    expect(screen.queryByRole("button", { name: "Xử lý comment" })).not.toBeInTheDocument();
  });

  it("lọc theo góp ý của lượt từ chối ⇒ chỉ hiện đúng các mã đó, kể cả đã xử lý", () => {
    const { container } = renderWithIntl(
      <CommentsPanel
        {...props}
        comments={[comment("CM-001"), comment("CM-002", { status: "resolved" }), comment("CM-003")]}
        focusCommentIds={["CM-001", "CM-002"]}
      />
    );
    expect(container.textContent).toContain("Góp ý của lượt Lead từ chối baseline");
    expect(container.textContent).toContain("Góp ý CM-001");
    expect(container.textContent).toContain("Góp ý CM-002");
    expect(container.textContent).not.toContain("Góp ý CM-003");
  });

  it("chuỗi trả lời hiện dưới góp ý; ô trả lời gửi đúng mã", async () => {
    const onReply = vi.fn(async () => {});
    const replies = [{ author: { _id: "u2", name: "Lan", email: null }, author_role: "viewer" as const, text: "Đồng ý", at: "2026-10-13T11:00:00.000Z" }];
    renderWithIntl(<CommentsPanel {...props} onReply={onReply} comments={[comment("CM-001", { replies })]} />);
    expect(screen.getByRole("list", { name: "Trả lời" }).textContent).toContain("Đồng ý");
    const box = screen.getByRole("combobox", { name: "Trả lời…" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Đã sửa xong" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
    await waitFor(() => expect(onReply).toHaveBeenCalledWith("CM-001", { text: "Đã sửa xong", mention_ids: [] }));
  });

  it("đang ghim một chỗ ⇒ mở ô soạn, gửi đúng nội dung đã gõ", async () => {
    const onSubmit = vi.fn(async () => {});
    renderWithIntl(
      <CommentsPanel {...props} onSubmit={onSubmit} pendingAnchor={{ sectionId: "fixed:2.1", label: "2.1 Actors" }} />
    );
    expect(screen.getByRole("button", { name: "Ghim góp ý" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Nội dung góp ý"), { target: { value: "  Cần nói rõ ai huỷ  " } });
    fireEvent.click(screen.getByRole("button", { name: "Ghim góp ý" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ text: "Cần nói rõ ai huỷ", mention_ids: [] }));
  });

  it("chạm giới hạn ký tự ⇒ ô soạn cắt ở COMMENT_TEXT_MAX, bộ đếm báo đúng", () => {
    renderWithIntl(<CommentsPanel {...props} pendingAnchor={{ sectionId: "fixed:2.1", label: "2.1 Actors" }} />);
    const box = screen.getByLabelText("Nội dung góp ý") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "a".repeat(COMMENT_TEXT_MAX + 50) } });
    expect(box.value).toHaveLength(COMMENT_TEXT_MAX);
    expect(screen.getByText(`${COMMENT_TEXT_MAX}/${COMMENT_TEXT_MAX}`)).toBeInTheDocument();
  });
});

describe("CommentsPanel - tag @ và giao người xử lý", () => {
  it("Lead soạn: gõ @ chọn người, chọn \"Giao cho\" ⇒ gửi text + mention_ids + assignee_id", async () => {
    setPeople("u1");
    const onSubmit = vi.fn(async () => {});
    renderWithIntl(<CommentsPanel {...props} isLead onSubmit={onSubmit} pendingAnchor={{ sectionId: "fixed:2.1", label: "2.1 Actors" }} />);
    const box = screen.getByRole("combobox", { name: "Nội dung góp ý" }) as HTMLTextAreaElement;
    // Workspace là bản nháp ⇒ không gợi ý Viewer
    fireEvent.change(box, { target: { value: "@v" } });
    expect(screen.queryByRole("option", { name: /Vy/ })).not.toBeInTheDocument();
    fireEvent.change(box, { target: { value: "Nhờ @bì" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(box.value).toBe("Nhờ @Bình ");

    fireEvent.click(screen.getByRole("combobox", { name: "Giao cho" }));
    const options = within(screen.getByRole("listbox", { name: "Giao cho" })).getAllByRole("option");
    // Chỉ Lead/Analyst được giao (Viewer không có), kèm "Chưa giao"
    expect(options.map((o) => o.textContent)).toEqual(["Chưa giao", "Quỳnh", "Lân", "Bình"]);
    fireEvent.mouseDown(options[2]);

    fireEvent.click(screen.getByRole("button", { name: "Ghim góp ý" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ text: "Nhờ @Bình", mention_ids: ["u3"], assignee_id: "u2" }));
  });

  it("Analyst soạn: có gợi ý @ nhưng không có ô \"Giao cho\"", () => {
    setPeople("u2");
    renderWithIntl(<CommentsPanel {...props} pendingAnchor={{ sectionId: "fixed:2.1", label: "2.1 Actors" }} />);
    expect(screen.queryByRole("combobox", { name: "Giao cho" })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Nội dung góp ý" }), { target: { value: "@" } });
    expect(screen.getByRole("listbox", { name: "Gợi ý thành viên để nhắc tới" })).toBeInTheDocument();
  });

  it("góp ý giao cho Lân: Bình (Analyst) chỉ thấy \"Giao cho: Lân\", không có nút xử lý", () => {
    setPeople("u3");
    const { container } = renderWithIntl(<CommentsPanel {...props} comments={[comment("CM-001", { assignee: { _id: "u2", name: "Lân", email: null } })]} />);
    expect(container.textContent).toContain("Giao cho:");
    expect(container.textContent).toContain("Lân");
    expect(screen.queryByRole("button", { name: "Xử lý comment" })).not.toBeInTheDocument();
    expect(screen.queryByRole("combobox", { name: "Giao cho" })).not.toBeInTheDocument();
  });

  it("góp ý giao cho Lân: Lân và Lead đều thấy nút xử lý; góp ý chưa giao ⇒ Analyst nào cũng xử lý được", () => {
    const assigned = comment("CM-001", { assignee: { _id: "u2", name: "Lân", email: null } });
    setPeople("u2");
    const { unmount } = renderWithIntl(<CommentsPanel {...props} comments={[assigned]} />);
    expect(screen.getByRole("button", { name: "Xử lý comment" })).toBeInTheDocument();
    unmount();

    setPeople("u1");
    const lead = renderWithIntl(<CommentsPanel {...props} isLead comments={[assigned]} />);
    expect(screen.getByRole("button", { name: "Xử lý comment" })).toBeInTheDocument();
    lead.unmount();

    setPeople("u3");
    renderWithIntl(<CommentsPanel {...props} comments={[comment("CM-002")]} />);
    expect(screen.getByRole("button", { name: "Xử lý comment" })).toBeInTheDocument();
  });

  it("Lead đổi người được giao ngay trên thẻ ⇒ onAssign(mã, id); bỏ giao ⇒ null; lỗi hiện dưới ô", async () => {
    setPeople("u1");
    const onAssign = vi.fn(async () => {}).mockRejectedValueOnce(new Error("Comment đã được xử lý."));
    renderWithIntl(<CommentsPanel {...props} isLead onAssign={onAssign} comments={[comment("CM-001", { assignee: { _id: "u2", name: "Lân", email: null } })]} />);
    const select = screen.getByRole("combobox", { name: "Giao cho" });
    expect(select.textContent).toContain("Lân");

    fireEvent.click(select);
    fireEvent.mouseDown(within(screen.getByRole("listbox", { name: "Giao cho" })).getByRole("option", { name: "Bình" }));
    await waitFor(() => expect(onAssign).toHaveBeenCalledWith("CM-001", "u3"));
    expect(await screen.findByText("Comment đã được xử lý.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("combobox", { name: "Giao cho" }));
    fireEvent.mouseDown(within(screen.getByRole("listbox", { name: "Giao cho" })).getByRole("option", { name: "Chưa giao" }));
    await waitFor(() => expect(onAssign).toHaveBeenLastCalledWith("CM-001", null));
  });

  it("góp ý đã đóng ⇒ Lead không đổi người được nữa, chỉ còn dòng \"Giao cho: <tên>\"", () => {
    setPeople("u1");
    renderWithIntl(<CommentsPanel {...props} isLead onAssign={vi.fn()} comments={[comment("CM-001", { status: "resolved", assignee: { _id: "u2", name: "Lân", email: null } })]} />);
    fireEvent.click(screen.getByRole("tab", { name: /^Tất cả/ }));
    expect(screen.queryByRole("combobox", { name: "Giao cho" })).not.toBeInTheDocument();
    expect(screen.getByText("Giao cho:")).toBeInTheDocument();
  });

  it("bộ lọc người xử lý: Giao cho tôi / Chưa giao / Tất cả", () => {
    setPeople("u2");
    const { container } = renderWithIntl(
      <CommentsPanel
        {...props}
        comments={[
          comment("CM-001", { assignee: { _id: "u2", name: "Lân", email: null } }),
          comment("CM-002", { assignee: { _id: "u3", name: "Bình", email: null } }),
          comment("CM-003"),
        ]}
      />
    );
    const pick = (name: string) => {
      fireEvent.click(screen.getByRole("combobox", { name: "Người xử lý" }));
      fireEvent.mouseDown(within(screen.getByRole("listbox", { name: "Người xử lý" })).getByRole("option", { name }));
    };
    const shown = () => ["CM-001", "CM-002", "CM-003"].filter((id) => container.textContent?.includes(`Góp ý ${id}`));

    expect(shown()).toEqual(["CM-001", "CM-002", "CM-003"]);
    pick("Giao cho tôi");
    expect(shown()).toEqual(["CM-001"]);
    pick("Chưa giao");
    expect(shown()).toEqual(["CM-003"]);
    pick("Tất cả");
    expect(shown()).toEqual(["CM-001", "CM-002", "CM-003"]);
  });

  it("bộ lọc nằm trong đầu panel dính (sticky) cùng tab trạng thái", () => {
    renderWithIntl(<CommentsPanel {...props} comments={[comment("CM-001")]} />);
    const filter = screen.getByRole("combobox", { name: "Người xử lý" });
    expect(filter.closest(".sticky")).not.toBeNull();
    expect(filter.closest(".sticky")).toBe(screen.getByRole("tablist").closest(".sticky"));
  });

  it("chữ @Tên của người được tag được tô sáng, trong comment và trong trả lời", () => {
    renderWithIntl(
      <CommentsPanel
        {...props}
        onReply={vi.fn(async () => {})}
        comments={[
          comment("CM-001", {
            text: "@Lân xem lại actor, gửi email@abc",
            mentions: [{ _id: "u2", name: "Lân", email: null }],
            replies: [{ author: { _id: "u2", name: "Lân", email: null }, author_role: "analyst", text: "Ok @Bình hỗ trợ", mentions: [{ _id: "u3", name: "Bình", email: null }], at: "2026-10-13T11:00:00.000Z" }],
          }),
        ]}
      />
    );
    expect(screen.getByText("@Lân").className).toContain("text-primary");
    expect(screen.getByText("@Bình").className).toContain("text-primary");
    // Chữ thường còn nguyên, không tô
    expect(screen.queryByText("@abc")).not.toBeInTheDocument();
  });

  it("trả lời có tag ⇒ onReply nhận mention_ids của người đã chọn", async () => {
    setPeople("u1");
    const onReply = vi.fn(async () => {});
    renderWithIntl(<CommentsPanel {...props} onReply={onReply} comments={[comment("CM-001")]} />);
    const box = screen.getByRole("combobox", { name: "Trả lời…" }) as HTMLTextAreaElement;
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "@lâ" } });
    fireEvent.keyDown(box, { key: "Enter" });
    fireEvent.change(box, { target: { value: `${box.value}giúp nhé` } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
    await waitFor(() => expect(onReply).toHaveBeenCalledWith("CM-001", { text: "@Lân giúp nhé", mention_ids: ["u2"] }));
  });
});
