/**
 * msw handlers theo `docs/api/pipeline-contract.md` (T08). Bật bằng `NEXT_PUBLIC_API_MOCK=1`.
 * Kịch bản: step có câu hỏi ⇒ `answer_needed` rồi đợi `POST /answer`; Draft áp một lô op giả;
 * `gate_ready`; Gate thi hành trần Regenerate 3 lần và `accept_as_is` bắt buộc note.
 */
import { delay, http, HttpResponse } from "msw";
import { API_BASE_URL } from "@/lib/api/client";
import { isLocale } from "@/lib/i18n";
import { isExplanationStyle } from "@/types/user";
import {
  CALLS_LIMIT,
  REGENERATE_LIMIT,
  STEP_REGISTRY,
  getStepDef,
  orderedSteps,
  phaseOfStep,
} from "@/lib/constants/step-registry";
import type { ChatMessage, ChatSession, KnowledgeReply } from "@/types/chat";
import type {
  ApplyResult,
  ChangeDiff,
  ChangeRequest,
  GateAction,
  GateRequest,
  GateResponse,
  Op,
  PreviewResult,
  ProgressResponse,
  Question,
  ResumeResponse,
  RunStepRequest,
  SectionProgress,
  StepAnswerRequest,
  StepEvent,
  StepSummary,
  StepsResponse,
} from "@/types/pipeline";
import type { Change, ReviewMode, Spine } from "@/types/spine";
import type { AutoPassedItem } from "@/types/review-level";
import type { DocumentLanguage, ErdNotation, Project, ProjectMode, ProjectStatus, SequenceLevel } from "@/types/project";
import type { RenderedDocument } from "@/types/document";
import { FLAG_NOT_WAIVABLE_RULES } from "@/types/flags";
import type { TraceabilityEntity, TraceabilityResponse } from "@/types/flags";
import type { CommentResolutionInput, CreateCommentRequest, SrsComment } from "@/types/comment";
import {
  countersOf,
  MOCK_SESSION_ID,
  mockState,
  nextMockStep,
  setStepStatus,
  stepStatusOf,
  type MockState,
} from "./state";

const api = (path: string) => `${API_BASE_URL}${path}`;

/**
 * `is_pipeline` (bất biến 7, `pipeline-contract.md` §0.3). Session gốc mock (`MOCK_SESSION_ID`) là
 * pipeline; mọi session tạo thêm qua `POST /chats` là phụ.
 */
const withPipelineFlag = (session: ChatSession): ChatSession => ({
  ...session,
  is_pipeline: session._id === MOCK_SESSION_ID,
});

/** FLF-337: thay đổi AI tự qua (mock) — test đặt qua `setMockAutoPassed`. */
let autoPassedItems: AutoPassedItem[] = [];
export const setMockAutoPassed = (items: AutoPassedItem[]): void => {
  autoPassedItems = items.map((i) => ({ ...i }));
};

const ok = <T>(data: T, init?: ResponseInit) => HttpResponse.json({ data, error: null }, init);

const fail = (status: number, code: string, message: string, meta?: Record<string, unknown>) =>
  HttpResponse.json({ data: null, error: { code, message }, ...(meta ? { meta } : {}) }, { status });

const conflict = (state: MockState) =>
  fail(409, "SPINE_VERSION_CONFLICT", "Tài liệu vừa được thay đổi ở phiên khác. Vui lòng tải lại rồi thử lại.", {
    spine_version: state.spine.spine_version,
  });

// ─── spine helpers ───────────────────────────────────────────────

type Collection = "actors" | "entities" | "screens" | "glossary" | "use_cases" | "features" | "roles";

const PATH_RE = /^([a-z_]+)\[id=([^\]]+)\]\.([a-z_]+)$/;

/** Áp op đơn giản cho mock: `project.<field>`, `<collection>[id=X].<field>`, `<collection>[]`. */
const applyMockOp = (spine: Spine, op: Op): ChangeDiff => {
  const reason = op.reason ?? null;
  if (op.path.startsWith("project.") && op.op === "set") {
    const key = op.path.slice("project.".length) as keyof Spine["project"];
    const before = spine.project[key];
    (spine.project as unknown as Record<string, unknown>)[key] = op.value;
    return { op: op.op, path: op.path, before, value: op.value, reason };
  }
  const match = PATH_RE.exec(op.path);
  if (match && op.op === "set") {
    const [, collection, id, field] = match;
    const list = spine[collection as Collection] as unknown as Record<string, unknown>[] | undefined;
    const element = list?.find((el) => el.id === id);
    if (!element) throw new Error(`path_not_resolved: ${op.path}`);
    if (field === "id") throw new Error(`key_change_forbidden: ${op.path}`);
    const before = element[field];
    element[field] = op.value;
    return { op: op.op, path: op.path, before, value: op.value, reason };
  }
  if (op.op === "add" && op.path.endsWith("[]")) {
    const collection = op.path.slice(0, -2) as Collection;
    const list = spine[collection] as unknown as unknown[] | undefined;
    if (!list) throw new Error(`path_not_resolved: ${op.path}`);
    list.push(op.value);
    const id = (op.value as { id?: string }).id;
    return { op: op.op, path: id ? `${collection}[id=${id}]` : op.path, before: { _absent: true }, value: op.value, reason };
  }
  throw new Error(`op_not_allowed: ${op.op} ${op.path}`);
};

const commit = (state: MockState, diffs: ChangeDiff[], stepId: string | null): Change[] => {
  state.spine.spine_version += 1;
  const txn = `mock-${state.spine.spine_version}`;
  return diffs.map((d, i) => ({
    projectId: state.spine.projectId,
    seq: state.spine.spine_version * 100 + i,
    txn,
    op: d.op,
    path: d.path,
    before: d.before,
    value: d.value,
    reason: d.reason,
    at: new Date().toISOString(),
    by: state.user.id,
    step_id: stepId,
  }));
};

/** Lô op giả mà "model" phát cho từng step của kịch bản S-3. */
export const mockDraftOps = (spine: Spine, stepId: string, attempt: number): Op[] => {
  const suffix = attempt > 1 ? ` (v${attempt})` : "";
  switch (stepId) {
    case "S-3.1":
      return spine.actors.some((a) => a.id === "A01")
        ? [{ op: "set", path: "actors[id=A01].description", value: `Owns the project and drives every step${suffix}.`, reason: "Regenerate" }]
        : [
            { op: "add", path: "actors[]", value: { id: "A01", name: "Founder", kind: "human", description: "Owns the project and drives every step." }, reason: "Actor từ Brief" },
            { op: "add", path: "actors[]", value: { id: "A02", name: "Payment Gateway", kind: "system", description: "Processes subscription payments." }, reason: "Hệ thống ngoài" },
          ];
    case "S-3.2":
      return spine.use_cases.some((u) => u.id === "UC01")
        ? [{ op: "set", path: "use_cases[id=UC01].name", value: `Create Project${suffix}`, reason: "Regenerate" }]
        : [{ op: "add", path: "use_cases[]", value: { id: "UC01", name: "Create Project", actor_ids: ["A01"], function_ids: [], description: "", includes: [], extends: [] }, reason: "Mục tiêu của Founder" }];
    case "S-3.3":
      return spine.use_cases.some((u) => u.id === "UC02")
        ? []
        : [{ op: "add", path: "use_cases[]", value: { id: "UC02", name: "Reset Password", actor_ids: ["A01"], function_ids: [], description: "", includes: [], extends: [] }, reason: "Use case còn thiếu" }];
    case "S-3.5":
      return spine.use_cases.map((u) => ({ op: "set" as const, path: `use_cases[id=${u.id}].description`, value: `${u.name} for the founder${suffix}.`, reason: "Mô tả use case" }));
    default:
      return [];
  }
};

const QUESTIONS: Question[] = [
  { id: "q1", text: "Ai là người dùng chính của sản phẩm?", options: ["Founder", "Business Analyst", "Sinh viên"], multiple: true },
  { id: "q2", text: "Có hệ thống bên ngoài nào cần tích hợp không?", options: ["Cổng thanh toán", "Email", "Không có"] },
];

/** FLF-449: như BE, cổng step chỉ mời Chấp nhận / chat để sửa; `/gate` vẫn nhận regenerate / accept_as_is (client cũ). */
const GATE_ACTIONS: GateAction[] = ["accept", "revision"];

const summaryOf = (state: MockState, stepId: string): StepSummary => {
  const def = getStepDef(stepId);
  const counters = countersOf(state, stepId);
  return {
    id: stepId,
    phase: def?.phase ?? "",
    label_vi: def?.label_vi ?? stepId,
    label_en: def?.label_en ?? stepId,
    kind: def?.kind ?? "fixed",
    status: stepStatusOf(state, stepId),
    deterministic: def?.deterministic ?? false,
    calls_used: counters.calls_used,
    calls_limit: CALLS_LIMIT,
    regenerate_used: counters.regenerate_used,
    regenerate_limit: REGENERATE_LIMIT,
    accepted_at: state.spine.steps.find((s) => s.id === stepId)?.accepted_at ?? null,
    running: false,
  };
};

/**
 * `ProgressResponse.sections[]` — dùng bởi `view/page.tsx` (T16, UC 1.14) để ẩn nội dung section
 * bắt buộc chưa `accepted`. Mirror đúng 3 section cố định `buildMockDocument` dựng (cùng tiêu chí
 * accepted/draft theo dữ liệu Spine) để mock nhất quán giữa `GET /document` và `GET /progress`.
 */
