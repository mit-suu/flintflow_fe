"use client";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { delay, http, HttpResponse } from "msw";
import { renderWithIntl } from "@/test/intl";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { applyChanges, getSpine } from "@/lib/api/spine";
import { assembleDocument } from "@/lib/api/export";
import { createComment, resolveComment } from "@/lib/api/comments";
import { mockTiming, resetMockChangeFlowState, resetMockTranslationState } from "@/mocks/handlers";
import { mockServer } from "@/mocks/server";
import { MOCK_PROJECT_ID, mockState, resetMockState } from "@/mocks/state";
import ReadOnlyDocumentPage from "./page";

const P = MOCK_PROJECT_ID;

const nav = vi.hoisted(() => ({ search: "" }));
const orgId = vi.hoisted(() => ({ value: null as string | null }));

vi.mock("next/navigation", () => ({
  useParams: () => ({ id: P }),
  useSearchParams: () => new URLSearchParams(nav.search),
  // Nút đổi ngôn ngữ ở header + "Tạo CR" trong menu thẻ comment dùng router
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));

vi.mock("@/lib/api/token-store", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getActiveOrgId: () => orgId.value,
}));

beforeAll(() => {
  mockTiming.stepDelayMs = 0;
  mockServer.listen({ onUnhandledRequest: "error" });
});
beforeEach(() => {
  resetMockState();
  resetMockChangeFlowState();
  nav.search = "";
  orgId.value = null;
});
afterEach(() => mockServer.resetHandlers());
afterAll(() => mockServer.close());

const version = async () => (await getSpine(P)).data!.spine_version;

describe("view/page.tsx - read-only projection (UC 1.14)", () => {
  it("có heading section, ẩn hoàn toàn flags/readiness/stale/by/reason của change", async () => {
    const base_version = await version();
    await applyChanges(P, {
      base_version,
      ops: [{ op: "add", path: "actors[]", value: { id: "A01", name: "Founder", kind: "human", description: "Chủ dự án" } }],
    });
    await assembleDocument(P, await version());

    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await screen.findByText(/1\. Product Overview/)).toBeInTheDocument();
    expect(await screen.findByText(/2\.1\. Actors/)).toBeInTheDocument();
    // "Chỉ đọc" (badge title) chứa chữ "đọc" nhưng KHÔNG phải nội dung nội bộ dưới đây:
    expect(screen.queryByText(/cờ đỏ/)).not.toBeInTheDocument();
    expect(screen.queryByText(/accepted ·/)).not.toBeInTheDocument();
    expect(screen.queryByText("stale")).not.toBeInTheDocument();
    expect(screen.queryByText(/chờ duyệt lại/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Danh sách cờ")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Tóm tắt độ sẵn sàng")).not.toBeInTheDocument();
  });

  it("FLF-411 (#13): có bảng I. Record of Changes của tài liệu trước các mục, cột theo ngôn ngữ tài liệu", async () => {
    const doc = {
      projectId: P,
      projectName: "Demo",
      version: "v0.2",
      source: "draft",
      generatedAt: "2026-11-12T00:00:00.000Z",
      sections: [{ id: "fixed:1", number: "1", heading: "Product Overview", level: 1, blocks: [{ type: "paragraph", runs: [{ text: "Vision" }] }] }],
      recordOfChanges: [{ date: "2026-11-12", version: "v0.2", change_type: "M", in_charge: "Tuan Anh", description: "CR-001: Update system name" }],
    };
    mockServer.use(http.get("*/projects/:projectId/document", () => HttpResponse.json({ data: doc, error: null, meta: { assembled_at_version: 1, spine_version: 1, stale: false } })));

    renderWithIntl(<ReadOnlyDocumentPage />);

    const roc = (await screen.findByText("I. Record of Changes", { selector: "h3" })).closest("article")!;
    expect(within(roc).getByText("In charge")).toBeInTheDocument();
    expect(within(roc).getByText("Tuan Anh")).toBeInTheDocument();
    expect(within(roc).getByText("CR-001: Update system name")).toBeInTheDocument();
    // Bảng đứng trước mục đầu tiên như bản Word
    const headings = Array.from(document.querySelectorAll("h3")).map((h) => h.textContent);
    expect(headings.indexOf("I. Record of Changes")).toBeLessThan(headings.indexOf("1. Product Overview"));
  });

  it("FLF-480 (ChoViet #14): dự án import mode 1, documentLanguage chưa lưu, BE trả document_language vi ⇒ tiêu đề 'I. Lịch sử thay đổi'", async () => {
    mockState.project = { ...mockState.project, mode: "import", document_language: "vi" };
    const doc = {
      projectId: P,
      projectName: "Demo",
      version: "v0.2",
      source: "draft",
      generatedAt: "2026-11-12T00:00:00.000Z",
      sections: [{ id: "fixed:1", number: "1", heading: "Tổng quan sản phẩm", level: 1, blocks: [{ type: "paragraph", runs: [{ text: "Tầm nhìn" }] }] }],
      recordOfChanges: [{ date: "2026-11-12", version: "v0.2", change_type: "M", in_charge: "Tuấn Anh", description: "CR-001: Đổi tên hệ thống" }],
    };
    mockServer.use(http.get("*/projects/:projectId/document", () => HttpResponse.json({ data: doc, error: null, meta: { assembled_at_version: 1, spine_version: 1, stale: false } })));

    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await screen.findByText("I. Lịch sử thay đổi", { selector: "h3" })).toBeInTheDocument();
    expect(screen.queryByText("I. Record of Changes")).not.toBeInTheDocument();
  });

  it("section bắt buộc chưa accepted (Use Case Descriptions, chưa có use_cases) hiện 'chưa soạn'", async () => {
    await assembleDocument(P, await version());

    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await screen.findByText(/2\.2\.2\. Use Case Descriptions/)).toBeInTheDocument();
    const section = screen.getByText(/2\.2\.2\. Use Case Descriptions/).closest("article");
    expect(section).not.toBeNull();
    expect(section!.textContent).toContain("chưa soạn");
  });

  it("section đã accepted (Product Overview) không hiện 'chưa soạn'", async () => {
    await assembleDocument(P, await version());

    renderWithIntl(<ReadOnlyDocumentPage />);

    const section = (await screen.findByText(/1\. Product Overview/)).closest("article");
    expect(section).not.toBeNull();
    expect(section!.textContent).not.toContain("chưa soạn");
  });

  it("đọc tài liệu hỏng thì hiện lỗi, không crash trang trắng", async () => {
    mockServer.use(http.get("*/projects/:projectId/document", () => HttpResponse.json({ data: null, error: { code: "INTERNAL", message: "Lỗi máy chủ" } }, { status: 500 })));

    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await screen.findByText(/Không tải được tài liệu/)).toBeInTheDocument();
  });
});

