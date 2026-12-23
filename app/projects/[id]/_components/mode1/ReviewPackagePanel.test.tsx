import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { API_BASE_URL } from "@/lib/api/client";
import { mockServer } from "@/mocks/server";
import type { ReviewPackage } from "@/types/doc-version";
import type { Flag } from "@/types/spine";
import ReviewPackagePanel, { _clearReviewPackageCache } from "./ReviewPackagePanel";

const P = "650000000000000000000002";

beforeAll(() => mockServer.listen({ onUnhandledRequest: "error" }));
afterEach(() => {
  mockServer.resetHandlers();
  _clearReviewPackageCache();
});
afterAll(() => mockServer.close());

const pkg = (over: Partial<ReviewPackage> = {}): ReviewPackage => ({
  status: "drafting",
  base_version: "v0",
  latest_version: "0.3",
  next_version: "1.0",
  draft_label: "v0 · 2 thay đổi chưa duyệt",
  change_requests: [
    { cr_id: "CR-001", title: "Nhanh hơn", requester: "PM Lan", created_by_name: "Lan", created_by_email: "lan@acme.vn", source: { kind: "verbal", ref: null }, result_doc_version: "0.2", written_at: "2026-10-26T01:00:00.000Z" },
    { cr_id: "CR-002", title: "Thêm bảng phân quyền", requester: "PM Lan", created_by_name: null, created_by_email: null, source: { kind: "meeting_minutes", ref: "BB 12/09" }, result_doc_version: "0.3", written_at: "2026-10-26T02:00:00.000Z" },
  ],
  red_open: 0,
  submission: null,
  spine_version: 7,
  rounds: [],
  ...over,
});

/** Mock riêng cho panel: trả gói theo `current`, ghi lại request gửi / yêu cầu sửa / phát hành. */
const serve = (initial: ReviewPackage) => {
  let current = initial;
  const calls: { path: string; body: unknown }[] = [];
  mockServer.use(
    http.get(`${API_BASE_URL}/projects/:projectId/spine`, () => HttpResponse.json({ data: { spine_version: current.spine_version }, error: null })),
    http.get(`${API_BASE_URL}/projects/:projectId/review-package`, () => HttpResponse.json({ data: current, error: null })),
    http.post(`${API_BASE_URL}/projects/:projectId/review-package/submit`, async ({ request }) => {
      calls.push({ path: "submit", body: await request.json() });
      if (current.red_open > 0) return HttpResponse.json({ data: null, error: { code: "RELEASE_RED_FLAGS_OPEN", message: "Còn 1 cờ đỏ" }, meta: { flags: [{ id: "FL1", message: "Sơ đồ ERD render lỗi" }] } }, { status: 422 });
      current = { ...current, status: "pending", submission: { status: "pending", submitted_by: "u1", submitted_at: "2026-10-26T03:00:00.000Z", spine_version: 7, decided_by: null, decided_at: null, reason: null, rejection_comment_ids: [] } };
      return HttpResponse.json({ data: current, error: null });
    }),
    http.post(`${API_BASE_URL}/projects/:projectId/review-package/request-changes`, async ({ request }) => {
      const body = (await request.json()) as { reason: string };
      calls.push({ path: "request-changes", body });
      current = { ...current, status: "changes_requested", submission: { ...current.submission!, status: "rejected", reason: body.reason } };
      return HttpResponse.json({ data: current, error: null });
    }),
    http.post(`${API_BASE_URL}/projects/:projectId/release`, async ({ request }) => {
      calls.push({ path: "release", body: await request.json() });
      current = { ...current, status: "drafting", base_version: "1.0", draft_label: "1.0", change_requests: [], submission: null };
      return HttpResponse.json({ data: { version: { version: "1.0" }, cr_ids: ["CR-001", "CR-002"], spine_version: 8 }, error: null });
    })
  );
  return calls;
};