const mockSectionsProgress = (state: MockState): SectionProgress[] => [
  { id: "fixed:1", status: "accepted", awaiting_reaccept: false, required: true, derived: false },
  {
    id: "fixed:2.1",
    status: state.spine.actors.length ? "accepted" : "draft",
    awaiting_reaccept: false,
    required: true,
    derived: false,
  },
  {
    id: "fixed:2.2.2",
    status: state.spine.use_cases.length ? "accepted" : "draft",
    awaiting_reaccept: false,
    required: true,
    derived: false,
  },
];

const progressOf = (state: MockState): ProgressResponse => {
  const steps = orderedSteps(state.spine);
  const done = steps.filter((s) => stepStatusOf(state, s.id) === "accepted").length;
  return {
    readiness: {
      accepted_pct: Math.round((done * 100) / steps.length),
      awaiting_reaccept: 0,
      red_open: state.spine.flags.filter((f) => f.level === "red" && !f.resolved_at).length,
      stale: 0,
    },
    progress: {
      done,
      total: steps.length,
      current_phase: state.spine.progress.current_phase,
      current_step: state.spine.progress.current_step,
      show_percent: stepStatusOf(state, "S-4.1") === "accepted",
    },
    sections: mockSectionsProgress(state),
  };
};

// ─── SSE ─────────────────────────────────────────────────────────

/** Kịch bản ném lỗi thì vẫn phát `error` rồi đóng luồng — không để client treo (contract §2). */
const sseStream = (stepId: string, produce: (send: (event: StepEvent) => void) => Promise<void>) => {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: StepEvent) =>
        controller.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`));
      try {
        await produce(send);
      } catch (err) {
        send({ type: "error", step_id: stepId, code: "STEP_NOT_RUNNABLE", message: `(mock) ${err instanceof Error ? err.message : String(err)}`, retryable: true });
      } finally {
        controller.close();
      }
    },
  });
  return new HttpResponse(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
};

/** Nhịp giả lập stream; 0 trong test. */
export const mockTiming = { stepDelayMs: 250 };

/**
 * Lượt hỏi tri thức (`pipeline-contract.md` §1.2). Khác luồng chat thường ở hai điểm, và cả hai đều là
 * thứ FE phải chịu được:
 *
 * - **không có `text-delta`**: phát đúng một `finish` rồi đóng, nên UI không thể dựa vào chữ chạy để
 *   biết lượt còn sống;
 * - **`content` của tin AI là chuỗi JSON của chính `data`** — đúng như BE lưu transcript. Nhờ vậy tin
 *   tải lại từ `GET /chats/:chatId` đọc được bằng cùng một đường với tin vừa về.
 *
 * Từ chối vì không đủ căn cứ thì BE không gọi model: `cost: 0`, `tokensUsed: null`.
 */
const knowledgeStream = (session: ChatSession, body: { content: string; step?: string }) => {
  const grounded = !body.content.toLowerCase().includes(mockState.knowledgeUngroundedHint.toLowerCase());
  const data: KnowledgeReply = grounded
    ? {
        reply:
          "Theo hướng dẫn nội bộ FlintFlow, mỗi bước chỉ được gọi model tối đa 8 lượt và regenerate tối đa " +
          "3 lần [K1]. Hết trần thì bước phải chốt bằng accept_as_is kèm ghi chú lý do [K2].",
        questions: [],
        grounded: true,
        citations: [
          { ref: "K1", chunk_id: "gate-check#caps", source: "gate-check", section: "Caps", source_kind: "internal_skill" },
          { ref: "K2", chunk_id: "ieee-830#4.3", source: "IEEE 830-1998", section: "4.3 Specific requirements", source_kind: "standard" },
        ],
      }
    : {
        reply:
          "Không đủ căn cứ trong kho tri thức của FlintFlow để trả lời câu này. Bạn thử hỏi lại sát hơn " +
          "vào quy trình soạn SRS, hoặc đính kèm tài liệu nguồn rồi hỏi lại.",
        questions: [],
        grounded: false,
        citations: [],
      };

  const at = new Date().toISOString();
  const user: ChatMessage = { role: "user", content: body.content, step: body.step, createdAt: at };
  const ai: ChatMessage = { role: "ai", content: JSON.stringify(data), step: body.step, createdAt: at };
  session.messages = [...session.messages, user, ai];

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      await delay(mockTiming.stepDelayMs);
      const finish = {
        type: "finish",
        session: withPipelineFlag(session),
        data,
        tokensUsed: grounded ? 320 : null,
        cost: grounded ? 2 : 0,
      };
      controller.enqueue(encoder.encode(`data: ${JSON.stringify(finish)}\n\n`));
      controller.close();
    },
  });
  return new HttpResponse(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
};

const runSteps = async (state: MockState, stepId: string, send: (event: StepEvent) => void) => {
  const def = getStepDef(stepId);
  const counters = countersOf(state, stepId);
  const pause = () => delay(mockTiming.stepDelayMs);

  setStepStatus(state, stepId, "in_progress");
  state.spine.progress.current_step = stepId;
  state.spine.progress.current_phase = phaseOfStep(stepId) ?? state.spine.progress.current_phase;
  send({ type: "intake", step_id: stepId, phase: def?.phase ?? "", empty_fields: [] });
  await pause();

  const needsQuestions = !counters.answered && def?.renders.length === 0 && !def.deterministic && counters.regenerate_used === 0;
  if (needsQuestions) {
    counters.calls_used += 1;
    send({ type: "elicit", step_id: stepId, delta: "Mình cần làm rõ vài điểm trước khi soạn." });
    const answered = new Promise<void>((resolve) => state.waiting.set(stepId, () => resolve()));
    send({ type: "answer_needed", step_id: stepId, questions: QUESTIONS });
    await answered;
    counters.answered = true;
  }

  let wroteOps = false;
  // FLF-466: registry đồng bộ cho S-3.5 thêm render `activity` nhưng step vẫn là lượt AI ghi op ⇒ không loại theo `renders`
  if (def && !def.deterministic && (def.renders.length === 0 || stepId === "S-3.5")) {
    counters.calls_used += 1;
    const attempt = counters.regenerate_used + 1;
    send({ type: "draft", step_id: stepId, attempt });
    await pause();
    const ops = mockDraftOps(state.spine, stepId, attempt);
    if (ops.length > 0) {
      const diffs = ops.map((op) => applyMockOp(state.spine, op));
      commit(state, diffs, stepId);
      wroteOps = true;
      send({ type: "ops_applied", step_id: stepId, txn: `mock-${state.spine.spine_version}`, spine_version: state.spine.spine_version, changes: diffs });
    }
  }

  for (const kind of def?.renders ?? []) {
    await pause();
    send({ type: "render", step_id: stepId, diagram_id: `D-${kind}`, render_status: "ok" });
  }

  send({ type: "flags", step_id: stepId, red_open: 0, yellow_open: 0 });
  // L11/L11b: gate_ready mang version CUỐI (BE thật còn render + recompute cờ sau `ops_applied`) và nói rõ
  // lượt chạy có ghi được op nào không — mock phải gửi đủ, nếu không FE test không đi qua đường thật.
  send({
    type: "gate_ready",
    step_id: stepId,
    actions: [...GATE_ACTIONS],
    regenerate_used: counters.regenerate_used,
    calls_used: counters.calls_used,
    spine_version: state.spine.spine_version,
    wrote_ops: wroteOps,
    empty_sections: [],
  });
};

// ─── T16: changes/preview, reconcile, undo, traceability, document, export ────────
// Trạng thái phụ, độc lập với `MockState` (T12) — chỉ phục vụ các endpoint T16 thêm mới; không
// đụng `mocks/state.ts`. `resetMockChangeFlowState` dùng trong test riêng của T16, không nối vào
// `resetMockState` (thuộc T12).

/** PNG 1×1 trong suốt. */
const MOCK_PNG_BYTES = Uint8Array.from(
  atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="),
  (c) => c.charCodeAt(0)
);
/** Mock không có lớp bản dịch riêng nên revision tài liệu bám `spine_version` (+ ngôn ngữ tài liệu). */
const mockDocumentRevision = (): string =>
  `${mockState.spine.spine_version}:${mockState.project.mode === "import" ? "" : (mockState.project.documentLanguage ?? "en")}`;

const okWithMeta = <T>(data: T, meta: Record<string, unknown>) => HttpResponse.json({ data, meta, error: null });

/** `preview_id` → lô ops đã tính diff, chờ `POST /changes` hoặc `POST /reconcile` xác nhận. */
let mockPreviews = new Map<string, { base_version: number; ops: Op[] }>();
/** Lịch sử hiển thị ở `GET /changes` — chỉ ghi nhận thao tác qua Change panel (preview→apply/reconcile/undo). */
let mockChangesLog: Change[] = [];
let mockAssembledAtVersion: number | null = null;
/** UC-49: comment ghim vào tài liệu (contract endpoint 26–29). */
let mockComments: SrsComment[] = [];

export const resetMockChangeFlowState = (): void => {
  mockPreviews = new Map();
  mockChangesLog = [];
  mockAssembledAtVersion = null;
  mockComments = [];
};

// ─── FLF-265: ngôn ngữ tài liệu + dịch theo lô (#16 `meta.translation`, #26, #27) ────────
// Ngôn ngữ tài liệu = `mockState.project.documentLanguage` (thiếu ⇒ `en`); ngôn ngữ gốc mode 2 luôn `en`, mode import
// theo file ⇒ coi như trùng. Khác nhau ⇒ `GET /document` kèm `meta.translation`, `status` đếm phần thiếu, `run` dịch dần.

const isErdNotation = (v: unknown): v is ErdNotation => v === "chen" || v === "crowsfoot" || v === "idef1x";
const isSequenceLevel = (v: unknown): v is SequenceLevel => v === "system" || v === "component";

/** Số đơn vị chữ của tài liệu mock (BE: mỗi field theo id một đơn vị). */
export const MOCK_TRANSLATION_UNITS = 100;
/** Một lô ~40 đơn vị, 2 credit — như `splitBatches` + giá `translate_document` của BE. */
const MOCK_TRANSLATION_BATCH = 40;
const MOCK_TRANSLATION_BATCH_CREDITS = 2;

/** Lỗi giả lập của `POST /translations/run`; `stalled` = lô trả credit mà không dịch được mục nào (`translated: 0`). */
export type MockTranslationFailure = "INSUFFICIENT_CREDIT" | "TRANSLATION_RUNNING" | "PARSE_FAILED" | "SCHEMA_MISMATCH" | "ORG_ROLE_FORBIDDEN" | "stalled";

/** Trạng thái bản dịch mock — test đổi trực tiếp để đi đúng nhánh; `resetMockTranslationState` trả về mặc định. */
export const mockTranslation = {
  /** Đơn vị còn in chữ gốc của ngôn ngữ tài liệu hiện tại. */
  missing: MOCK_TRANSLATION_UNITS,
  /** Lỗi trả cho mọi lượt `run` từ lượt thứ `failFromCall` (đếm từ 1); `null` ⇒ chạy bình thường. */
  failure: null as MockTranslationFailure | null,
  failFromCall: 1,
  /** Số lượt `POST /translations/run` đã nhận (kể cả lượt lỗi). */
  runCalls: 0,
};

export const resetMockTranslationState = (): void => {
  Object.assign(mockTranslation, { missing: MOCK_TRANSLATION_UNITS, failure: null, failFromCall: 1, runCalls: 0 });
};

const mockDocumentLanguages = () => {
  const source_locale: DocumentLanguage = "en";
  const locale: DocumentLanguage = mockState.project.mode === "import" ? source_locale : (mockState.project.documentLanguage ?? "en");
  return { locale, source_locale };
};

const translationRunFailure = (failure: Exclude<MockTranslationFailure, "stalled">) => {
  switch (failure) {
    case "INSUFFICIENT_CREDIT":
      return fail(402, failure, "Không đủ credit để dịch lô tiếp theo");
    case "TRANSLATION_RUNNING":
      return fail(409, failure, "Tài liệu đang được dịch ở một lượt khác — đợi lượt đó xong rồi chạy lại.");
    case "ORG_ROLE_FORBIDDEN":
      return fail(403, failure, "Viewer không được dịch tài liệu");
    default:
      return fail(422, failure, "AI response failed schema validation for action 'translate_document'");
  }
};

const mockCommentAuthor = () => ({ _id: mockState.user.id, name: mockState.user.name ?? null, email: mockState.user.email ?? null });

/** Lệnh tự nhiên (T17 chưa hiện thực) — mock đổi mô tả actor đầu tiên để có gì đó xem trước. */
const mockInstructionToOps = (spine: Spine, instruction: string): Op[] | null => {
  const first = spine.actors[0];
  if (!first) return null;
  return [
    {
      op: "set",
      path: `actors[id=${first.id}].description`,
      value: `${first.description} — ${instruction.trim()}`,
      reason: instruction.trim(),
    },
  ];
};

const previewOf = (state: MockState, baseVersion: number, ops: Op[]): PreviewResult => {
  const draft = structuredClone(state.spine);
  const changes = ops.map((op) => applyMockOp(draft, op));
  const previewId = `preview-${Date.now()}-${mockPreviews.size}`;
  mockPreviews.set(previewId, { base_version: baseVersion, ops });
  return { ok: true, txn: previewId, base_version: baseVersion, ops, changes, violations: [], referrers: [], branch: "silent", preview_id: previewId };
};

const isAbsentMarker = (value: unknown): value is { _absent: true } =>
  typeof value === "object" && value !== null && (value as Record<string, unknown>)._absent === true;

/**
 * Đảo một `Change` đã ghi: set lại `before`, hoặc — khi `before` là `{_absent:true}` (đánh dấu
 * "chưa tồn tại" do op `add` để lại) — xoá hẳn phần tử khỏi collection thay vì gán marker vào field.
 */
const revertMockChange = (spine: Spine, change: Change): ChangeDiff => {
  if (isAbsentMarker(change.before)) {
    const match = /^([a-z_]+)\[id=([^\]]+)\]$/.exec(change.path);
    if (!match) throw new Error(`path_not_resolved: ${change.path}`);
    const [, collection, id] = match;
    const list = spine[collection as Collection] as unknown as Record<string, unknown>[] | undefined;
    if (!list) throw new Error(`path_not_resolved: ${change.path}`);
    const index = list.findIndex((el) => el.id === id);
    const removed = index >= 0 ? list.splice(index, 1)[0] : undefined;
    return { op: "remove", path: change.path, before: removed ?? change.value, value: { _absent: true }, reason: `Undo #${change.seq}` };
  }
  return applyMockOp(spine, { op: "set", path: change.path, value: change.before, reason: `Undo #${change.seq}` });
};

