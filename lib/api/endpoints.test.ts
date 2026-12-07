import { beforeEach, describe, expect, it, vi } from "vitest";
import { streamSse } from "../ai-stream";
import * as admin from "./admin";
import * as billing from "./billing";
import * as changeRequests from "./change-requests";
import * as chat from "./chat";
import * as comments from "./comments";
import { ApiClientError, apiCall, authFetch, type ApiCallBehavior } from "./client";
import * as documents from "./documents";
import * as exportApi from "./export";
import * as files from "./files";
import * as flags from "./flags";
import * as folders from "./folders";
import * as importApi from "./import";
import * as notifications from "./notifications";
import * as pipeline from "./pipeline";
import * as projects from "./projects";
import * as spine from "./spine";
import * as translations from "./translations";
import * as versions from "./versions";

vi.mock("./client", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  apiCall: vi.fn(async () => ({ data: null, error: null })),
  authFetch: vi.fn(),
}));

vi.mock("../ai-stream", () => ({
  streamSse: vi.fn(async () => {}),
}));

const post = (body?: unknown) => ({
  method: "POST",
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});

type EndpointCase = [name: string, call: () => unknown, path: string, init?: RequestInit, behavior?: ApiCallBehavior];
/** Nơi gọi tự báo hết credit trong hộp của nó ⇒ không bật hộp hết credit của trang. */
const OWN_CREDIT = { ownCreditMessage: true } as const;