describe("ReviewPackagePanel (FLF-330 - gói duyệt kiểu pull request)", () => {
  it("báo trước bản phát hành sẽ không có Track Changes khi gói có đổi mẫu kèm dịch", async () => {
    serve(pkg({ tracked_unavailable_reason: "template_translated" }));
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    expect(await screen.findByText(/sẽ không có bản Track Changes vì gói có đổi mẫu kèm dịch/)).toBeInTheDocument();
  });

  it("không có lý do ⇒ không hiện ghi chú", async () => {
    serve(pkg());
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    await screen.findByText("CR-001");
    expect(screen.queryByText(/Track Changes/)).not.toBeInTheDocument();
  });

  it("dòng CR hiện người tạo bằng tên + email; tài khoản không còn ⇒ người yêu cầu", async () => {
    serve(pkg());
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    expect(await screen.findByText("Change request · 2")).toBeInTheDocument();
    expect(screen.getByTitle("Lan (lan@acme.vn)")).toBeInTheDocument();
    expect(screen.getByTitle("PM Lan")).toBeInTheDocument();
  });

  it("CR có nguồn là comment ⇒ dòng \"Nguồn: CM-xxx của <tên>\" mở comment ở trang đọc; CR khác không có", async () => {
    const [first, second] = pkg().change_requests;
    serve(pkg({ change_requests: [{ ...first, source_comment: { comment_id: "CM-012", author: { _id: "u9", name: "Minh", email: null }, excerpt: "Thiếu luồng huỷ" } }, second] }));
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    const link = await screen.findByRole("link", { name: "Nguồn: CM-012 của Minh: “Thiếu luồng huỷ”" });
    expect(link).toHaveAttribute("href", `/projects/${P}/view?comment=CM-012`);
    expect(screen.getAllByText(/^Nguồn: CM-/)).toHaveLength(1);
  });

  it("FLF-466: nhóm Thay đổi hệ thống dưới danh sách CR; gói chỉ có thay đổi hệ thống vẫn gửi được", async () => {
    serve(
      pkg({
        change_requests: [],
        draft_label: "v0 · 1 thay đổi chưa duyệt",
        system_changes: [{ version: "0.2", type: "template_migration", ref: "mig-1", summary: "Đổi mẫu sang Sở XD v3", created_by: "6b0eaeacacf2b6d144ea0001", created_by_name: "Lan", created_by_email: "lan@acme.vn", created_at: "2026-10-26T01:00:00.000Z" }],
      })
    );
    renderWithIntl(<ReviewPackagePanel projectId={P} role="analyst" onChanged={vi.fn()} />);

    expect(await screen.findByText("Thay đổi hệ thống · 1")).toBeInTheDocument();
    expect(screen.getByText("Đổi mẫu sang Sở XD v3")).toBeInTheDocument();
    // Người ghi là tên + email, không phải mã tài khoản thô
    expect(screen.getByTitle("Lan (lan@acme.vn)")).toBeInTheDocument();
    expect(screen.queryByText(/6b0eaeacacf2b6d144ea0001/)).toBeNull();
    expect(screen.getByText("Đổi mẫu")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gửi Lead duyệt cả gói" })).toBeEnabled();
  });

  it("Analyst: thấy nhãn bản nháp + danh sách CR; Gửi Lead duyệt ⇒ pending, bản nháp khoá, không có nút của Lead", async () => {
    const calls = serve(pkg());
    const onChanged = vi.fn();
    renderWithIntl(<ReviewPackagePanel projectId={P} role="analyst" onChanged={onChanged} />);

    expect(await screen.findByText("v0 · 2 thay đổi chưa duyệt")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CR-001" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CR-002" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Duyệt cả gói & phát hành" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Phát hành thẳng (Lead)" })).toBeNull();

    // Gửi là khoá bản nháp ⇒ hỏi xác nhận trước, huỷ thì chưa gọi BE
    fireEvent.click(screen.getByRole("button", { name: "Gửi Lead duyệt cả gói" }));
    expect(screen.getByText(/Gửi cả gói 2 thay đổi cho Lead duyệt[?] Bản nháp sẽ bị khoá/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Gửi Lead duyệt cả gói" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận gửi" }));
    expect(await screen.findByText("Chờ Lead duyệt")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(/bản nháp tạm khoá/);
    expect(calls).toEqual([{ path: "submit", body: { base_version: 7 } }]);
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Gửi Lead duyệt cả gói" })).toBeNull();
  });

  it("còn cờ đỏ ⇒ nút gửi bị khoá kèm lý do; BE vẫn chặn ⇒ hiện cờ chặn", async () => {
    serve(pkg({ red_open: 1 }));
    renderWithIntl(<ReviewPackagePanel projectId={P} role="analyst" onChanged={vi.fn()} />);
    const send = await screen.findByRole("button", { name: "Gửi Lead duyệt cả gói" });
    expect(send).toBeDisabled();
    expect(screen.getByText(/Còn 1 cờ đỏ/)).toBeInTheDocument();
  });

  it("FLF-507: Lead còn cờ đỏ ⇒ thẻ lý do đặt trên nút, liệt kê từng cờ kèm Tạo CR (điền sẵn chat); quá 5 cờ ⇒ báo số còn lại", async () => {
    serve(pkg({ red_open: 7 }));
    const redFlags = Array.from({ length: 7 }, (_, i) => ({
      id: `F${i}`,
      level: "red",
      rule_id: "vague_wording",
      section_id: null,
      target_id: `FR-${i}`,
      message: `Yêu cầu chức năng "Chức năng ${i}" dùng từ chưa rõ nghĩa`,
      resolved_at: null,
    })) as unknown as Flag[];
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} redFlags={redFlags} />);

    // role="status" cũng là của khung tải (skeleton) ⇒ chờ thẻ lý do rồi lấy đúng thẻ
    const card = (await screen.findByText("Chưa gửi duyệt / phát hành được")).closest<HTMLElement>("[role=status]")!;
    expect(card).toHaveTextContent("Chưa gửi duyệt / phát hành được");
    expect(card).toHaveTextContent(/Còn 7 cờ đỏ/);
    const list = within(card).getByRole("list", { name: "Cờ đỏ đang chặn" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(5);
    expect(within(list).getAllByRole("link", { name: "Tạo CR" })[0].getAttribute("href")).toContain("crdraft=1");
    expect(card).toHaveTextContent("+2 cờ đỏ khác");
    // thẻ nằm trước nút trong DOM
    const release = screen.getByRole("button", { name: "Phát hành thẳng (Lead)" });
    expect(release).toBeDisabled();
    expect(card.compareDocumentPosition(release) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("FLF-507: không bị chặn ⇒ không có thẻ lý do; người ghi hiện đủ dưới tiêu đề CR", async () => {
    serve(pkg());
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} redFlags={[]} />);
    await screen.findByText("CR-001");
    expect(screen.queryByText("Chưa gửi duyệt / phát hành được")).toBeNull();
    expect(screen.getByText("lan@acme.vn")).toBeInTheDocument();
    expect(screen.getByText("PM Lan")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Phát hành thẳng (Lead)" })).toBeEnabled();
  });

  it("Lead khi gói chờ: Yêu cầu sửa cần lý do ≥ 10 ký tự ⇒ changes_requested kèm lý do; Lead không gửi lại cho Lead mà phát hành thẳng", async () => {
    const calls = serve(pkg({ status: "pending", submission: { status: "pending", submitted_by: "u1", submitted_at: "2026-10-26T03:00:00.000Z", spine_version: 7, decided_by: null, decided_at: null, reason: null, rejection_comment_ids: [] } }));
    const onChanged = vi.fn();
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={onChanged} />);

    fireEvent.click(await screen.findByRole("button", { name: "Yêu cầu sửa" }));
    const reason = screen.getByLabelText(/Lý do yêu cầu sửa/);
    fireEvent.change(reason, { target: { value: "ngắn" } });
    expect(screen.getByRole("button", { name: "Gửi yêu cầu sửa" })).toBeDisabled();
    fireEvent.change(reason, { target: { value: "Giữ 1 giây là quá gắt, hãy đổi lại 2 giây" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi yêu cầu sửa" }));
    expect(await screen.findByText("Lead yêu cầu sửa")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Giữ 1 giây là quá gắt, hãy đổi lại 2 giây");
    expect(calls[0]).toEqual({ path: "request-changes", body: { base_version: 7, reason: "Giữ 1 giây là quá gắt, hãy đổi lại 2 giây" } });

    // Lead tự duyệt, không qua bước gửi (BF C-7): không có nút gửi lại cho Lead, chỉ phát hành thẳng
    expect(screen.queryByRole("button", { name: "Gửi lại cho Lead" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Phát hành thẳng (Lead)" })).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("Lead khi gói chờ: Duyệt cả gói ⇒ gọi release, gói về trống", async () => {
    const calls = serve(pkg({ status: "pending", submission: { status: "pending", submitted_by: "u1", submitted_at: "2026-10-26T03:00:00.000Z", spine_version: 7, decided_by: null, decided_at: null, reason: null, rejection_comment_ids: [] } }));
    const onChanged = vi.fn();
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole("button", { name: "Duyệt cả gói & phát hành" }));
    expect(screen.getByText(/Duyệt cả gói 2 thay đổi và phát hành bản 1.0/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận phát hành" }));
    await waitFor(() => expect(calls.map((c) => c.path)).toEqual(["release"]));
    expect(await screen.findByText("1.0")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Chưa có thay đổi nào ghi vào bản nháp/ })).toBeInTheDocument();
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it("Lead không có nút gửi Lead duyệt (tự duyệt); Analyst thì có", async () => {
    serve(pkg());
    const { unmount } = renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Phát hành thẳng (Lead)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gửi Lead duyệt cả gói" })).not.toBeInTheDocument();
    unmount();
    renderWithIntl(<ReviewPackagePanel projectId={P} role="analyst" onChanged={vi.fn()} />);
    expect(await screen.findByRole("button", { name: "Gửi Lead duyệt cả gói" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Phát hành thẳng (Lead)" })).not.toBeInTheDocument();
  });

  it("Lead tự làm (không ai gửi) ⇒ Phát hành thẳng, không qua bước gửi", async () => {
    const calls = serve(pkg());
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Phát hành thẳng (Lead)" }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận phát hành" }));
    await waitFor(() => expect(calls.map((c) => c.path)).toEqual(["release"]));
  });

  it("FLF-492: ô \"AI viết gọn\" mặc định tắt, hiện credit ước tính; bật ⇒ release kèm concise_record, tắt ⇒ như cũ", async () => {
    const calls = serve(pkg({ concise_record_credits: 2 }));
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Phát hành thẳng (Lead)" }));
    const box = screen.getByRole("checkbox", { name: /AI viết gọn mô tả/ });
    expect(box).not.toBeChecked();
    expect(screen.getByText(/Tốn khoảng 2 credit/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận phát hành" }));
    await waitFor(() => expect(calls).toEqual([{ path: "release", body: { base_version: 7 } }]));
  });

  it("đang phát hành: chỉ khi chọn AI viết gọn mới có dòng chờ của AI", async () => {
    const line = "Viết mô tả thay đổi và phát hành";
    for (const concise of [false, true]) {
      serve(pkg({ concise_record_credits: 1 }));
      mockServer.use(http.post(`${API_BASE_URL}/projects/:projectId/release`, () => new Promise<never>(() => {})));
      const view = renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
      fireEvent.click(await screen.findByRole("button", { name: "Phát hành thẳng (Lead)" }));
      if (concise) fireEvent.click(screen.getByRole("checkbox", { name: /AI viết gọn mô tả/ }));
      expect(screen.queryByText(line)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Xác nhận phát hành" }));
      if (concise) expect(await screen.findByText(line)).toBeInTheDocument();
      else {
        expect((await screen.findAllByText("Đang phát hành…")).length).toBeGreaterThan(0);
        expect(screen.queryByText(line)).toBeNull();
      }
      view.unmount();
    }
  });

  it("FLF-492: bật ô \"AI viết gọn\" rồi xác nhận ⇒ release gửi concise_record: true", async () => {
    const calls = serve(pkg({ concise_record_credits: 1 }));
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Phát hành thẳng (Lead)" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /AI viết gọn mô tả/ }));
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận phát hành" }));
    await waitFor(() => expect(calls).toEqual([{ path: "release", body: { base_version: 7, concise_record: true } }]));
  });

  it("CR đang soạn ở khung chat không chặn: còn CR chưa ghi bản nháp vẫn gửi Lead duyệt được (chỉ cờ đỏ chặn)", async () => {
    const calls = serve(pkg());
    renderWithIntl(<ReviewPackagePanel projectId={P} role="analyst" onChanged={vi.fn()} />);
    const submit = await screen.findByRole("button", { name: "Gửi Lead duyệt cả gói" });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận gửi" }));
    await waitFor(() => expect(calls.map((c) => c.path)).toEqual(["submit"]));
  });

  it("Viewer chỉ xem nhãn bản nháp và danh sách, không có nút nào", async () => {
    serve(pkg());
    renderWithIntl(<ReviewPackagePanel projectId={P} role="viewer" onChanged={vi.fn()} />);
    expect(await screen.findByText("v0 · 2 thay đổi chưa duyệt")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("còn mục thiếu sau đổi mẫu ⇒ khoá gửi duyệt / phát hành thẳng và nêu lý do", async () => {
    serve(pkg());
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={() => {}} migrationMissing={2} />);
    expect(await screen.findByText(/Còn 2 mục của mẫu chưa có nội dung/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Gửi Lead duyệt cả gói" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Phát hành thẳng (Lead)" })).toBeDisabled();
  });

  it("gói đang chờ duyệt: Lead không duyệt cả gói được khi còn mục thiếu", async () => {
    serve(pkg({ status: "pending", submission: { status: "pending", submitted_by: "u1", submitted_at: "2026-10-26T03:00:00.000Z", spine_version: 7, decided_by: null, decided_at: null, reason: null, rejection_comment_ids: [] } }));
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={() => {}} migrationMissing={1} />);
    expect(await screen.findByRole("button", { name: "Duyệt cả gói & phát hành" })).toBeDisabled();
    expect(screen.getByText(/Còn 1 mục của mẫu chưa có nội dung/)).toBeInTheDocument();
  });

  it("FLF-480 (B13): còn lý do vòng Yêu cầu sửa trước ⇒ hiện danh sách thu gọn, không mất khi gửi lại", async () => {
    serve(
      pkg({
        status: "pending",
        submission: { status: "pending", submitted_by: "u1", submitted_at: "2026-10-26T03:00:00.000Z", spine_version: 7, decided_by: null, decided_at: null, reason: null, rejection_comment_ids: [] },
        rounds: [{ decided_by: "u-lead", decided_at: "2026-10-25T00:00:00.000Z", reason: "Thiếu bước xác nhận email" }],
      })
    );
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} />);
    expect(await screen.findByText("1 lần yêu cầu sửa trước")).toBeInTheDocument();
    expect(screen.getByText("“Thiếu bước xác nhận email”")).toBeInTheDocument();
  });

  it("FLF-528: phát hành dùng hết xác nhận cờ nghi sai (cờ vẫn mở) ⇒ panel hỏi lại BE, không còn hiện 'Đã xác nhận'", async () => {
    const calls = serve(pkg({ status: "pending", submission: { status: "pending", submitted_by: "u1", submitted_at: "2026-10-26T03:00:00.000Z", spine_version: 7, decided_by: null, decided_at: null, reason: null, rejection_comment_ids: [] } }));
    let acked = true;
    let ackReads = 0;
    mockServer.use(
      http.get(`${API_BASE_URL}/projects/:projectId/flag-acknowledgements`, () => {
        ackReads += 1;
        return HttpResponse.json({ data: acked ? [{ flag_id: "FL911", user_id: "u9", note: null, message: "m", at: "2026-12-09T00:00:00.000Z" }] : [], error: null });
      }),
      http.post(`${API_BASE_URL}/projects/:projectId/release`, async () => {
        calls.push({ path: "release", body: null });
        acked = false; // BE: phát hành xong, xác nhận bị dùng hết
        return HttpResponse.json({ data: { version: { version: "1.0" }, cr_ids: ["CR-001", "CR-002"], spine_version: 8 }, error: null });
      })
    );
    const suspected = [
      {
        id: "FL911", level: "yellow", rule_id: "ai_review", lens: "decision_conflict", section_id: "function:FN001", target_id: "FN001", message: "Chức năng Đăng nhập có thể trái quyết định.",
        resolved_at: null, waived_by_user: false, kept_reason: null, quotes: ["A"], remediation_step: "S-9.2"
      }
    ] as unknown as Flag[];
    renderWithIntl(<ReviewPackagePanel projectId={P} role="lead" onChanged={vi.fn()} allFlags={suspected} />);

    expect(await screen.findByText("Đã xác nhận")).toBeInTheDocument();
    const readsBefore = ackReads;
    fireEvent.click(screen.getByRole("button", { name: "Duyệt cả gói & phát hành" }));
    fireEvent.click(await screen.findByRole("button", { name: "Xác nhận phát hành" }));
    await waitFor(() => expect(calls.map((c) => c.path)).toContain("release"));
    await waitFor(() => expect(ackReads).toBeGreaterThan(readsBefore));
    await waitFor(() => expect(screen.queryByText("Đã xác nhận")).toBeNull());
    expect(screen.getByRole("button", { name: /^Xác nhận$/ })).toBeInTheDocument();
  });

  it("chưa từng bị yêu cầu sửa ⇒ không hiện mục vòng trước", async () => {
    serve(pkg());
    renderWithIntl(<ReviewPackagePanel projectId={P} role="analyst" onChanged={vi.fn()} />);
    await screen.findByText("v0 · 2 thay đổi chưa duyệt");
    expect(screen.queryByText(/lần yêu cầu sửa trước/)).not.toBeInTheDocument();
  });
});