/** Áp một `preview_id` đã tính sẵn — dùng chung cho `/changes` (instruction) và `/reconcile`. */
const applyMockPreview = (state: MockState, previewId: string, stepId: string | null = null): ApplyResult | null => {
  const stored = mockPreviews.get(previewId);
  if (!stored) return null;
  mockPreviews.delete(previewId);
  const draft = structuredClone(state.spine);
  const diffs = stored.ops.map((op) => applyMockOp(draft, op));
  state.spine = draft;
  const changes = commit(state, diffs, stepId);
  mockChangesLog = [...mockChangesLog, ...changes];
  return { txn: changes[0]?.txn ?? "mock", spine_version: state.spine.spine_version, changes, spine: state.spine };
};

/** Tài liệu ghép giả (T15 mock) — vài chương ngắn dựng từ Spine, đủ để DocumentPane/ExportPanel chạy trên mock. */
const buildMockDocument = (state: MockState): RenderedDocument => {
  const sections: RenderedDocument["sections"] = [
    {
      id: "fixed:1",
      number: "1",
      heading: "Product Overview",
      level: 1,
      status: "accepted",
      blocks: [{ type: "paragraph", runs: [{ text: state.spine.project.vision ?? "" }] }],
    },
    {
      id: "fixed:2.1",
      number: "2.1",
      heading: "Actors",
      level: 2,
      status: state.spine.actors.length ? "accepted" : "draft",
      blocks: state.spine.actors.length
        ? [
            {
              type: "table",
              header: [[{ text: "ID" }], [{ text: "Actor" }], [{ text: "Kind" }]],
              rows: state.spine.actors.map((a) => [[{ text: a.id }], [{ text: a.name, bold: true }], [{ text: a.kind }]]),
            },
          ]
        : [],
    },
    {
      id: "fixed:2.2.2",
      number: "2.2.2",
      heading: "Use Case Descriptions",
      level: 2,
      status: state.spine.use_cases.length ? "accepted" : "draft",
      blocks: state.spine.use_cases.length
        ? [{ type: "bullet_list", items: state.spine.use_cases.map((u) => [{ text: `${u.id}: ${u.name}` }]) }]
        : [],
    },
  ];

  // `FlagRow.section` là nhãn đã phân giải ("3.2.1 Create Project"), không phải `section_id` thô —
  // tra trong `sections` vừa dựng, rơi về chính `section_id` khi không khớp section nào ở trên.
  const sectionLabelOf = (sectionId: string): string => {
    const section = sections.find((s) => s.id === sectionId);
    return section ? `${section.number} ${section.heading}` : sectionId;
  };

  return {
    projectId: state.spine.projectId,
    projectName: state.project.name,
    version: `v0.${mockAssembledAtVersion ?? state.spine.spine_version}`,
    source: "draft",
    watermark: "DRAFT",
    generatedAt: new Date().toISOString(),
    sections,
    recordOfChanges: mockChangesLog.slice(-5).map((c) => ({
      date: c.at.slice(0, 10),
      version: `v${state.spine.spine_version}`,
      change_type: "M",
      in_charge: c.by,
      description: c.reason ?? c.path,
    })),
    flagsAppendix: {
      redOpen: state.spine.flags
        .filter((f) => f.level === "red" && !f.resolved_at)
        .map((f) => ({ id: f.id, rule_id: f.rule_id, section: sectionLabelOf(f.section_id), message: f.message })),
      staleCount: 0,
      waived: state.spine.flags
        .filter((f) => f.waived_by_user)
        .map((f) => ({ id: f.id, rule_id: f.rule_id, section: sectionLabelOf(f.section_id), message: f.message, waive_reason: f.waive_reason })),
    },
  };
};

const buildMockTraceability = (state: MockState, entity: TraceabilityEntity, id: string): TraceabilityResponse => {
  if (entity === "actor") {
    const actor = state.spine.actors.find((a) => a.id === id);
    if (!actor) return { nodes: [], edges: [] };
    const useCases = state.spine.use_cases.filter((u) => u.actor_ids.includes(id));
    return {
      nodes: [{ kind: "actor", id: actor.id, label: actor.name }, ...useCases.map((u) => ({ kind: "use_case" as const, id: u.id, label: u.name }))],
      edges: useCases.map((u) => ({ from: actor.id, to: u.id, field: "actor_ids" })),
    };
  }
  if (entity === "use_case") {
    const useCase = state.spine.use_cases.find((u) => u.id === id);
    if (!useCase) return { nodes: [], edges: [] };
    return {
      nodes: [
        { kind: "use_case", id: useCase.id, label: useCase.name },
        ...useCase.actor_ids
          .map((actorId) => state.spine.actors.find((a) => a.id === actorId))
          .filter((a): a is Spine["actors"][number] => Boolean(a))
          .map((a) => ({ kind: "actor" as const, id: a.id, label: a.name })),
      ],
      edges: useCase.actor_ids.map((actorId) => ({ from: useCase.id, to: actorId, field: "actor_ids" })),
    };
  }
  return { nodes: [], edges: [] };
};