const cases: EndpointCase[] = [
  ["listProjects", () => projects.listProjects("active"), "/projects?status=active"],
  [
    "listProjectsPage",
    () => projects.listProjectsPage({ page: 2, limit: 24, status: "active", q: "ngan hang", sort: "updated", folder: "none" }),
    "/projects?page=2&limit=24&status=active&q=ngan+hang&sort=updated&folder=none",
  ],
  ["getProject", () => projects.getProject("p1"), "/projects/p1"],
  ["createProject", () => projects.createProject("App"), "/projects", post({ name: "App" })],
  ["createProject (mode 1)", () => projects.createProject("App", "import"), "/projects", post({ name: "App", mode: "import" })],
  [
    "createProject (trong thư mục)",
    () => projects.createProject("App", "fpt", "f1"),
    "/projects",
    post({ name: "App", mode: "fpt", folderId: "f1" }),
  ],
  [
    "createProject (ngôn ngữ tài liệu)",
    () => projects.createProject("App", "fpt", undefined, "vi"),
    "/projects",
    post({ name: "App", mode: "fpt", documentLanguage: "vi" }),
  ],
  [
    "renameProject",
    () => projects.renameProject("p1", "Mới"),
    "/projects/p1/name",
    { method: "PATCH", body: JSON.stringify({ name: "Mới" }) },
  ],
  ["deleteProject (archive)", () => projects.deleteProject("p1"), "/projects/p1", { method: "DELETE" }],
  [
    "deleteProject (hard)",
    () => projects.deleteProject("p1", { hard: true }),
    "/projects/p1?hard=true",
    { method: "DELETE" },
  ],
  [
    "moveProjectToFolder",
    () => projects.moveProjectToFolder("p1", "f1"),
    "/projects/p1/folder",
    { method: "PATCH", body: JSON.stringify({ folderId: "f1" }) },
  ],
  [
    "setErdNotation",
    () => projects.setErdNotation("p1", "crowsfoot"),
    "/projects/p1/erd-notation",
    { method: "PATCH", body: JSON.stringify({ erdNotation: "crowsfoot" }) },
  ],
  [
    "setSequenceLevel",
    () => projects.setSequenceLevel("p1", "component"),
    "/projects/p1/sequence-level",
    { method: "PATCH", body: JSON.stringify({ sequenceLevel: "component" }) },
  ],
  [
    "setDocumentLanguage",
    () => projects.setDocumentLanguage("p1", "en"),
    "/projects/p1/document-language",
    { method: "PATCH", body: JSON.stringify({ documentLanguage: "en" }) },
  ],
  ["listFolders", () => folders.listFolders(), "/folders"],
  ["createFolder", () => folders.createFolder({ name: "A", color: "blue" }), "/folders", post({ name: "A", color: "blue" })],
  [
    "updateFolder",
    () => folders.updateFolder("f1", { name: "B" }),
    "/folders/f1",
    { method: "PATCH", body: JSON.stringify({ name: "B" }) },
  ],
  ["deleteFolder", () => folders.deleteFolder("f1"), "/folders/f1", { method: "DELETE" }],
  [
    "addProjectsToFolder",
    () => folders.addProjectsToFolder("f1", ["p1", "p2"]),
    "/folders/f1/projects",
    post({ projectIds: ["p1", "p2"] }),
  ],
  ["listChatSessions", () => chat.listChatSessions("p1"), "/projects/p1/chats"],
  ["createChatSession", () => chat.createChatSession("p1"), "/projects/p1/chats", post()],
  ["getChatSession", () => chat.getChatSession("p1", "c1"), "/projects/p1/chats/c1"],
  ["deleteChatSession", () => chat.deleteChatSession("p1", "c1"), "/projects/p1/chats/c1", { method: "DELETE" }],
  [
    "estimateActionCost",
    () => chat.estimateActionCost("chat"),
    "/ai-actions/estimate-cost",
    post({ actionType: "chat" }),
  ],
  ["listProjectDocuments", () => documents.listProjectDocuments("p1"), "/projects/p1/documents"],
  [
    "deleteProjectDocument",
    () => documents.deleteProjectDocument("p1", "d1"),
    "/projects/p1/documents/d1",
    { method: "DELETE" },
  ],
  ["getSpine", () => spine.getSpine("p1"), "/projects/p1/spine"],
  ["listChanges", () => spine.listChanges("p1", { from: 3, to: 9 }), "/projects/p1/changes?from=3&to=9"],
  [
    "previewChanges",
    () => spine.previewChanges("p1", { instruction: "Đổi tên", base_version: 4 }),
    "/projects/p1/changes/preview",
    post({ instruction: "Đổi tên", base_version: 4 }),
  ],
  [
    "applyChanges",
    () => spine.applyChanges("p1", { ops: [{ op: "set", path: "project.name", value: "X" }], base_version: 4 }),
    "/projects/p1/changes",
    post({ ops: [{ op: "set", path: "project.name", value: "X" }], base_version: 4 }),
  ],
  [
    "reconcile (base_version)",
    () => spine.reconcile("p1", { base_version: 4 }),
    "/projects/p1/reconcile",
    post({ base_version: 4 }),
  ],
  [
    "reconcile (base_version + preview_id)",
    () => spine.reconcile("p1", { base_version: 4, preview_id: "pv1" }),
    "/projects/p1/reconcile",
    post({ base_version: 4, preview_id: "pv1" }),
  ],
  [
    "undoLastChange (base_version)",
    () => spine.undoLastChange("p1", { base_version: 4 }),
    "/projects/p1/undo",
    post({ base_version: 4 }),
  ],
  [
    "editAssumption (FLF-221)",
    () => spine.editAssumption("p1", "AS01", { statement_vi: "Chỉ dùng nội bộ", base_version: 4 }),
    "/projects/p1/assumptions/AS01",
    { method: "PATCH", body: JSON.stringify({ statement_vi: "Chỉ dùng nội bộ", base_version: 4 }) },
  ],
  [
    "getTraceability",
    () => spine.getTraceability("p1", { entity: "actor", id: "A01" }),
    "/projects/p1/traceability?entity=actor&id=A01",
  ],
  ["getProgress", () => pipeline.getProgress("p1"), "/projects/p1/progress"],
  ["getProjectVersion", () => pipeline.getProjectVersion("p1"), "/projects/p1/version"],
  ["listSteps", () => pipeline.listSteps("p1"), "/projects/p1/steps"],
  [
    "answerStep",
    () => pipeline.answerStep("p1", "S-3.1", { session_id: "c1", answers: [{ question_id: "q1", answer: "Có" }] }),
    "/projects/p1/steps/S-3.1/answer",
    post({ session_id: "c1", answers: [{ question_id: "q1", answer: "Có" }] }),
  ],
  [
    "answerStep (message, FLF-221)",
    () => pipeline.answerStep("p1", "S-3.1", { session_id: "c1", answers: [], message: "Bản web trước" }),
    "/projects/p1/steps/S-3.1/answer",
    post({ session_id: "c1", answers: [], message: "Bản web trước" }),
  ],
  [
    "submitGate",
    () => pipeline.submitGate("p1", "S-3.1", { session_id: "c1", action: "accept", base_version: 7 }),
    "/projects/p1/steps/S-3.1/gate",
    post({ session_id: "c1", action: "accept", base_version: 7 }),
  ],
  ["resumeProject", () => pipeline.resumeProject("p1"), "/projects/p1/resume", { method: "POST" }],
  ["listFlags", () => flags.listFlags("p1", { level: "red", open: true }), "/projects/p1/flags?level=red&open=true"],
  ["recomputeFlags", () => flags.recomputeFlags("p1"), "/projects/p1/flags/recompute", post()],
  [
    "waiveFlag",
    () => flags.waiveFlag("p1", "f1", "Chấp nhận rủi ro vì phạm vi MVP"),
    "/projects/p1/flags/f1/waive",
    post({ reason: "Chấp nhận rủi ro vì phạm vi MVP" }),
  ],
  [
    "keepFlag",
    () => flags.keepFlag("p1", "f1", "Khách hàng chốt số đo ở bản sau, đã đồng ý"),
    "/projects/p1/flags/f1/keep",
    post({ reason: "Khách hàng chốt số đo ở bản sau, đã đồng ý" }),
  ],
  [
    "assembleDocument",
    () => exportApi.assembleDocument("p1", 4),
    "/projects/p1/assemble",
    post({ base_version: 4 }),
  ],
  ["getDocument", () => exportApi.getDocument("p1", "baseline"), "/projects/p1/document?source=baseline"],
  // ─── FLF-265: dịch tài liệu theo lô (#26, #27) — body strict, bỏ trống ⇒ BE dùng số lô mặc định ───
  ["getTranslationStatus", () => translations.getTranslationStatus("p1"), "/projects/p1/translations/status"],
  ["runTranslation (số lô mặc định của BE)", () => translations.runTranslation("p1"), "/projects/p1/translations/run", post({}), OWN_CREDIT],
  ["runTranslation (max_batches)", () => translations.runTranslation("p1", 2), "/projects/p1/translations/run", post({ max_batches: 2 }), OWN_CREDIT],
  // ─── FLF-334 B: ngôn ngữ đích + đích snapshot của lượt tải bị 409 ───
  ["getTranslationStatus (locale)", () => translations.getTranslationStatus("p1", { locale: "vi" }), "/projects/p1/translations/status?locale=vi"],
  [
    "getTranslationStatus (locale + baseline)",
    () => translations.getTranslationStatus("p1", { locale: "vi", baselineId: "BL001" }),
    "/projects/p1/translations/status?locale=vi&baseline_id=BL001",
  ],
  [
    "getTranslationStatus (locale + version)",
    () => translations.getTranslationStatus("p1", { locale: "en", version: "1.0" }),
    "/projects/p1/translations/status?locale=en&version=1.0",
  ],
  [
    "runTranslation (locale + version)",
    () => translations.runTranslation("p1", 2, { locale: "vi", version: "2.0" }),
    "/projects/p1/translations/run",
    post({ max_batches: 2, locale: "vi", version: "2.0" }),
    OWN_CREDIT,
  ],
  [
    "runTranslation (locale + baseline)",
    () => translations.runTranslation("p1", undefined, { locale: "vi", baselineId: "BL002" }),
    "/projects/p1/translations/run",
    post({ locale: "vi", baseline_id: "BL002" }),
    OWN_CREDIT,
  ],
  ["listBaselines", () => exportApi.listBaselines("p1"), "/projects/p1/baselines"],
  ["listComments", () => comments.listComments("p1"), "/projects/p1/comments?status=open"],
  ["listComments all", () => comments.listComments("p1", "all"), "/projects/p1/comments?status=all"],
  [
    "createComment",
    () => comments.createComment("p1", { version: { source: "draft" }, anchor: { section_id: "fixed:2.1", block_index: 0 }, text: "Rõ hơn" }),
    "/projects/p1/comments",
    post({ version: { source: "draft" }, anchor: { section_id: "fixed:2.1", block_index: 0 }, text: "Rõ hơn" }),
  ],
  ["replyComment", () => comments.replyComment("p1", "CM-001", "Đồng ý"), "/projects/p1/comments/CM-001/replies", post({ text: "Đồng ý" })],
  [
    "replyComment (có tag)",
    () => comments.replyComment("p1", "CM-001", "@Lân xem", ["u2"]),
    "/projects/p1/comments/CM-001/replies",
    post({ text: "@Lân xem", mention_ids: ["u2"] }),
  ],
  ["assignComment", () => comments.assignComment("p1", "CM-001", "u2"), "/projects/p1/comments/CM-001/assignee", { method: "PATCH", body: JSON.stringify({ assignee_id: "u2" }) }],
  ["assignComment (bỏ giao)", () => comments.assignComment("p1", "CM-001", null), "/projects/p1/comments/CM-001/assignee", { method: "PATCH", body: JSON.stringify({ assignee_id: null }) }],
  ["createBaseline", () => exportApi.createBaseline("p1", 12), "/projects/p1/baseline", post({ base_version: 12 })],
  ["submitBaseline", () => exportApi.submitBaseline("p1", 12), "/projects/p1/baseline/submit", post({ base_version: 12 })],
  [
    "rejectBaseline",
    () => exportApi.rejectBaseline("p1", 12, "Thiếu luồng huỷ", ["CM-001"]),
    "/projects/p1/baseline/reject",
    post({ base_version: 12, reason: "Thiếu luồng huỷ", comment_ids: ["CM-001"] }),
  ],
  [
    "createComment (ghim cả section)",
    () => comments.createComment("p1", { version: { source: "draft" }, anchor: { section_id: "fixed:2.1" }, text: "Xem lại" }),
    "/projects/p1/comments",
    post({ version: { source: "draft" }, anchor: { section_id: "fixed:2.1" }, text: "Xem lại" }),
  ],
  ["resolveComment", () => comments.resolveComment("p1", "CM-001", { kind: "fixed", txn: "t1" }), "/projects/p1/comments/CM-001/resolve", post({ kind: "fixed", txn: "t1" })],
  ["listFixCandidates", () => comments.listFixCandidates("p1", "CM-001"), "/projects/p1/comments/CM-001/fix-candidates"],
  ["fetchNotifications", () => notifications.fetchNotifications({ unread: true }), "/notifications?unread=1"],
  ["fetchUnreadCount", () => notifications.fetchUnreadCount(), "/notifications/unread-count"],
  [
    "markNotificationRead",
    () => notifications.markNotificationRead("n1"),
    "/notifications/n1/read",
    { method: "PATCH" },
  ],
  [
    "markAllNotificationsRead",
    () => notifications.markAllNotificationsRead(),
    "/notifications/read-all",
    { method: "PATCH" },
  ],
  // Các hàm billing ném lỗi khi data = null (mock trả null) — chỉ kiểm endpoint
  ["fetchBalance", () => billing.fetchBalance().catch(() => undefined), "/billing/balance"],
  ["fetchPackages", () => billing.fetchPackages().catch(() => undefined), "/billing/packages"],
  [
    "createCheckout",
    () => billing.createCheckout("pkg1").catch(() => undefined),
    "/billing/checkout",
    post({ packageId: "pkg1" }),
  ],
  ["fetchCheckout", () => billing.fetchCheckout("i1").catch(() => undefined), "/billing/checkout/i1"],
  ["upgradePlan", () => billing.upgradePlan("pro").catch(() => undefined), "/billing/upgrade", post({ plan: "pro" })],
  ["fetchTransactions", () => billing.fetchTransactions(2), "/billing/transactions?page=2&limit=20"],
  ["fetchAdminUsers", () => admin.fetchAdminUsers({ page: 2, q: "an" }), "/admin/users?page=2&q=an"],
  // Các hàm admin dưới ném lỗi khi data = null (mock trả null) — chỉ kiểm endpoint
  ["fetchAdminUser", () => admin.fetchAdminUser("u1").catch(() => undefined), "/admin/users/u1"],
  ["fetchAdminMetrics", () => admin.fetchAdminMetrics().catch(() => undefined), "/admin/metrics"],
  [
    "fetchAiCost",
    () => admin.fetchAiCost({ groupBy: "day" }).catch(() => undefined),
    "/admin/ai-cost?groupBy=day",
  ],
  ["fetchAdminFeedback", () => admin.fetchAdminFeedback(), "/admin/feedback"],
  ["fetchAdminFeedback (trang + tìm)", () => admin.fetchAdminFeedback({ page: 2, limit: 20, q: "dark" }), "/admin/feedback?page=2&limit=20&q=dark"],
  ["fetchTemplateGaps", () => admin.fetchTemplateGaps(3, 20), "/admin/template-gaps?page=3&limit=20"],
  [
    "fetchAiCostPage",
    () => admin.fetchAiCostPage({ groupBy: "user" }, 2, 20).catch(() => undefined),
    "/admin/ai-cost?groupBy=user&page=2&limit=20",
  ],
  // ─── mode 1: import (#3–#10) — route `/projects/:id/import…` ───
  ["confirmLatest", () => importApi.confirmLatest("p1", "i1"), "/projects/p1/import/confirm-latest", post({ import_id: "i1" })],
  ["getImport", () => importApi.getImport("p1"), "/projects/p1/import"],
  [
    "patchMapping",
    () => importApi.patchMapping("p1", { import_id: "i1", headings: [{ block_id: "B0007", section_id: "fixed:3.1.2" }], confirm_all: true }),
    "/projects/p1/import/mapping",
    { method: "PATCH", body: JSON.stringify({ import_id: "i1", headings: [{ block_id: "B0007", section_id: "fixed:3.1.2" }], confirm_all: true }) },
  ],
  ["startExtraction", () => importApi.startExtraction("p1", "i1"), "/projects/p1/import/extract", post({ import_id: "i1" })],
  ["finalizeImport", () => importApi.finalizeImport("p1", "i1", 7), "/projects/p1/import/finalize", post({ import_id: "i1", base_version: 7 })],
  ["resumeImport", () => importApi.resumeImport("p1", "i1"), "/projects/p1/import/resume", post({ import_id: "i1" })],
  ["getLayoutPreview (2.9a)", () => importApi.getLayoutPreview("p1"), "/projects/p1/import/layout-preview"],
  ["confirmLayoutPreview (2.9a)", () => importApi.confirmLayoutPreview("p1"), "/projects/p1/import/layout-preview/confirm", { method: "POST" }],
  ["getGapReport", () => importApi.getGapReport("p1"), "/projects/p1/gap-report"],
  // ─── mode 1 v2: step-plan (#32–#33, FLF-182) ───
  ["getStepPlan", () => importApi.getStepPlan("p1"), "/projects/p1/step-plan"],
  [
    "patchStepPlan",
    () => importApi.patchStepPlan("p1", { step_id: "B-0.1", enabled: true }),
    "/projects/p1/step-plan",
    { method: "PATCH", body: JSON.stringify({ step_id: "B-0.1", enabled: true }) },
  ],
  // ─── mode 1: version + release (#12, #13, #15, #31) ───
  ["listVersions", () => versions.listVersions("p1"), "/projects/p1/versions"],
  ["getVersionBlocks", () => versions.getVersionBlocks("p1", "0.2"), "/projects/p1/versions/0.2/blocks"],
  ["getVersionBlocks (mã hoá version)", () => versions.getVersionBlocks("p1", "0.2/x"), "/projects/p1/versions/0.2%2Fx/blocks"],
  ["compareVersions", () => versions.compareVersions("p1", "0.1", "0.2"), "/projects/p1/versions/compare?from=0.1&to=0.2"],
  ["releaseDocument", () => versions.releaseDocument("p1", 12), "/projects/p1/release", post({ base_version: 12 })],
  ["releaseDocument (AI viết gọn, FLF-492)", () => versions.releaseDocument("p1", 12, { concise_record: true }), "/projects/p1/release", post({ base_version: 12, concise_record: true })],
  ["getReviewPackage", () => versions.getReviewPackage("p1"), "/projects/p1/review-package"],
  ["submitReviewPackage", () => versions.submitReviewPackage("p1", 12), "/projects/p1/review-package/submit", post({ base_version: 12 })],
  ["requestPackageChanges", () => versions.requestPackageChanges("p1", 12, "Chưa đúng ý khách hàng"), "/projects/p1/review-package/request-changes", post({ base_version: 12, reason: "Chưa đúng ý khách hàng" })],
  // ─── mode 1: change request (#16–#30) ───
  [
    "createCr",
    () =>
      changeRequests.createCr("p1", {
        title: "T",
        description: "D",
        source: { kind: "gap_report", ref: "gap-report 0.1", note: null },
        requester: "PM Lan",
      }),
    "/projects/p1/change-requests",
    post({ title: "T", description: "D", source: { kind: "gap_report", ref: "gap-report 0.1", note: null }, requester: "PM Lan" }),
  ],
  ["listCrs", () => changeRequests.listCrs("p1"), "/projects/p1/change-requests"],
  ["listCrs (lọc trạng thái)", () => changeRequests.listCrs("p1", "in_review"), "/projects/p1/change-requests?status=in_review"],
  ["getCr", () => changeRequests.getCr("p1", "CR-001"), "/projects/p1/change-requests/CR-001"],
  ["getCr (mã hoá id)", () => changeRequests.getCr("p1", "CR/1 x"), "/projects/p1/change-requests/CR%2F1%20x"],
  ...(["clarify", "impact", "propose", "verify", "submit", "revise", "resume"] as const).map(
    (action): EndpointCase => [
      `runCrAction ${action}`,
      () => changeRequests.runCrAction("p1", "CR-001", action),
      `/projects/p1/change-requests/CR-001/${action}`,
      post({}),
    ]
  ),
  [
    "answerClarifications",
    () => changeRequests.answerClarifications("p1", "CR-001", ["Có", "Mọi thiết bị"]),
    "/projects/p1/change-requests/CR-001/answers",
    post({ answers: ["Có", "Mọi thiết bị"] }),
  ],
  [
    "patchLocation",
    () => changeRequests.patchLocation("p1", "CR-001", "L002", { conclusion: "not_related", reason: "Chỉ nhắc tên" }),
    "/projects/p1/change-requests/CR-001/locations/L002",
    { method: "PATCH", body: JSON.stringify({ conclusion: "not_related", reason: "Chỉ nhắc tên" }) },
  ],
  [
    "decideGroup",
    () => changeRequests.decideGroup("p1", "CR-001", "G1", { decision: "rejected", reason: "Ngoài phạm vi 1.0", base_version: 9 }),
    "/projects/p1/change-requests/CR-001/groups/G1/decision",
    post({ decision: "rejected", reason: "Ngoài phạm vi 1.0", base_version: 9 }),
  ],
  [
    "closeCr",
    () => changeRequests.closeCr("p1", "CR-001", "Stakeholder rút yêu cầu"),
    "/projects/p1/change-requests/CR-001/close",
    post({ reason: "Stakeholder rút yêu cầu" }),
  ],
  [
    "cancelCr",
    () => changeRequests.cancelCr("p1", "CR-001", "Tạo nhầm change request"),
    "/projects/p1/change-requests/CR-001/cancel",
    post({ reason: "Tạo nhầm change request" }),
  ],
];