describe("view/page.tsx - comment ghim vào nội dung (UC-49)", () => {
  it("bấm 💬 ở một mục ⇒ soạn comment ghim vào mục đó trên bản nháp ⇒ đăng xong hiện trong panel + số comment cạnh mục", async () => {
    renderWithIntl(<ReadOnlyDocumentPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Comment mục §1 Product Overview" }));
    const composer = screen.getByLabelText("Comment mới");
    expect(composer.textContent).toContain("Ghim vào: §1 Product Overview · bản nháp");

    fireEvent.click(within(composer).getByRole("button", { name: "Đăng comment" }));
    expect(await within(composer).findByRole("alert")).toHaveTextContent("Comment không được để trống.");

    fireEvent.change(within(composer).getByLabelText("Viết comment"), { target: { value: "Tầm nhìn còn chung chung" } });
    fireEvent.click(within(composer).getByRole("button", { name: "Đăng comment" }));

    const card = await screen.findByRole("listitem", { name: "Comment CM-001" });
    expect(card.textContent).toContain("Tầm nhìn còn chung chung");
    expect(card.textContent).toContain("Ghim vào: 1 Product Overview");
    expect(screen.queryByLabelText("Comment mới")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xem 1 comment" })).toBeInTheDocument();
  });

  it("ghim vào một đoạn ⇒ nhãn `› Block n`; trả lời hiện dưới comment", async () => {
    renderWithIntl(<ReadOnlyDocumentPage />);

    const blockButtons = await screen.findAllByRole("button", { name: /^Comment đoạn 1 của §1 Product Overview$/ });
    fireEvent.click(blockButtons[0]);
    const composer = screen.getByLabelText("Comment mới");
    fireEvent.change(within(composer).getByLabelText("Viết comment"), { target: { value: "Đoạn này cần số liệu" } });
    fireEvent.click(within(composer).getByRole("button", { name: "Đăng comment" }));

    const card = await screen.findByRole("listitem", { name: "Comment CM-001" });
    expect(card.textContent).toContain("› Block 1");

    const box = within(card).getByRole("combobox", { name: "Trả lời…" });
    fireEvent.focus(box);
    fireEvent.change(box, { target: { value: "Đã ghi nhận" } });
    fireEvent.click(within(card).getByRole("button", { name: "Gửi" }));
    // Chờ danh sách trả lời — đừng tìm theo chữ: ô trả lời (textarea) cũng mang đúng chữ đó cho tới khi gửi xong
    const replies = await within(screen.getByRole("listitem", { name: "Comment CM-001" })).findByRole("list", { name: "Trả lời" });
    expect(within(replies).getByText("Đã ghi nhận")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "Trả lời…" })).toHaveValue(""));
  });

  it("Viewer, dự án chưa có baseline ⇒ không có nút 💬, panel nói chỉ comment trên bản đã phát hành", async () => {
    orgId.value = "org-1";
    const sources: string[] = [];
    mockServer.use(
      http.get("*/orgs/org-1", () => HttpResponse.json({ data: { _id: "org-1", name: "Org", role: "viewer" }, error: null })),
      http.get("*/projects/:projectId/document", ({ request }) => {
        sources.push(new URL(request.url).searchParams.get("source") ?? "");
        return HttpResponse.json({ data: null, error: { code: "FORBIDDEN", message: "no" } }, { status: 403 });
      })
    );

    renderWithIntl(<ReadOnlyDocumentPage />);

    // FLF-466: Viewer chưa có bản phát hành ⇒ trạng thái trống, không gọi source=draft
    expect(await screen.findByText("Chưa có bản phát hành")).toBeInTheDocument();
    expect(sources).toEqual([]);
    expect(screen.queryByText(/1\. Product Overview/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Comment mục/ })).not.toBeInTheDocument();
    // Không có bản phát hành ⇒ không có nút tải; quay về danh sách dự án, không về workspace
    expect(screen.queryByRole("button", { name: /^Tải bản/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Về danh sách dự án/ })).toHaveAttribute("href", "/home");
  });

  it("Viewer mở bản đã phát hành ⇒ tải .docx của đúng bản đó (source=baseline)", async () => {
    orgId.value = "org-1";
    let query = "";
    mockServer.use(
      http.get("*/orgs/org-1", () => HttpResponse.json({ data: { _id: "org-1", name: "Org", role: "viewer" }, error: null })),
      http.get("*/projects/:projectId/baselines", () =>
        HttpResponse.json({ data: [{ id: "bl-1", version: "1.0", spine_version: 1, signed_by: "u", signed_at: "2026-10-01T00:00:00.000Z" }], error: null })
      ),
      http.get("*/projects/:projectId/export/word", ({ request }) => {
        query = new URL(request.url).search;
        return new HttpResponse("docx", { headers: { "Content-Disposition": 'attachment; filename="SRS_v1.0.docx"' } });
      })
    );
    const createUrl = vi.fn(() => "blob:x");
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: vi.fn() });

    renderWithIntl(<ReadOnlyDocumentPage />);

    fireEvent.click(await screen.findByRole("button", { name: "Tải bản 1.0 (.docx)" }));
    await waitFor(() => expect(createUrl).toHaveBeenCalled());
    expect(query).toBe("?source=baseline&baseline_id=bl-1");
  });
  it("Lead đánh dấu đã xử lý ⇒ comment rời tab Đang mở sang tab Đã đóng, số đếm cập nhật", async () => {
    orgId.value = "org-1";
    mockServer.use(http.get("*/orgs/org-1", () => HttpResponse.json({ data: { _id: "org-1", name: "Org", role: "lead" }, error: null })));
    await assembleDocument(P, await version());
    await createComment(P, { version: { source: "draft" }, anchor: { section_id: "fixed:1", block_index: null }, text: "Tầm nhìn còn chung chung" });

    renderWithIntl(<ReadOnlyDocumentPage />);

    const card = await screen.findByRole("listitem", { name: "Comment CM-001" });
    // "Đã sửa" gắn một lượt thay đổi ghi sau comment: chọn lượt rồi xác nhận
    mockServer.use(
      http.get("*/projects/:projectId/comments/:commentId/fix-candidates", () =>
        HttpResponse.json({ data: [{ txn: "t1", by: null, at: new Date().toISOString(), count: 1, changes: [] }], error: null })
      )
    );
    fireEvent.click(within(card).getByRole("button", { name: "Xử lý comment" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Đã sửa" }));
    fireEvent.click(await within(card).findByRole("button", { name: "Xác nhận đã sửa" }));
    expect(await screen.findByRole("tab", { name: "Đang mở (0)" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByRole("listitem", { name: "Comment CM-001" })).not.toBeInTheDocument();
    expect(screen.getByText("Không có comment nào đang mở.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "Đã đóng (1)" }));
    expect(within(await screen.findByRole("listitem", { name: "Comment CM-001" })).getByText("Đã xử lý")).toBeInTheDocument();
  });

  it("người khác xử lý comment ⇒ quay lại tab thì panel tự cập nhật, không cần F5", async () => {
    await assembleDocument(P, await version());
    await createComment(P, { version: { source: "draft" }, anchor: { section_id: "fixed:1", block_index: null }, text: "Tầm nhìn còn chung chung" });

    renderWithIntl(<ReadOnlyDocumentPage />);
    expect(await screen.findByRole("listitem", { name: "Comment CM-001" })).toBeInTheDocument();

    await resolveComment(P, "CM-001", { kind: "fixed", txn: "t1" });
    fireEvent(window, new Event("focus"));

    expect(await screen.findByRole("tab", { name: "Đã đóng (1)" })).toBeInTheDocument();
    expect(screen.queryByRole("listitem", { name: "Comment CM-001" })).not.toBeInTheDocument();
  });

  it("lượt tải comment cũ về muộn không đè dữ liệu của lượt mới hơn", async () => {
    await assembleDocument(P, await version());
    await createComment(P, { version: { source: "draft" }, anchor: { section_id: "fixed:1", block_index: null }, text: "Tầm nhìn còn chung chung" });
    let calls = 0;
    // Lượt đầu (lúc mở trang) chậm và trả dữ liệu cũ; lượt sau (quay lại tab) rơi xuống handler mock, có CM-001
    mockServer.use(
      http.get("*/projects/:projectId/comments", async () => {
        calls += 1;
        if (calls === 1) {
          await delay(300);
          return HttpResponse.json({ data: [], error: null });
        }
        return undefined;
      })
    );

    renderWithIntl(<ReadOnlyDocumentPage />);
    fireEvent(window, new Event("focus"));
    expect(await screen.findByRole("listitem", { name: "Comment CM-001" })).toBeInTheDocument();

    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("listitem", { name: "Comment CM-001" })).toBeInTheDocument();
  });

  it("link thông báo ?comment= tới comment đã đóng ⇒ tự mở tab Đã đóng", async () => {
    await assembleDocument(P, await version());
    await createComment(P, { version: { source: "draft" }, anchor: { section_id: "fixed:1", block_index: null }, text: "Tầm nhìn còn chung chung" });
    await resolveComment(P, "CM-001", { kind: "fixed", txn: "t1" });
    nav.search = "comment=CM-001";

    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await screen.findByRole("listitem", { name: "Comment CM-001" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Đã đóng (1)" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("view/page.tsx - chip ngôn ngữ chỉ đọc (FLF-265)", () => {
  beforeEach(() => resetMockTranslationState());

  const chip = async () => {
    await screen.findByText(/1\. Product Overview/);
    return screen.queryByTitle(/^Ngôn ngữ tài liệu/);
  };

  it("dự án vi ⇒ chip “Tiếng Việt” (theo meta.translation của tài liệu); không có nút dịch nào", async () => {
    mockState.project.documentLanguage = "vi";

    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await chip()).toHaveTextContent("Tiếng Việt");
    expect(screen.queryByRole("button", { name: /Dịch/ })).toBeNull();
  });

  it("dự án mode 2 cũ chưa có field ⇒ “English”", async () => {
    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await chip()).toHaveTextContent("English");
  });

  it("mode 1 (ngôn ngữ theo file, client chưa biết) ⇒ không có chip", async () => {
    mockState.project = { ...mockState.project, mode: "import" };

    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await chip()).toBeNull();
  });

  it("FLF-480 (ChoViet #14): mode 1 chưa lưu documentLanguage nhưng BE trả document_language ⇒ dùng giá trị đó, không rơi về English", async () => {
    mockState.project = { ...mockState.project, mode: "import", document_language: "vi" };

    renderWithIntl(<ReadOnlyDocumentPage />);

    expect(await chip()).toHaveTextContent("Tiếng Việt");
  });
});