// ─── PATCH /users/me ─────────────────────────────────────────────

/**
 * Khớp `updateMeSchema` của BE (strictObject): field lạ, sai kiểu hay body rỗng ⇒ 400 VALIDATION_ERROR. Mock từng
 * nhận mọi body trong khi BE từ chối `locale` — chính chỗ đó che bug FLF-259.
 */
const USER_PATCH_KEYS = new Set(["name", "onboardedAt", "locale", "approvalEmails", "explanationStyle"]);

const invalidUserPatch = (path: string, message: string, userMessage = "Dữ liệu gửi lên không hợp lệ. Vui lòng tải lại trang rồi thử lại.") =>
  fail(400, "VALIDATION_ERROR", userMessage, { issues: [{ path, message }] });

const patchMockUser = (body: unknown) => {
  if (!body || typeof body !== "object" || Array.isArray(body)) return invalidUserPatch("", "Invalid input: expected object");
  const patch = body as Record<string, unknown>;
  const unknownKeys = Object.keys(patch).filter((key) => !USER_PATCH_KEYS.has(key));
  if (unknownKeys.length) return invalidUserPatch("", `Unrecognized keys: ${unknownKeys.join(", ")}`);

  const { name, onboardedAt, locale, approvalEmails, explanationStyle } = patch;
  if (name !== undefined && (typeof name !== "string" || !name.trim() || name.trim().length > 100)) {
    return invalidUserPatch("name", "Invalid name");
  }
  if (onboardedAt !== undefined && onboardedAt !== null && (typeof onboardedAt !== "string" || Number.isNaN(Date.parse(onboardedAt)))) {
    return invalidUserPatch("onboardedAt", "Invalid ISO datetime");
  }
  if (locale !== undefined && !isLocale(locale)) return invalidUserPatch("locale", 'Invalid option: expected one of "vi"|"en"');
  if (approvalEmails !== undefined && typeof approvalEmails !== "boolean") return invalidUserPatch("approvalEmails", "Invalid input: expected boolean");
  if (explanationStyle !== undefined && !isExplanationStyle(explanationStyle)) {
    return invalidUserPatch("explanationStyle", 'Invalid option: expected one of "concise"|"explained"');
  }
  if (name === undefined && onboardedAt === undefined && locale === undefined && approvalEmails === undefined && explanationStyle === undefined) {
    return invalidUserPatch("", "Chưa có thông tin nào để cập nhật.", "Chưa có thông tin nào để cập nhật.");
  }

  if (typeof name === "string") mockState.user.name = name.trim();
  if (onboardedAt !== undefined) mockState.user.onboardedAt = onboardedAt as string | null;
  if (typeof approvalEmails === "boolean") mockState.user.approvalEmails = approvalEmails;
  if (isExplanationStyle(explanationStyle)) mockState.user.explanationStyle = explanationStyle;
  if (isLocale(locale)) mockState.user.locale = locale;
  return ok(mockState.user);
};

// ─── handlers ────────────────────────────────────────────────────

/** FLF-489: step đã được duyệt trong phiên mock này — duyệt lần nữa (chạy lại) thì gate trả `rerun`. */
const acceptedStepsInMock = new Set<string>();