describe("lib/api wrappers", () => {
  beforeEach(() => {
    vi.mocked(apiCall).mockClear();
    vi.mocked(authFetch).mockReset();
    vi.mocked(streamSse).mockClear();
  });

  it.each(cases)("%s gọi đúng endpoint", async (_name, call, path, init, behavior) => {
    await call();

    if (behavior) {
      expect(apiCall).toHaveBeenCalledWith(path, init, true, behavior);
    } else if (init) {
      expect(apiCall).toHaveBeenCalledWith(path, init);
    } else {
      expect(apiCall).toHaveBeenCalledWith(path);
    }
  });

  it("renderDiagramsBatch gửi MỘT request với danh sách id sơ đồ (FLF-493)", async () => {
    const { renderDiagramsBatch } = await import("./spine");
    const signal = new AbortController().signal;
    await renderDiagramsBatch("p1", ["D19", "D21"], signal);
    expect(apiCall).toHaveBeenCalledTimes(1);
    const [path, init] = vi.mocked(apiCall).mock.calls[0];
    expect(path).toBe("/projects/p1/diagrams/render");
    expect(JSON.parse(init?.body as string)).toEqual({ diagram_ids: ["D19", "D21"], force: true });
    expect(init?.signal).toBe(signal);
  });

  it("uploadProjectDocument gửi file qua FormData", async () => {
    const file = new File(["nội dung"], "brief.md", { type: "text/markdown" });

    await documents.uploadProjectDocument("p1", file);

    const [path, init] = vi.mocked(apiCall).mock.calls[0];
    expect(path).toBe("/projects/p1/documents");
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.body as FormData).get("file")).toBe(file);
  });

  it("getRunEstimate gọi /run-estimate với scope + from (FLF-332)", async () => {
    await pipeline.getRunEstimate("p1", { scope: "all", from: "S-1" });
    expect(apiCall).toHaveBeenCalledWith("/projects/p1/run-estimate?scope=all&from=S-1");
    await pipeline.getRunEstimate("p1");
    expect(apiCall).toHaveBeenCalledWith("/projects/p1/run-estimate");
    await pipeline.getRunEstimate("p1", { scope_kind: "after_brief" });
    expect(apiCall).toHaveBeenCalledWith("/projects/p1/run-estimate?scope_kind=after_brief");
  });

  it("ackRunEstimate POST /run-estimate/ack (FLF-466)", async () => {
    await pipeline.ackRunEstimate("p1");
    expect(apiCall).toHaveBeenCalledWith("/projects/p1/run-estimate/ack", { method: "POST" });
  });

  it("runStep mở luồng SSE của step", async () => {
    const handlers = { onEvent: vi.fn() };

    await pipeline.runStep("p1", "S-3.1", { session_id: "c1", base_version: 3 }, handlers);

    expect(streamSse).toHaveBeenCalledWith(
      "/projects/p1/steps/S-3.1/run",
      { session_id: "c1", base_version: 3 },
      handlers
    );
  });

  it("downloadWordExport trả {blob, filename} khi OK; filename đọc từ Content-Disposition", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(
      new Response("docx-bytes", {
        status: 200,
        headers: { "Content-Disposition": 'attachment; filename="Du-an-v1-draft.docx"' },
      })
    );

    const result = await exportApi.downloadWordExport("p1");

    expect(authFetch).toHaveBeenCalledWith("/projects/p1/export/word?source=draft");
    expect(await result.blob.text()).toBe("docx-bytes");
    expect(result.filename).toBe("Du-an-v1-draft.docx");
  });

  it("downloadWordExport trả filename null khi thiếu Content-Disposition", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(new Response("docx-bytes", { status: 200 }));

    const result = await exportApi.downloadWordExport("p1");

    expect(result.filename).toBeNull();
  });

  it("downloadWordExport gửi baseline_id khi có", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(new Response("docx-bytes", { status: 200 }));

    await exportApi.downloadWordExport("p1", "baseline", "B1");

    expect(authFetch).toHaveBeenCalledWith("/projects/p1/export/word?source=baseline&baseline_id=B1");
  });

  it("downloadWordExport ném lỗi kèm đúng code/thông điệp BE khi chưa có bản ghép (không hard-code EXPORT_FAILED)", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "NO_WORKING_DRAFT", message: "Chưa assemble" }, meta: { hint: "S-8.2" } }), {
        status: 409,
      })
    );

    const promise = exportApi.downloadWordExport("p1");

    await expect(promise).rejects.toBeInstanceOf(ApiClientError);
    // `message` dịch theo mã; câu gốc của BE (kèm hint) ở `rawMessage`.
    await expect(promise).rejects.toMatchObject({
      status: 409,
      code: "NO_WORKING_DRAFT",
      rawMessage: "Chưa assemble (S-8.2)",
    });
  });

  it("downloadWordExport dùng EXPORT_FAILED khi body lỗi không phải JSON hợp lệ", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(new Response("not json", { status: 500 }));

    const promise = exportApi.downloadWordExport("p1");

    await expect(promise).rejects.toMatchObject({ status: 500, code: "EXPORT_FAILED" });
  });

  it("downloadPdfExport gọi /export/pdf cùng query với Word, filename từ Content-Disposition (FLF-316)", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(
      new Response("%PDF-1.7", {
        status: 200,
        headers: { "Content-Type": "application/pdf", "Content-Disposition": 'attachment; filename="du-an-v1.0.pdf"' },
      })
    );

    const result = await exportApi.downloadPdfExport("p1", "baseline", "BL001");

    expect(authFetch).toHaveBeenCalledWith("/projects/p1/export/pdf?source=baseline&baseline_id=BL001");
    expect(await result.blob.text()).toBe("%PDF-1.7");
    expect(result.filename).toBe("du-an-v1.0.pdf");
  });

  it("FLF-334 B: downloadWordExport / downloadPdfExport gửi lang khi có; bỏ trống ⇒ URL như trước", async () => {
    vi.mocked(authFetch).mockImplementation(async () => new Response("bytes", { status: 200 }));

    await exportApi.downloadWordExport("p1", "draft", undefined, "en");
    await exportApi.downloadPdfExport("p1", "baseline", "BL001", "vi");
    await exportApi.downloadWordExport("p1", "baseline", "BL001");

    expect(vi.mocked(authFetch).mock.calls.map((c) => c[0])).toEqual([
      "/projects/p1/export/word?source=draft&lang=en",
      "/projects/p1/export/pdf?source=baseline&baseline_id=BL001&lang=vi",
      "/projects/p1/export/word?source=baseline&baseline_id=BL001",
    ]);
  });

  it("FLF-334 B: 409 TRANSLATION_INCOMPLETE của export ⇒ ApiClientError mang meta { locale, missing, total }", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({ data: null, error: { code: "TRANSLATION_INCOMPLETE", message: "Còn 4 đoạn chưa dịch" }, meta: { locale: "vi", missing: 4, total: 30 } }),
        { status: 409 }
      )
    );
    await expect(exportApi.downloadWordExport("p1", "draft", undefined, "vi")).rejects.toMatchObject({
      status: 409,
      code: "TRANSLATION_INCOMPLETE",
      meta: { locale: "vi", missing: 4, total: 30 },
    });
  });

  it("downloadPdfExport ném PDF_EXPORT_UNAVAILABLE khi BE không chuyển được PDF", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "PDF_EXPORT_UNAVAILABLE", message: "Chưa xuất được PDF lúc này." } }), { status: 503 })
    );

    await expect(exportApi.downloadPdfExport("p1")).rejects.toMatchObject({ status: 503, code: "PDF_EXPORT_UNAVAILABLE" });
  });

  it("fetchDiagramSvg trả nội dung SVG", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(new Response("<svg/>", { status: 200 }));

    await expect(spine.fetchDiagramSvg("p1", "D1")).resolves.toBe("<svg/>");
    expect(authFetch).toHaveBeenCalledWith("/projects/p1/diagrams/D1.svg");
  });

  it("fetchDiagramPng trả object URL từ blob PNG", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(new Response("png-bytes", { status: 200 }));
    const createObjectURL = vi.fn(() => "blob:mock-url");
    vi.stubGlobal("URL", { ...URL, createObjectURL });

    await expect(spine.fetchDiagramPng("p1", "D1")).resolves.toBe("blob:mock-url");
    expect(authFetch).toHaveBeenCalledWith("/projects/p1/diagrams/D1.png");

    vi.unstubAllGlobals();
  });

  it("getDocument gửi baseline_id khi có", async () => {
    await exportApi.getDocument("p1", "baseline", "B1");
    expect(apiCall).toHaveBeenCalledWith("/projects/p1/document?source=baseline&baseline_id=B1");
  });

  it("uploadImport / reuploadDocument gửi file .docx qua FormData field `file`", async () => {
    const file = new File(["PK"], "SRS.docx");

    await importApi.uploadImport("p1", file);
    await importApi.reuploadDocument("p1", file);

    const [[uploadPath, uploadInit], [reuploadPath, reuploadInit]] = vi.mocked(apiCall).mock.calls;
    expect(uploadPath).toBe("/projects/p1/import");
    expect(uploadInit?.method).toBe("POST");
    expect((uploadInit?.body as FormData).get("file")).toBe(file);
    // Ý định với file BE lấy từ dự án — không gửi kèm
    expect((uploadInit?.body as FormData).get("intent")).toBeNull();
    expect(reuploadPath).toBe("/projects/p1/reupload");
    expect(reuploadInit?.method).toBe("POST");
    expect((reuploadInit?.body as FormData).get("file")).toBe(file);
  });

  it("downloadGapReport tải `?format=docx` qua authFetch, tên file từ Content-Disposition", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(
      new Response("docx", { status: 200, headers: { "Content-Disposition": 'attachment; filename="Lumen_gap-report.docx"' } })
    );

    const result = await importApi.downloadGapReport("p1");

    expect(authFetch).toHaveBeenCalledWith("/projects/p1/gap-report?format=docx");
    expect(result.filename).toBe("Lumen_gap-report.docx");
    expect(await result.blob.text()).toBe("docx");
  });

  it("downloadVersion: mặc định variant=auto; tracked khi yêu cầu", async () => {
    vi.mocked(authFetch).mockImplementation(async () => new Response("docx", { status: 200 }));

    await versions.downloadVersion("p1", "0.3");
    await versions.downloadVersion("p1", "1.0", "tracked");
    await versions.downloadVersion("p1", "1.0", "auto", "pdf");
    await versions.downloadVersion("p1", "2.0", "auto", "docx", "vi");

    expect(vi.mocked(authFetch).mock.calls.map((c) => c[0])).toEqual([
      "/projects/p1/versions/0.3/download?variant=auto",
      "/projects/p1/versions/1.0/download?variant=tracked",
      "/projects/p1/versions/1.0/download?variant=auto&format=pdf",
      "/projects/p1/versions/2.0/download?variant=auto&lang=vi",
    ]);
  });

  it("fetchFile lỗi ⇒ ApiClientError mang code/meta của envelope; body không phải JSON ⇒ DOWNLOAD_FAILED", async () => {
    vi.mocked(authFetch).mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: "DOC_VERSION_NOT_FOUND", message: "Không có version 0.10" }, meta: { version: "0.10" } }), {
        status: 404,
      })
    );
    const failed = files.fetchFile("/projects/p1/versions/0.10/download?variant=auto");
    await expect(failed).rejects.toBeInstanceOf(ApiClientError);
    await expect(failed).rejects.toMatchObject({ status: 404, code: "DOC_VERSION_NOT_FOUND", meta: { version: "0.10" } });

    vi.mocked(authFetch).mockResolvedValueOnce(new Response("<html>", { status: 502 }));
    await expect(files.fetchFile("/x")).rejects.toMatchObject({
      status: 502,
      code: "DOWNLOAD_FAILED",
      message: "Không tải được file. Vui lòng thử lại.",
      rawMessage: "HTTP 502",
    });
  });

  it("parseContentDispositionFilename: ưu tiên filename* UTF-8, rồi filename thường; thiếu ⇒ null", () => {
    const parse = files.parseContentDispositionFilename;
    expect(parse(null)).toBeNull();
    expect(parse("attachment")).toBeNull();
    expect(parse('attachment; filename="SRS_v0.1_DRAFT.docx"')).toBe("SRS_v0.1_DRAFT.docx");
    expect(parse("attachment; filename=SRS.docx")).toBe("SRS.docx");
    expect(parse(`attachment; filename="fallback.docx"; filename*=UTF-8''D%E1%BB%B1%20%C3%A1n_v1.0.docx`)).toBe("Dự án_v1.0.docx");
    // mã hoá hỏng ⇒ giữ nguyên chuỗi
    expect(parse("attachment; filename*=UTF-8''bad%E0%A4%A.docx")).toBe("bad%E0%A4%A.docx");
  });

  it("saveBlob gắn link tải tạm vào DOM, click, gỡ ra và thu hồi object URL sau một nhịp", () => {
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => "blob:mock");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const seen: { connected: boolean; download: string; href: string | null }[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      seen.push({ connected: this.isConnected, download: this.download, href: this.getAttribute("href") });
    });

    files.saveBlob(new Blob(["x"]), "SRS_v1.0.docx");

    expect(seen).toEqual([{ connected: true, download: "SRS_v1.0.docx", href: "blob:mock" }]);
    expect(document.querySelector("a[download]")).toBeNull();
    // Vài bản Firefox/Safari còn đọc link sau `click()` ⇒ chưa thu hồi ngay, thu hồi ở nhịp kế
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock");
    click.mockRestore();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
});