export const handlers = [
  http.get(api("/users/me"), () => ok(mockState.user)),
  http.post(api("/ai-actions/estimate-cost"), async ({ request }) => {
    const body = (await request.json()) as { actionType?: string };
    return ok({ actionType: body.actionType ?? "chat", cost: 1 });
  }),

  // Dashboard: một dự án mock; tạo mới trả lại đúng mode đã gửi (không gửi ⇒ fpt như BE)
  http.get(api("/projects"), ({ request }) => {
    const status = new URL(request.url).searchParams.get("status") as ProjectStatus | null;
    return ok([mockState.project].filter((p) => !status || p.status === status));
  }),
  http.post(api("/projects"), async ({ request }) => {
    const body = (await request.json()) as { name: string; mode?: ProjectMode; source?: "new" | "existing"; has_required_template?: boolean; documentLanguage?: DocumentLanguage };
    if (body.documentLanguage !== undefined && !isLocale(body.documentLanguage)) {
      return fail(400, "VALIDATION_ERROR", 'documentLanguage: Invalid option: expected one of "vi"|"en"');
    }
    const now = new Date().toISOString();
    // FLF-335: BE suy ra mode từ `source` — mới không mẫu ⇒ fpt; mới có mẫu bắt buộc / có sẵn ⇒ import
    const mode: ProjectMode = body.source ? (body.source === "new" && !body.has_required_template ? "fpt" : "import") : (body.mode ?? "fpt");
    const project: Project = {
      _id: "650000000000000000000099",
      name: body.name,
      domain: null,
      status: "active",
      mode,
      import_state: null,
      start_kind: body.source ?? null,
      has_required_template: body.source === "new" ? Boolean(body.has_required_template) : null,
      template_intent: body.source === "new" && body.has_required_template ? "fixed" : null,
      createdAt: now,
      updatedAt: now,
    };
    // FLF-265: mode import theo file ⇒ không có field; còn lại trả field đã gửi, thiếu ⇒ `en` (tài khoản mock không có ngôn ngữ riêng)
    if (mode !== "import") project.documentLanguage = body.documentLanguage ?? "en";
    return ok(project, { status: 201 });
  }),
  // FLF-337: mức duyệt / phần không hỏi lại / thay đổi tự qua chưa xem
  http.patch(api("/projects/:projectId/review-mode"), async ({ request }) => {
    const body = ((await request.json()) ?? {}) as { review_mode?: string };
    if (!["strict", "balanced", "fast", "milestones"].includes(body.review_mode ?? "")) return fail(400, "VALIDATION_ERROR", "review_mode không hợp lệ");
    mockState.spine.project.review_mode = body.review_mode as ReviewMode;
    mockState.spine.spine_version += 1;
    return ok({ review_mode: body.review_mode, spine_version: mockState.spine.spine_version });
  }),
  http.patch(api("/projects/:projectId/skip-confirm-sections"), async ({ request }) => {
    const body = ((await request.json()) ?? {}) as { add?: string[]; remove?: string[] };
    const current = new Set(mockState.spine.project.skip_confirm_sections ?? []);
    for (const id of body.add ?? []) current.add(id);
    for (const id of body.remove ?? []) current.delete(id);
    mockState.spine.project.skip_confirm_sections = [...current];
    mockState.spine.spine_version += 1;
    return ok({ skip_confirm_sections: [...current], spine_version: mockState.spine.spine_version });
  }),
  http.get(api("/projects/:projectId/auto-passed"), () => {
    const items = autoPassedItems;
    return ok({ total: items.length, unseen: items.filter((i) => !i.seen).length, items });
  }),
  http.post(api("/projects/:projectId/auto-passed/seen"), async ({ request }) => {
    const body = ((await request.json()) ?? {}) as { ids?: string[] };
    for (const item of autoPassedItems) if (!body.ids?.length || body.ids.includes(item.id)) item.seen = true;
    return ok({ unseen: autoPassedItems.filter((i) => !i.seen).length });
  }),
  // FLF-265 #1a: body strict `{ documentLanguage }`; dự án mode import ⇒ 409 DOCUMENT_LANGUAGE_LOCKED
  http.patch(api("/projects/:projectId/document-language"), async ({ params, request }) => {
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const { documentLanguage } = body;
    if (!isLocale(documentLanguage) || Object.keys(body).length !== 1) {
      return fail(400, "VALIDATION_ERROR", 'documentLanguage: Invalid option: expected one of "vi"|"en"');
    }
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    if (mockState.project.mode === "import") {
      return fail(409, "DOCUMENT_LANGUAGE_LOCKED", "Dự án import dùng ngôn ngữ của file — không đổi được ngôn ngữ tài liệu");
    }
    // Bản dịch theo ngôn ngữ: đổi sang ngôn ngữ khác ⇒ nội dung đã có thành "thiếu" với ngôn ngữ mới
    if (documentLanguage !== mockState.project.documentLanguage) mockTranslation.missing = MOCK_TRANSLATION_UNITS;
    mockState.project = { ...mockState.project, documentLanguage, updatedAt: new Date().toISOString() };
    return ok(mockState.project);
  }),
  // FLF-324: body strict { erdNotation }; mọi mode đổi được (không có 409)
  http.patch(api("/projects/:projectId/erd-notation"), async ({ params, request }) => {
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const { erdNotation } = body;
    if (!isErdNotation(erdNotation) || Object.keys(body).length !== 1) {
      return fail(400, "VALIDATION_ERROR", "erdNotation: Invalid option: expected one of \"chen\"|\"crowsfoot\"|\"idef1x\"");
    }
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    mockState.project = { ...mockState.project, erdNotation, updatedAt: new Date().toISOString() };
    return ok(mockState.project);
  }),
  // FLF-418: body strict { sequenceLevel }; mọi mode đổi được
  http.patch(api("/projects/:projectId/sequence-level"), async ({ params, request }) => {
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const { sequenceLevel } = body;
    if (!isSequenceLevel(sequenceLevel) || Object.keys(body).length !== 1) {
      return fail(400, "VALIDATION_ERROR", "sequenceLevel: Invalid option: expected one of \"system\"|\"component\"");
    }
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    mockState.project = { ...mockState.project, sequenceLevel, updatedAt: new Date().toISOString() };
    return ok(mockState.project);
  }),
  // FLF-410: theme mockup màn — body strict, ít nhất một field; domain nhận URL ⇒ hostname; null = về mặc định
  http.patch(api("/projects/:projectId/screen-theme"), async ({ params, request }) => {
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const keys = Object.keys(body);
    const allowed = ["primaryColor", "domain", "platforms"];
    const color = body.primaryColor;
    const platforms = body.platforms;
    const domain = typeof body.domain === "string" ? body.domain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "") : body.domain;
    const valid =
      keys.length > 0 &&
      keys.every((k) => allowed.includes(k)) &&
      (color === undefined || color === null || (typeof color === "string" && /^#[0-9A-Fa-f]{6}$/.test(color))) &&
      (domain === undefined || domain === null || domain === "" || (typeof domain === "string" && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain))) &&
      (platforms === undefined || platforms === null || (Array.isArray(platforms) && platforms.length > 0 && platforms.every((p) => p === "web" || p === "mobile") && new Set(platforms).size === platforms.length));
    if (!valid) return fail(400, "VALIDATION_ERROR", "screenTheme: invalid");
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    const before = mockState.project.screenTheme ?? { primaryColor: null, domain: null, platforms: null };
    const screenTheme = {
      primaryColor: color === undefined ? before.primaryColor : typeof color === "string" ? color.toUpperCase() : null,
      domain: domain === undefined ? before.domain : domain ? (domain as string) : null,
      platforms: platforms === undefined ? before.platforms : (platforms as ("web" | "mobile")[] | null),
    };
    mockState.project = { ...mockState.project, screenTheme, updatedAt: new Date().toISOString() };
    return ok(mockState.project);
  }),
  // FLF-410: dự án mock không có ảnh gốc ⇒ tóm tắt rỗng; ước tính 0; POST màn không có ảnh gốc ⇒ 400
  http.get(api("/projects/:projectId/screen-mockups"), ({ params, request }) => {
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    if (new URL(request.url).searchParams.get("mode")) return ok({ screens: 0, ai_calls: 0, credits: 0, reenable: 0, groups: { draw: [], reenable: [], skip: [] } });
    return ok({ with_original: 0, using_mockup: 0, screens: [], originals: [] });
  }),
  http.post(api("/projects/:projectId/screen-mockups"), async ({ params, request }) => {
    const body = ((await request.json()) ?? {}) as Record<string, unknown>;
    const ids = typeof body.screen_id === "string" ? [body.screen_id] : Array.isArray(body.screen_ids) ? (body.screen_ids as unknown[]) : [];
    const strict = Object.keys(body).every((k) => ["mode", "scope", "screen_id", "screen_ids"].includes(k));
    if (!strict || !(body.mode === "system" || body.mode === "original") || !(body.scope === "screen" || body.scope === "all") || (body.scope === "screen" && ids.length === 0))
      return fail(400, "VALIDATION_ERROR", "screen-mockups: invalid");
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    // Như BE: màn không có trong Spine ⇒ 404; có màn nhưng dự án mock không có ảnh gốc ⇒ 400
    if (body.scope === "screen") {
      const known = new Set(mockState.spine.screens.map((s) => s.id));
      if (ids.some((id) => !known.has(id as string))) return fail(404, "SCREEN_NOT_FOUND", "Không tìm thấy màn hình.");
      return fail(400, "SCREEN_HAS_NO_ORIGINAL", "Màn này không có ảnh gốc trong tài liệu.");
    }
    // Như BE: 202 + tiến độ ban đầu; dự án mock không có ảnh gốc ⇒ lượt xong ngay, 0 màn
    return ok(
      { run_id: "mock-run", status: "done", stopping: false, total: 0, completed: 0, done: [], failed: [], fell_back_to_system: [], pending: [], suggested_color: null },
      { status: 202 }
    );
  }),
  // Chưa từng chạy lượt nào ⇒ null; dừng khi không có lượt ⇒ null; ảnh gốc ⇒ 404
  http.get(api("/projects/:projectId/screen-mockups/run"), ({ params }) => {
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    return ok(null);
  }),
  http.post(api("/projects/:projectId/screen-mockups/run/cancel"), ({ params }) => {
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    return ok(null);
  }),
  http.get(api("/projects/:projectId/screen-mockups/:screenId/original"), () => fail(404, "SCREEN_HAS_NO_ORIGINAL", "No original picture")),
  http.delete(api("/projects/:projectId/screen-mockups"), async ({ params, request }) => {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const strict = Object.keys(body).every((k) => k === "scope" || k === "screen_id");
    if (!strict || !(body.scope === "screen" || body.scope === "all") || (body.scope === "screen" && typeof body.screen_id !== "string"))
      return fail(400, "VALIDATION_ERROR", "screen-mockups: invalid");
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    return ok({ disabled: [] });
  }),
  // FLF-265 #26: đếm + ước tính, không gọi model; ngôn ngữ = gốc ⇒ total 0
  http.get(api("/projects/:projectId/translations/status"), ({ params }) => {
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    const { locale, source_locale } = mockDocumentLanguages();
    if (locale === source_locale) return ok({ locale, source_locale, total: 0, missing: 0, batches: 0, estimated_credits: 0 });
    const batches = Math.ceil(mockTranslation.missing / MOCK_TRANSLATION_BATCH);
    return ok({
      locale,
      source_locale,
      total: MOCK_TRANSLATION_UNITS,
      missing: mockTranslation.missing,
      batches,
      estimated_credits: batches * MOCK_TRANSLATION_BATCH_CREDITS,
    });
  }),
  // FLF-265 #27: body strict `{ max_batches? }` (1–10, mặc định 5); mỗi lượt dịch tối đa `max_batches` lô ⇒ `remaining` giảm dần
  http.post(api("/projects/:projectId/translations/run"), async ({ params, request }) => {
    if (params.projectId !== mockState.project._id) return fail(404, "PROJECT_NOT_FOUND", "Project not found");
    const body = ((await request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
    const maxBatches = body.max_batches === undefined ? 5 : body.max_batches;
    if (Object.keys(body).some((key) => key !== "max_batches") || !Number.isInteger(maxBatches) || (maxBatches as number) < 1 || (maxBatches as number) > 10) {
      return fail(400, "VALIDATION_ERROR", "max_batches: expected an integer from 1 to 10; no other keys");
    }
    mockTranslation.runCalls += 1;
    const { locale, source_locale } = mockDocumentLanguages();
    if (locale === source_locale || mockTranslation.missing === 0) return ok({ translated: 0, remaining: 0, credits_used: 0 });
    const failure = mockTranslation.runCalls >= mockTranslation.failFromCall ? mockTranslation.failure : null;
    if (failure === "stalled") return ok({ translated: 0, remaining: mockTranslation.missing, credits_used: MOCK_TRANSLATION_BATCH_CREDITS });
    if (failure) return translationRunFailure(failure);
    const batches = Math.min(maxBatches as number, Math.ceil(mockTranslation.missing / MOCK_TRANSLATION_BATCH));
    const translated = Math.min(mockTranslation.missing, batches * MOCK_TRANSLATION_BATCH);
    mockTranslation.missing -= translated;
    return ok({ translated, remaining: mockTranslation.missing, credits_used: batches * MOCK_TRANSLATION_BATCH_CREDITS });
  }),
  http.get(api("/folders"), () => ok([])),
  http.post(api("/feedback"), async ({ request }) => {
    const body = (await request.json()) as { category: string; message: string };
    return ok({ _id: "650000000000000000000098", ...body, createdAt: new Date().toISOString() }, { status: 201 });
  }),
  http.get(api("/projects/:projectId"), () => ok(mockState.project)),
  http.get(api("/projects/:projectId/documents"), () => ok([])),
  // FLF-443: chữ + file gốc của tài liệu tham khảo - mock mặc định "không có tài liệu", test cần thì ghi đè bằng `mockServer.use`
  http.get(api("/projects/:projectId/documents/:docId/text"), () =>
    HttpResponse.json({ data: null, error: { code: "DOCUMENT_NOT_FOUND", message: "Document not found" } }, { status: 404 })
  ),
  http.get(api("/projects/:projectId/documents/:docId/download"), () =>
    HttpResponse.json({ data: null, error: { code: "DOCUMENT_NOT_FOUND", message: "Document not found" } }, { status: 404 })
  ),
  http.get(api("/verification/projects/:projectId"), () => ok({})),

  // FLF-244: danh sách chỉ kèm tin cuối mỗi phiên — lịch sử đủ ở GET /chats/:chatId
  http.get(api("/projects/:projectId/chats"), () =>
    ok(mockState.sessions.map((s) => withPipelineFlag({ ...s, messages: s.messages.slice(-1) })))
  ),
  http.post(api("/projects/:projectId/chats"), () => {
    const session = { _id: `${Date.now()}`, projectId: mockState.project._id, messages: [], createdAt: new Date().toISOString() };
    mockState.sessions = [session, ...mockState.sessions];
    return ok(withPipelineFlag(session));
  }),
  http.get(api("/projects/:projectId/chats/:chatId"), ({ params }) => {
    const session = mockState.sessions.find((s) => s._id === params.chatId);
    return session ? ok(withPipelineFlag(session)) : fail(404, "NOT_FOUND", "Không tìm thấy cuộc trò chuyện");
  }),
  http.delete(api("/projects/:projectId/chats/:chatId"), ({ params }) => {
    if (params.chatId === MOCK_SESSION_ID) return fail(409, "PIPELINE_SESSION_LOCKED", "Không xoá được phiên chính của dự án");
    mockState.sessions = mockState.sessions.filter((s) => s._id !== params.chatId);
    return ok(null);
  }),
  http.post(api("/projects/:projectId/chats/:chatId/messages/stream"), async ({ params, request }) => {
    const body = (await request.json()) as { content: string; step?: string; knowledge?: boolean };
    const session = mockState.sessions.find((s) => s._id === params.chatId);
    if (!session) return fail(404, "NOT_FOUND", "Không tìm thấy cuộc trò chuyện");

    // Lượt hỏi tri thức (contract §1.2): không stream chữ, phát đúng một `finish`. Tắt tính năng thì
    // 409 và KHÔNG ghi gì vào phiên — FE phải tự gỡ tin hiện tạm.
    if (body.knowledge) {
      if (mockState.knowledgeDisabled) {
        return fail(409, "KNOWLEDGE_DISABLED", "Tính năng hỏi kiến thức đang tắt trên máy chủ");
      }
      return knowledgeStream(session, body);
    }

    const reply = `(mock) Đã ghi nhận: "${body.content}". Bạn có thể chạy step ${mockState.spine.progress.current_step} ở thanh tiến độ.`;
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const user: ChatMessage = { role: "user", content: body.content, step: body.step, createdAt: new Date().toISOString() };
        const ai: ChatMessage = { role: "ai", content: reply, step: body.step, createdAt: new Date().toISOString() };
        for (const word of reply.split(" ")) {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "text-delta", delta: `${word} ` })}\n\n`));
          await delay(mockTiming.stepDelayMs / 10);
        }
        session.messages = [...session.messages, user, ai];
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({ type: "finish", session: withPipelineFlag(session), cost: 1 })}\n\n`));
        controller.close();
      },
    });
    return new HttpResponse(stream, { headers: { "Content-Type": "text/event-stream" } });
  }),

  http.get(api("/projects/:projectId/spine"), () => ok(mockState.spine)),
  http.get(api("/projects/:projectId/progress"), () => ok(progressOf(mockState))),
  // Nhịp theo dõi bản mới của tài liệu: revision mock = `spine_version` (mock không có lớp bản dịch riêng)
  http.get(api("/projects/:projectId/version"), () =>
    ok({ spine_version: mockState.spine.spine_version, document_revision: mockDocumentRevision() })
  ),
  // FLF-332: ước tính credit lượt chạy liền — số tròn cho thẻ xác nhận
  http.get(api("/projects/:projectId/run-estimate"), ({ request }) => {
    const url = new URL(request.url);
    const scope = (url.searchParams.get("scope") ?? "all") as "unit" | "all";
    const from = url.searchParams.get("from") ?? "S-1.1";
    type MockUnit = { unit: string; label: string; steps: number; ai_steps: number; interview_credits: number; credits: number; credits_min: number; credits_max: number; screens?: { min: number; max: number } };
    const exact = (unit: string, steps: number, credits: number): MockUnit => ({ unit, label: `Giai đoạn ${unit}`, steps, ai_steps: steps, interview_credits: 1, credits, credits_min: credits, credits_max: credits });
    // FLF-485: lượt "all" có đơn vị S-5 ước tính (6–14 màn, 13 credit/màn, cận trên cộng một vòng không màn)
    const units: MockUnit[] = scope === "unit" ? [exact(from.replace(/\.\d+$/, ""), 4, 17)] : [
      exact("S-1", 4, 17),
      exact("S-2", 5, 21),
      { unit: "S-5", label: "Vòng màn hình (ước tính)", steps: 75, ai_steps: 45, interview_credits: 15, credits: 195, credits_min: 78, credits_max: 195, screens: { min: 6, max: 14 } },
    ];
    const credits_max = units.reduce((n, u) => n + u.credits_max, 0);
    const credits_min = units.reduce((n, u) => n + u.credits_min, 0);
    const screen_estimate = units.some((u) => u.screens) ? { min: 6, max: 14, basis: "default" } : null;
    return ok({ scope, from_step: from, units, steps_total: units.reduce((n, u) => n + u.steps, 0), ai_steps_total: units.reduce((n, u) => n + u.ai_steps, 0), credits_total: credits_max, credits_min, credits_max, screen_estimate, available_credits: (mockState.user as { balance?: number }).balance ?? 120, scope_kind: null, screen_range: null, ack_required: null });
  }),
  // FLF-466: xác nhận lần báo credit — mock không có lần nào chờ
  http.post(api("/projects/:projectId/run-estimate/ack"), () => ok({ scope: "after_brief", credits: 0, spine_version: mockState.spine.spine_version })),
  http.get(api("/projects/:projectId/flags"), () => ok(mockState.spine.flags)),
  // FLF-292: nguồn tài liệu của yêu cầu — mock chưa sinh nguồn
  http.get(api("/projects/:projectId/sources"), () => ok({ sources: [] })),
  // FLF-443: hàng việc chờ quyết - mock mặc định rỗng, test cần hàng riêng thì `mockServer.use` ghi đè
  http.get(api("/projects/:projectId/pending-queue"), () => ok({ total: 0, items: [] })),

  http.get(api("/projects/:projectId/steps"), () => {
    const response: StepsResponse = {
      current_phase: mockState.spine.progress.current_phase,
      current_step: mockState.spine.progress.current_step,
      steps: orderedSteps(mockState.spine).map((s) => summaryOf(mockState, s.id)),
    };
    return ok(response);
  }),

  http.post(api("/projects/:projectId/steps/:stepId/run"), async ({ params, request }) => {
    const stepId = String(params.stepId);
    const body = (await request.json()) as RunStepRequest;
    if (body.session_id && body.session_id !== MOCK_SESSION_ID) {
      return fail(403, "NOT_PIPELINE_SESSION", "Session này không phải session pipeline của dự án");
    }
    if (!getStepDef(stepId)) return fail(404, "STEP_NOT_FOUND", `Không có step ${stepId}`);
    if (body.base_version !== mockState.spine.spine_version) return conflict(mockState);
    if (stepStatusOf(mockState, stepId) === "accepted") return fail(409, "STEP_NOT_RUNNABLE", `Step ${stepId} đã accepted`);
    const counters = countersOf(mockState, stepId);
    if (counters.calls_used >= CALLS_LIMIT) return fail(409, "CALL_LIMIT", "Đã hết 8 lượt gọi model của step", { calls_used: counters.calls_used });
    return sseStream(stepId, (send) => runSteps(mockState, stepId, send));
  }),

  http.post(api("/projects/:projectId/steps/:stepId/answer"), async ({ params, request }) => {
    const stepId = String(params.stepId);
    const body = (await request.json()) as StepAnswerRequest;
    const resume = mockState.waiting.get(stepId);
    if (!resume) return fail(409, "STEP_NOT_RUNNABLE", `Step ${stepId} không chờ câu trả lời`);
    if (!Array.isArray(body.answers) || body.answers.length === 0) return fail(400, "VALIDATION_ERROR", "Cần ít nhất một câu trả lời");
    mockState.waiting.delete(stepId);
    resume(body.answers);
    return ok({ accepted: true });
  }),

  // Endpoint 24 (contract-change 2026-09-15): mock không có step chạy dở giữa hai lần mở trang.
  http.post(api("/projects/:projectId/resume"), () =>
    ok<ResumeResponse>({
      reverted_step: null,
      spine_version: mockState.spine.spine_version,
      progress: progressOf(mockState),
    })
  ),

  http.post(api("/projects/:projectId/steps/:stepId/gate"), async ({ params, request }) => {
    const stepId = String(params.stepId);
    const body = (await request.json()) as GateRequest;
    if (!body.session_id) return fail(400, "VALIDATION_ERROR", "Thiếu session_id");
    if (body.session_id !== MOCK_SESSION_ID) {
      return fail(403, "NOT_PIPELINE_SESSION", "Session này không phải session pipeline của dự án");
    }
    if (!getStepDef(stepId)) return fail(404, "STEP_NOT_FOUND", `Không có step ${stepId}`);
    if (body.base_version !== mockState.spine.spine_version) return conflict(mockState);
    if ((body.action === "revision" || body.action === "accept_as_is") && !body.note?.trim()) {
      return fail(400, "VALIDATION_ERROR", "revision và accept_as_is bắt buộc ghi chú");
    }
    const counters = countersOf(mockState, stepId);
    // FLF-489: bước đã từng accepted (mở lại để chạy lại) ⇒ duyệt xong BE báo `rerun`
    const acceptedBefore = acceptedStepsInMock.has(stepId);

    switch (body.action) {
      case "accept":
        setStepStatus(mockState, stepId, "accepted");
        break;
      case "accept_as_is":
        if (counters.regenerate_used < REGENERATE_LIMIT) {
          return fail(409, "STEP_NOT_RUNNABLE", "Accept as-is chỉ mở khi đã hết lượt Regenerate");
        }
        setStepStatus(mockState, stepId, "accepted");
        mockState.spine.flags.push({
          id: `FL${String(mockState.spine.flags.length + 1).padStart(3, "0")}`,
          level: "yellow",
          rule_id: "accepted_as_is",
          section_id: "fixed:I",
          target_id: stepId,
          message: body.note ?? "",
          remediation_step: stepId,
          opened_at_version: mockState.spine.spine_version,
          resolved_at: null,
          waived_by_user: false,
          waive_reason: null,
          waived_at_version: null,
        });
        break;
      case "regenerate":
        if (counters.regenerate_used >= REGENERATE_LIMIT) {
          return fail(409, "REGENERATE_LIMIT", "Đã dùng hết 3 lần Regenerate", { regenerate_used: counters.regenerate_used });
        }
        counters.regenerate_used += 1;
        setStepStatus(mockState, stepId, "revision_requested");
        break;
      case "revision":
        setStepStatus(mockState, stepId, "revision_requested");
        break;
    }

    const next = nextMockStep(mockState);
    if (body.action === "accept" || body.action === "accept_as_is") {
      mockState.spine.progress.current_step = next;
      mockState.spine.progress.current_phase = next ? (phaseOfStep(next) ?? null) : null;
    }
    const accepting = body.action === "accept" || body.action === "accept_as_is";
    if (accepting) acceptedStepsInMock.add(stepId);
    const response: GateResponse = {
      step: summaryOf(mockState, stepId),
      next_step: next,
      spine_version: mockState.spine.spine_version,
      ...(accepting && acceptedBefore ? { rerun: true } : {}),
    };
    return ok(response);
  }),

  http.post(api("/projects/:projectId/changes"), async ({ request }) => {
    const body = (await request.json()) as ChangeRequest;
    if (body.base_version !== mockState.spine.spine_version) return conflict(mockState);
    // T16: instruction đã xem trước (`preview_id` từ /changes/preview) — áp lô đã tính sẵn.
    // Bổ sung tối thiểu vào nhánh else (không sửa nhánh ops thuần bên dưới): msw khớp handler
    // theo thứ tự khai báo nên endpoint mới không thể "chen" trước handler này.
    if (!body.ops?.length && body.instruction && body.preview_id) {
      const result = applyMockPreview(mockState, body.preview_id, null);
      if (!result) return fail(422, "CHANGE_RANGE_INVALID", "preview_id không còn hiệu lực — xem trước lại");
      return ok(result);
    }
    if (!body.ops?.length) return fail(501, "NOT_IMPLEMENTED", "Mock chỉ hỗ trợ ops thuần");
    try {
      const draft = structuredClone(mockState.spine);
      const diffs = body.ops.map((op) => applyMockOp(draft, op));
      mockState.spine = draft;
      const changes = commit(mockState, diffs, null);
      const result: ApplyResult = { txn: changes[0]?.txn ?? "mock", spine_version: mockState.spine.spine_version, changes, spine: mockState.spine };
      return ok(result);
    } catch (err) {
      const [rule, path] = String(err instanceof Error ? err.message : err).split(": ");
      return fail(422, "OP_INVALID", `Op không hợp lệ: ${path ?? rule}`, { violations: [{ rule, message: String(err), path }], referrers: [] });
    }
  }),

  // ─── T16: preview / reconcile / undo / traceability / flags waive+recompute / document / export ───

  // BF §3.2 (trước baseline): mục có bản xem trước chưa áp của người khác — contract #8c; mock một người dùng ⇒ rỗng
  http.get(api("/projects/:projectId/changes/pending-sections"), () => ok([])),
  // Bỏ bản xem trước của chính mình — contract #8d
  http.delete(api("/projects/:projectId/changes/preview/:previewId"), () => ok({ discarded: true })),
  http.post(api("/projects/:projectId/changes/preview"), async ({ request }) => {
    const body = (await request.json()) as ChangeRequest;
    if (body.base_version !== mockState.spine.spine_version) return conflict(mockState);
    if (body.ops?.length) return ok(previewOf(mockState, body.base_version, body.ops));
    if (body.instruction) {
      const ops = mockInstructionToOps(mockState.spine, body.instruction);
      if (!ops) {
        const result: PreviewResult = {
          ok: false,
          txn: `preview-${Date.now()}`,
          base_version: body.base_version,
          ops: [],
          changes: [],
          violations: [],
          referrers: [],
          clarification: "Chưa rõ đối tượng cần sửa — hãy nêu tên actor/use case cụ thể (mock T16, T17 sẽ hiểu ngôn ngữ tự nhiên thật).",
        };
        return ok(result);
      }
      return ok(previewOf(mockState, body.base_version, ops));
    }
    return fail(400, "VALIDATION_ERROR", "Cần ops hoặc instruction");
  }),

  http.post(api("/projects/:projectId/reconcile"), async ({ request }) => {
    const body = (await request.json()) as { base_version: number; preview_id?: string };
    if (body.base_version !== mockState.spine.spine_version) return conflict(mockState);
    if (body.preview_id) {
      const result = applyMockPreview(mockState, body.preview_id, null);
      if (!result) return fail(422, "CHANGE_RANGE_INVALID", "preview_id không còn hiệu lực — hoà giải lại");
      return ok(result);
    }
    // Mock không có thay đổi treo thật sự để gộp — trả preview rỗng để ChangePanel có preview_id xác nhận.
    return ok(previewOf(mockState, body.base_version, []));
  }),

  http.post(api("/projects/:projectId/undo"), async ({ request }) => {
    const body = (await request.json()) as { base_version: number };
    if (body.base_version !== mockState.spine.spine_version) return conflict(mockState);
    const last = mockChangesLog[mockChangesLog.length - 1];
    if (!last) return fail(422, "NOTHING_TO_UNDO", "Không còn thao tác nào để undo");
    // Đảo cả dải change của lô (txn) cuối, theo seq giảm dần — không chỉ dòng cuối cùng.
    const txnChanges = mockChangesLog.filter((c) => c.txn === last.txn).sort((a, b) => b.seq - a.seq);
    const draft = structuredClone(mockState.spine);
    let revertDiffs: ChangeDiff[];
    try {
      revertDiffs = txnChanges.map((change) => ({ ...revertMockChange(draft, change), op: "revert" }));
    } catch (err) {
      const [rule, path] = String(err instanceof Error ? err.message : err).split(": ");
      return fail(422, "OP_INVALID", `Undo thất bại: ${path ?? rule}`, { violations: [{ rule, message: String(err), path }] });
    }
    mockState.spine = draft;
    const changes = commit(mockState, revertDiffs, null);
    // Undo cũng là một thao tác qua Change panel — thay lô vừa xoá bằng chính change đảo của nó
    // trong lịch sử, không để `GET /changes` trống sau undo.
    mockChangesLog = [...mockChangesLog.filter((c) => c.txn !== last.txn), ...changes];
    const result: ApplyResult = { txn: changes[0]?.txn ?? "mock", spine_version: mockState.spine.spine_version, changes, spine: mockState.spine };
    return ok(result);
  }),

  http.get(api("/projects/:projectId/changes"), ({ request }) => {
    const txn = new URL(request.url).searchParams.get("txn");
    return ok(txn ? mockChangesLog.filter((c) => c.txn === txn) : mockChangesLog.slice(-20));
  }),

  // UC-93: mỗi lô trong log mock là một lượt "Sửa trực tiếp" (hoặc lượt của bước khi có `step_id`); `turn_id` = `t<seq đầu>`
  http.get(api("/projects/:projectId/change-turns"), () => {
    const txns = [...new Set(mockChangesLog.map((c) => c.txn))];
    const turns = txns.map((txn) => {
      const rows = mockChangesLog.filter((c) => c.txn === txn);
      return {
        turn_id: `t${rows[0].seq}`,
        kind: rows[0].step_id ? "step" : rows.some((c) => c.op === "revert") ? "undo" : "edit",
        import_review: false,
        step_id: rows[0].step_id,
        phase: rows[0].step_id ? rows[0].step_id.split(".")[0] : null,
        loop_key: rows[0].step_id?.split("@")[1] ?? null,
        started_at: rows[0].at,
        at: rows[rows.length - 1].at,
        by: rows[0].by,
        by_name: null,
        cr_id: null,
        txns: [txn],
        sections: [],
        counts: { added: 0, changed: rows.length, removed: 0 },
        summary: [],
        undone: false,
      };
    });
    return ok({ turns, import_seed_at: null, sections_since_import: [] });
  }),

  http.get(api("/projects/:projectId/change-turns/:turnId/changes"), ({ params }) => {
    const first = mockChangesLog.find((c) => `t${c.seq}` === params.turnId);
    if (!first) return fail(404, "CHANGE_TURN_NOT_FOUND", "Không tìm thấy lượt thay đổi này.");
    return ok(mockChangesLog.filter((c) => c.txn === first.txn).map(({ seq, op, path, before, value, at }) => ({ seq, op, path, before, value, at })));
  }),

  http.get(api("/projects/:projectId/traceability"), ({ request }) => {
    const url = new URL(request.url);
    const entity = url.searchParams.get("entity") as TraceabilityEntity | null;
    const id = url.searchParams.get("id");
    if (!entity || !id) return fail(400, "VALIDATION_ERROR", "Cần entity và id");
    return ok(buildMockTraceability(mockState, entity, id));
  }),

  http.post(api("/projects/:projectId/flags/recompute"), () =>
    okWithMeta(mockState.spine.flags, {
      checked_at_version: mockState.spine.spine_version,
      opened: [],
      resolved: [],
      reopened: [],
    })
  ),

  http.post(api("/projects/:projectId/flags/:flagId/waive"), async ({ params, request }) => {
    const body = (await request.json()) as { reason: string };
    const flag = mockState.spine.flags.find((f) => f.id === params.flagId);
    if (!flag) return fail(404, "FLAG_NOT_FOUND", "Không tìm thấy cờ");
    if (!body.reason || body.reason.trim().length < 20) return fail(400, "VALIDATION_ERROR", "Lý do cần tối thiểu 20 ký tự");
    // FLF-329 (BR-04): mọi cờ đỏ không waive được
    if (flag.level === "red" || FLAG_NOT_WAIVABLE_RULES.includes(flag.rule_id as (typeof FLAG_NOT_WAIVABLE_RULES)[number])) {
      return fail(400, "FLAG_NOT_WAIVABLE", "Cờ đỏ không bỏ qua được — chọn Giữ nguyên kèm lý do hoặc sửa dữ liệu.");
    }
    flag.waived_by_user = true;
    flag.waive_reason = body.reason.trim();
    flag.waived_at_version = mockState.spine.spine_version;
    return ok(flag);
  }),

  // FLF-329 #35: giữ nguyên + lý do — cờ vẫn mở
  http.post(api("/projects/:projectId/flags/:flagId/keep"), async ({ params, request }) => {
    const body = (await request.json()) as { reason: string };
    const flag = mockState.spine.flags.find((f) => f.id === params.flagId);
    if (!flag) return fail(404, "FLAG_NOT_FOUND", "Không tìm thấy cờ");
    if (flag.resolved_at) return fail(400, "FLAG_NOT_KEEPABLE", "Cờ này đã đóng.");
    if (!body.reason || body.reason.trim().length < 20) return fail(400, "VALIDATION_ERROR", "Lý do cần tối thiểu 20 ký tự");
    flag.kept_reason = body.reason.trim();
    flag.kept_by = "u1";
    flag.kept_at = new Date().toISOString();
    return ok(flag);
  }),

  http.post(api("/projects/:projectId/assemble"), async ({ request }) => {
    const body = (await request.json()) as { base_version: number };
    if (body.base_version !== mockState.spine.spine_version) return conflict(mockState);
    mockAssembledAtVersion = mockState.spine.spine_version;
    return ok({ spine_version: mockState.spine.spine_version, sections: 3, generated_at: new Date().toISOString() });
  }),

  http.get(api("/projects/:projectId/document"), ({ request }) => {
    const url = new URL(request.url);
    const source = url.searchParams.get("source") ?? "draft";
    if (source === "baseline") return fail(404, "BASELINE_NOT_FOUND", "Chưa có baseline nào (T19 chưa nối)");
    // FLF-264: BE dựng bản còn thiếu ngay lúc đọc, nên lượt đọc luôn ra nội dung của spine_version hiện tại
    mockAssembledAtVersion = mockState.spine.spine_version;
    // FLF-265: ngôn ngữ tài liệu khác ngôn ngữ gốc ⇒ `meta.translation`; mục chưa dịch in chữ gốc (mock giữ nguyên chữ)
    const { locale, source_locale } = mockDocumentLanguages();
    return okWithMeta(buildMockDocument(mockState), {
      assembled_at_version: mockAssembledAtVersion,
      spine_version: mockState.spine.spine_version,
      stale: false,
      document_revision: mockDocumentRevision(),
      ...(locale !== source_locale ? { translation: { locale, source_locale, missing: mockTranslation.missing } } : {}),
    });
  }),

  // Ảnh tài liệu theo tham chiếu (`image-ref:…@hash`): PNG 1×1 — test dựng token riêng và ghi đè handler khi cần lỗi
  http.get(api("/projects/:projectId/document/image"), ({ request }) => {
    const ref = new URL(request.url).searchParams.get("ref") ?? "";
    if (!/^image-ref:(diagram|media):[^:@]+(:[a-z]{2})?@[0-9a-f]{16}$/.test(ref)) return fail(404, "IMAGE_NOT_FOUND", "Không tìm thấy ảnh");
    return new HttpResponse(MOCK_PNG_BYTES, { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=31536000, immutable" } });
  }),

  http.get(api("/projects/:projectId/export/word"), ({ request }) => {
    const url = new URL(request.url);
    const source = url.searchParams.get("source") ?? "draft";
    if (source === "baseline") return fail(404, "BASELINE_NOT_FOUND", "Chưa có baseline nào (T19 chưa nối)");
    mockAssembledAtVersion = mockState.spine.spine_version;
    return new HttpResponse("mock docx bytes — T16 chỉ giả lập, nội dung thật do T15", {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "Content-Disposition": `attachment; filename="${mockState.project.name}${source === "draft" ? "-draft" : ""}.docx"`,
        "X-Assembled-At-Version": String(mockAssembledAtVersion),
        "X-Spine-Version": String(mockState.spine.spine_version),
        // FLF-265 #18: file ra theo ngôn ngữ tài liệu của dự án
        "X-Document-Language": mockDocumentLanguages().locale,
      },
    });
  }),

  // FLF-316 #34: cùng query/header với Word, file là bản Word chuyển sang PDF ở BE
  http.get(api("/projects/:projectId/export/pdf"), ({ request }) => {
    const url = new URL(request.url);
    const source = url.searchParams.get("source") ?? "draft";
    if (source === "baseline") return fail(404, "BASELINE_NOT_FOUND", "Chưa có baseline nào (T19 chưa nối)");
    mockAssembledAtVersion = mockState.spine.spine_version;
    return new HttpResponse("%PDF-1.7\n% mock pdf — nội dung thật do Gotenberg chuyển từ .docx\n%%EOF\n", {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${mockState.project.name}${source === "draft" ? "-draft" : ""}.pdf"`,
        "X-Assembled-At-Version": String(mockAssembledAtVersion),
        "X-Spine-Version": String(mockState.spine.spine_version),
        "X-Document-Language": mockDocumentLanguages().locale,
      },
    });
  }),

  http.patch(api("/users/me"), async ({ request }) => patchMockUser(await request.json().catch(() => null))),

  // Mock chưa có baseline (T19 chưa nối) — trang đọc chỉ có bản nháp.
  http.get(api("/projects/:projectId/baselines"), () => ok([])),

  http.get(api("/projects/:projectId/comments"), ({ request }) => {
    const status = new URL(request.url).searchParams.get("status") ?? "open";
    return ok(status === "all" ? mockComments : mockComments.filter((c) => c.status === "open"));
  }),
  http.post(api("/projects/:projectId/comments"), async ({ request }) => {
    const body = (await request.json()) as CreateCommentRequest;
    const text = body.text?.trim() ?? "";
    if (!text) return fail(400, "VALIDATION_ERROR", "Comment không được để trống.");
    const section = buildMockDocument(mockState).sections.find((s) => s.id === body.anchor.section_id);
    if (!section) return fail(422, "COMMENT_ANCHOR_NOT_FOUND", "Nội dung được ghim không tồn tại trong phiên bản này.");
    const heading = [section.number, section.heading].filter(Boolean).join(" ");
    const blockIndex = body.anchor.block_index ?? null;
    const comment: SrsComment = {
      comment_id: `CM-${String(mockComments.length + 1).padStart(3, "0")}`,
      version: { source: body.version.source, baseline_id: body.version.baseline_id ?? null, label: body.version.source === "draft" ? "draft" : "v1.0" },
      anchor: {
        section_id: section.id,
        block_index: blockIndex,
        label: blockIndex === null ? heading : `${heading} › Block ${blockIndex + 1}`,
        excerpt: null,
      },
      author: mockCommentAuthor(),
      author_role: "lead",
      text,
      // Mock không có danh bạ thành viên: người được giao / tag chỉ có id
      assignee: body.assignee_id ? { _id: body.assignee_id, name: null, email: null } : null,
      mentions: (body.mention_ids ?? []).map((id) => ({ _id: id, name: null, email: null })),
      status: "open",
      cr_id: null,
      handled_by: null,
      handled_at: null,
      resolution: null,
      replies: [],
      created_at: new Date().toISOString(),
    };
    mockComments = [...mockComments, comment];
    return ok(comment, { status: 201 });
  }),
  http.post(api("/projects/:projectId/comments/:commentId/replies"), async ({ params, request }) => {
    const comment = mockComments.find((c) => c.comment_id === params.commentId);
    if (!comment) return fail(404, "COMMENT_NOT_FOUND", "Không tìm thấy comment.");
    const { text, mention_ids = [] } = (await request.json()) as { text: string; mention_ids?: string[] };
    const mentions = mention_ids.map((id) => ({ _id: id, name: null, email: null }));
    comment.replies = [...comment.replies, { author: mockCommentAuthor(), author_role: "lead", text, mentions, at: new Date().toISOString() }];
    return ok(comment, { status: 201 });
  }),
  http.patch(api("/projects/:projectId/comments/:commentId/assignee"), async ({ params, request }) => {
    const comment = mockComments.find((c) => c.comment_id === params.commentId);
    if (!comment) return fail(404, "COMMENT_NOT_FOUND", "Không tìm thấy comment.");
    if (comment.status !== "open") return fail(409, "COMMENT_NOT_OPEN", "Comment đã được xử lý.");
    const { assignee_id } = (await request.json()) as { assignee_id: string | null };
    comment.assignee = assignee_id ? { _id: assignee_id, name: null, email: null } : null;
    return ok(comment);
  }),
  http.post(api("/projects/:projectId/comments/:commentId/resolve"), async ({ params, request }) => {
    const comment = mockComments.find((c) => c.comment_id === params.commentId);
    if (!comment) return fail(404, "COMMENT_NOT_FOUND", "Không tìm thấy comment.");
    if (comment.status !== "open") return fail(409, "COMMENT_NOT_OPEN", "Comment đã được xử lý.");
    const { kind, reason, txn } = (await request.json()) as CommentResolutionInput;
    // "Đã sửa" phải gắn một lượt thay đổi (BE: COMMENT_FIX_CHANGE_REQUIRED)
    if (kind === "fixed" && !txn) return fail(400, "COMMENT_FIX_CHANGE_REQUIRED", "Đánh dấu đã sửa thì phải chọn lượt thay đổi đã sửa theo comment này.");
    Object.assign(comment, {
      status: "resolved",
      handled_by: mockCommentAuthor(),
      handled_at: new Date().toISOString(),
      resolution: {
        kind,
        reason: kind === "kept" ? (reason ?? null) : null,
        txn: kind === "fixed" ? txn : null,
        spine_version: null,
        cr_id: null,
        changed_by: kind === "fixed" ? mockCommentAuthor() : null,
        changed_at: kind === "fixed" ? new Date().toISOString() : null,
      },
    });
    return ok(comment);
  }),
  // Mock không ghi lịch sử thay đổi theo comment ⇒ chưa có lượt nào để gắn "Đã sửa"
  http.get(api("/projects/:projectId/comments/:commentId/fix-candidates"), () => ok([])),
];

/** Số step registry mock đang phục vụ — dùng trong test. */
export const MOCK_STEP_COUNT = STEP_REGISTRY.length;
