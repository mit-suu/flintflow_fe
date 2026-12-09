/**
 * Kiểu hợp đồng Pipeline API — ĐỒNG BỘ TAY với BE `docs/api/pipeline-contract.md` và
 * `src/modules/pipeline/pipeline.dto.ts` (T08, đóng băng tại M2).
 */
import type { SectionStatus } from "./document";
import type { Change, Spine, StepStatus } from "./spine";
import type { NEW_CR_SOURCE_KINDS } from "./change-request";

// ─── changes ─────────────────────────────────────────────────────

export type UserOpKind = "set" | "add" | "remove" | "renumber";

export interface Op {
  op: UserOpKind;
  path: string;
  value?: unknown;
  reason?: string;
}

/** Body `POST /projects/:id/changes` và `/changes/preview` — đúng một trong `ops` / `instruction`. */
export interface ChangeRequest {
  base_version: number;
  ops?: Op[];
  instruction?: string;
  reason?: string;
  preview_id?: string;
  /** Phiên chat nơi gõ lệnh sửa — BE đọc đuôi hội thoại và ghi lượt sửa vào phiên (contract-change 2026-09-28). */
  session_id?: string;
  /** FLF-294 (BR-03): sau baseline lượt áp là một change request — bắt buộc người yêu cầu + nguồn (400 `CR_FIELDS_REQUIRED`). */
  change_request?: ChangeRequestInfo;
  /** FLF-271 (UC-40): lượt sửa để xử lý góp ý Lead ghim khi từ chối baseline — áp xong BE tự đóng comment `fixed`. */
  comment_id?: string;
}

/** FLF-294: người yêu cầu + nguồn của change request sau baseline — 6 nguồn của C-1 như CR mode 1. */
export interface ChangeRequestInfo {
  requester: string;
  source: { kind: (typeof NEW_CR_SOURCE_KINDS)[number]; ref?: string | null };
}

export interface Violation {
  rule: string;
  message: string;
  path?: string;
  op_index?: number;
}

export interface Referrer {
  path: string;
  id: string;
}

export interface ChangeDiff {
  op: string;
  path: string;
  before: unknown;
  value: unknown;
  reason: string | null;
}

export interface Impact {
  fields: string[];
  sections: { id: string; relation: "owner" | "reads" | "derived" }[];
  diagrams: string[];
  referrers: Referrer[];
}

/** `POST /projects/:id/changes/preview` — 200 cả khi `ok = false`. */
export interface PreviewResult {
  ok: boolean;
  txn: string;
  base_version: number;
  ops: Op[];
  changes: ChangeDiff[];
  violations: Violation[];
  referrers: Referrer[];
  branch?: "silent" | "dependent" | "post_baseline";
  impact?: Impact;
  clarification?: string;
  preview_id?: string;
  notes?: string;
  /** Hoà giải: không có gì cần đổi — xác nhận nguyên trạng để gỡ cờ "đã cũ" (BUG-16). */
  no_change?: boolean;
  /** FLF-493 (hoà giải): mục lô sẽ xoá (quy tắc, validation, phần tử…) — hộp xem trước nêu rõ, vẫn cho áp. */
  removed_items?: { path: string; label: string }[];
  /** AI cảnh báo yêu cầu không hợp lý — không bao giờ tự ghi; "Vẫn làm" gửi `preview_id` như xác nhận thường. */
  warning?: string;
  /** Cờ đỏ mới mà bản sửa này sẽ mở (chặn baseline). */
  predicted_red_flags?: PredictedRedFlag[];
  /** Giả định BE đã ghi vào Spine; lời trả lời (`notes`) đã nói inline, UI không làm hộp riêng. */
  assumptions?: { statement: string; statement_vi?: string }[];
  /** Đã ghi luôn theo mức duyệt (không còn `preview_id`); hoàn tác bằng `POST /undo`. */
  auto_applied?: true;
  applied_version?: number;
  /** Vì sao vẫn chờ xác nhận. */
  confirm_reason?: string;
}

export interface PredictedRedFlag {
  rule_id: string;
  section_id: string;
  target_id: string | null;
  message: string;
}

/** `POST /projects/:id/changes`, `/undo`, `/reconcile`. */
export interface ApplyResult {
  /** null ⇒ lô không đổi gì: không ghi change, `spine_version` giữ nguyên. */
  txn: string | null;
  spine_version: number;
  changes: Change[];
  spine: Spine;
}

// ─── steps ───────────────────────────────────────────────────────

export type StepKind = "soft" | "fixed" | "loop" | "gate";

export type GateAction = "accept" | "revision" | "regenerate" | "accept_as_is";

export interface StepSummary {
  id: string;
  phase: string;
  label_vi: string;
  label_en: string;
  kind: StepKind;
  status: StepStatus;
  deterministic: boolean;
  calls_used: number;
  calls_limit: 8;
  regenerate_used: number;
  regenerate_limit: 3;
  accepted_at: string | null;
  /** Step đang chạy dở ở một request khác (vd tab cũ chưa xong sau khi reload) — khoá nút chạy thay vì để nhận 409. */
  running: boolean;
  /**
   * FLF-278: chỉ có ở dự án theo mẫu bắt buộc — heading của mẫu (nguyên văn, thứ tự mẫu) mà bước soạn; `[]` = bước không
   * soạn mục nào của mẫu. Dự án khác: không có.
   */
  template_sections?: string[];
}

/** `GET /projects/:id/steps`. */
export interface StepsResponse {
  current_phase: string | null;
  current_step: string | null;
  steps: StepSummary[];
}

/**
 * Một phương án (FLF-449 N1, `OptionAnalysis` của BE): dùng cho thẻ hỏi và các chỗ AI đưa phương án khác (cờ nghi sai
 * nghiệp vụ, mục Suy ra). `pros` / `cons` / `risks` thiếu = rỗng.
 */
export interface OptionAnalysis {
  label: string;
  /** Chọn phương án này được/mất gì. */
  description?: string;
  /** Bản so sánh monospace (bố cục màn, cấu trúc bảng). */
  preview?: string;
  /** Ưu. */
  pros?: string[];
  /** Nhược. */
  cons?: string[];
  /** Rủi ro / giả định đi kèm. */
  risks?: string[];
  /** Phương án được khuyến nghị. Run-state cũ không có cờ mà chỉ có đuôi "(Khuyến nghị)" trên `label`. */
  recommended?: boolean;
}

/** Bộ phương án: khuyến nghị là tuỳ chọn (03 #3), có thì kèm lý do. */
export interface OptionSet {
  options: OptionAnalysis[];
  recommendation_reason?: string;
  evidence?: { quote: string; para_id?: string; source: "document" | "brief" | "srs" };
}

/** Một lựa chọn của thẻ hỏi (theo AskUserQuestion). "Khác…" không nằm ở đây — FE tự thêm. */
export type QuestionOption = OptionAnalysis;

/**
 * Câu hỏi trong `answer_needed` / run-state. Không có `options` ⇒ câu mở, trả lời bằng ô chat.
 * `options` dạng `string` chỉ còn ở run-state cũ (trước FLF-220) — đọc qua `normalizeOption`.
 */
export interface Question {
  id: string;
  text: string;
  /** Nhãn tab ≤ 12 ký tự. */
  header?: string;
  options?: Array<string | QuestionOption>;
  multiple?: boolean;
  /** Câu mở đã hỏi ngay trong lời AI (`reply`) — không render thành thẻ/dòng riêng, nhưng vẫn trả lời được bằng ô chat. */
  inline?: boolean;
  /** FLF-449: vì sao khuyến nghị phương án có `recommended` — hiện ở khối "Vì sao khuyến nghị". */
  recommendation_reason?: string;
}

export type PipelineErrorCode =
  | "VALIDATION_ERROR"
  | "FLAG_NOT_WAIVABLE"
  | "UNAUTHORIZED"
  | "INSUFFICIENT_CREDIT"
  | "NOT_PIPELINE_SESSION"
  | "PROJECT_NOT_FOUND"
  | "SPINE_NOT_FOUND"
  | "STEP_NOT_FOUND"
  | "FLAG_NOT_FOUND"
  | "BASELINE_NOT_FOUND"
  | "DIAGRAM_NOT_FOUND"
  | "SPINE_VERSION_CONFLICT"
  | "NEEDS_USER_INPUT"
  | "NEEDS_CLARIFICATION"
  | "REGENERATE_LIMIT"
  | "CALL_LIMIT"
  | "STEP_NOT_RUNNABLE"
  | "CREDIT_ACK_REQUIRED"
  | "NO_CREDIT_ACK_PENDING"
  | "NO_WORKING_DRAFT"
  | "INVARIANT_VIOLATION"
  | "OP_INVALID"
  | "CHANGE_RANGE_INVALID"
  | "NOTHING_TO_UNDO"
  | "BASELINE_BLOCKED"
  | "SUSPECTED_FLAGS_UNACKNOWLEDGED"
  | "RATE_LIMIT_EXCEEDED"
  | "AI_PROVIDER_ERROR"
  | "NOT_IMPLEMENTED";

/** Giai đoạn của một lượt chạy step — nhãn ở `STAGE_ORDER` (`_components/StepProgress.tsx`). */
export type RunStage = "intake" | "ask" | "draft" | "check" | "render" | "gate";

/** Một dòng tóm tắt thay đổi đọc được cho người (WP-5), dùng ở "Vừa ghi" và ở gate. */
export interface ChangeSummary {
  kind: "add" | "update" | "remove";
  collection: string;
  id: string | null;
  title_vi: string;
  section_id?: string | null;
}

export interface AssumptionBrief {
  id: string;
  /** `statement` (EN, vào SRS). */
  text: string;
  /** `statement_vi` — bản ngôn ngữ user (FLF-221); BE cũ / dữ liệu cũ không có. */
  text_vi?: string;
  conflict?: string | null;
}

/** Bảng thu gọn hiện ngay ở gate (MoSCoW ở S-9.4, ma trận quyền ở S-4.3) — BUG-20. */
export interface GateTable {
  title_vi: string;
  columns: string[];
  rows: string[][];
  truncated: number;
}

export interface GateReadyEvent {
  type: "gate_ready";
  step_id: string;
  actions: GateAction[];
  regenerate_used: number;
  calls_used: number;
  summary?: ChangeSummary[];
  new_assumptions?: AssumptionBrief[];
  flags?: { red: number; yellow: number; red_delta: number; yellow_delta: number };
  duration_ms?: number;
  credits_used?: number;
  doc_progress?: { before: number; after: number };
  table?: GateTable;
  no_change_reason?: string;
  /** Version CUỐI của lượt chạy — cao hơn `ops_applied` vì render + recompute cờ chạy sau (L11). */
  spine_version?: number;
  /** Lượt chạy có ghi được op nào không (L11b) — `false` = model trả lô rỗng. */
  wrote_ops?: boolean;
  /** Mục step này nuôi mà chạy xong vẫn trống (L11b). Cả ba để optional vì BE cũ hơn không gửi. */
  empty_sections?: { section_id: string; title: string }[];
  /** Lời AI ở cổng chốt (2–4 câu, tiếng Việt). Vắng ở dự án cũ ⇒ FE dựng câu tạm từ `summary`. */
  message_vi?: string;
  /**
   * Bước im trong lượt chạy liền giai đoạn: server tự Accept ngay — không phải cổng chờ user, không dựng thẻ cổng/chip.
   * Vắng ⇒ cổng thật.
   */
  auto?: boolean;
}

/** Sự kiện SSE của `POST /projects/:id/steps/:stepId/run` (`event: <type>` + `data: <JSON>`). */
export type StepEvent =
  | { type: "intake"; step_id: string; phase: string; empty_fields: string[] }
  | { type: "elicit"; step_id: string; delta: string }
  | { type: "answer_needed"; step_id: string; questions: Question[] }
  | { type: "answer_received"; step_id: string; count: number }
  | { type: "draft"; step_id: string; attempt: number }
  | { type: "draft_retry"; step_id: string; attempt: number; max: number; reason_vi: string }
  | { type: "stage"; step_id: string; stage: RunStage; label_vi: string; detail_vi?: string; batch?: { i: number; n: number }; est_ms?: number; section_ids?: string[] }
  | { type: "heartbeat"; step_id: string; stage: RunStage; elapsed_ms: number }
  | {
      type: "ops_applied";
      step_id: string;
      txn: string;
      spine_version: number;
      changes: ChangeDiff[];
      summary?: ChangeSummary[];
    }
  | { type: "render"; step_id: string; diagram_id: string; render_status: "ok" | "error"; error?: string }
  | {
      type: "flags";
      step_id: string;
      red_open: number;
      yellow_open: number;
      red_delta?: number;
      yellow_delta?: number;
      new_assumptions?: AssumptionBrief[];
    }
  | GateReadyEvent
  | { type: "auto_accepted"; step_id: string; reason_vi: string }
  | { type: "phase_progress"; step_id: string; phase: string; step_index: number; step_total: number; needs_user: boolean }
  | {
      type: "phase_gate";
      step_id: string;
      phase: string;
      reason_vi: string;
      /** Tóm tắt của CẢ giai đoạn, gồm cả bước đã tự Accept. */
      summary: ChangeSummary[];
      new_assumptions: AssumptionBrief[];
      steps: { step_id: string; label_vi: string; auto_accepted: boolean }[];
      flags?: { red: number; yellow: number; red_delta: number; yellow_delta: number };
      /** Lời AI ở cổng chốt cuối giai đoạn; vắng ở dự án cũ. */
      message_vi?: string;
    }
  | { type: "error"; step_id: string; code: PipelineErrorCode; message: string; retryable: boolean; meta?: { cost: number; available: number } };

export type PhaseGateEvent = Extract<StepEvent, { type: "phase_gate" }>;

/** `GET /projects/:id/steps/:stepId/run-state` và `GET /projects/:id/run-state/active`. */
export interface RunState {
  step_id: string;
  run_id: string;
  status: "running" | "waiting_answer" | "gate" | "done" | "interrupted" | "cancelled";
  stage: RunStage;
  detail_vi: string | null;
  batch: { i: number; n: number } | null;
  started_at: string;
  last_event_at: string;
  /** Lượt còn sống (khoá chưa hết hạn). `false` ⇒ lượt đã chết giữa chừng, phải chạy lại. */
  alive: boolean;
  questions: Question[] | null;
  gate_payload: GateReadyEvent | null;
  /** Cổng chốt cuối giai đoạn (tin nhắn + mọi giả định của giai đoạn) — dựng lại đúng cổng sau reload. Vắng/null ⇒ bước lẻ. */
  phase_gate?: PhaseGateEvent | null;
  /** Mỗi sự kiện lưu kèm `at` (ISO, FLF-221) — dữ liệu cũ không có. */
  events: (StepEvent & { at?: string })[];
  error: { code: string; message: string } | null;
  /**
   * FLF-332: `ai_error` ⇒ lượt gãy vì AI lỗi (đã tự thử lại, credit đã hoàn), bước **tạm dừng** chờ "Thử lại ngay / Để sau";
   * `/run-state/active` vẫn trả lượt này sau khi mở lại trang. Thiếu/null ⇒ gián đoạn thường.
   */
  paused_reason?: "ai_error" | "credits" | null;
  /** BF §3.2: userId + tên người khởi động lượt — câu hỏi đang chờ treo ở người này. Vắng ⇒ dữ liệu cũ, coi như của mình. */
  by?: string | null;
  by_name?: string | null;
}

/** GET /projects/:id/run-estimate (FLF-332) — ước tính credit cho lượt chạy liền sắp tới, trước khi gọi AI. */
export interface RunEstimateUnit {
  unit: string;
  /** FLF-485 (#18): tên người dùng đọc được (tên màn / "Chức năng không có màn" / nhãn giai đoạn); BE cũ không trả. */
  label?: string;
  steps: number;
  ai_steps: number;
  interview_credits: number;
  /** Cận trên (= `credits_max` khi BE mới). */
  credits: number;
  /** FLF-485: cận dưới / cận trên; BE cũ không trả ⇒ coi như bằng `credits`. */
  credits_min?: number;
  credits_max?: number;
  /** Khoảng số màn, chỉ có ở đơn vị S-5 ước tính (chưa có danh sách màn). */
  screens?: { min: number; max: number };
}

export type ScreenEstimateBasis = "screens" | "use_cases" | "brief" | "default";

export interface RunEstimate {
  scope: "unit" | "all";
  from_step: string | null;
  units: RunEstimateUnit[];
  steps_total: number;
  ai_steps_total: number;
  /** Cận trên (BE mới) — số an toàn cho client cũ. */
  credits_total: number;
  credits_min?: number;
  credits_max?: number;
  /** `screens` = đã có màn (chính xác); còn lại là khoảng đoán; null khi lượt không đi qua vòng màn hình. */
  screen_estimate?: { min: number; max: number; basis: ScreenEstimateBasis } | null;
  /** `balance − reserved` của ví org; null khi không xác định được ví. */
  available_credits: number | null;
  /** FLF-466: lần báo credit đang tính; vắng / null ⇒ ước tính chạy liền như cũ. */
  scope_kind?: CreditAckScope | null;
  /** FLF-466: sau Approve Brief, số màn mới là dải ước tính (số chốt có ở S-4.1). */
  screen_range?: ScreenRange | null;
  /** FLF-466: lần báo đang chờ xác nhận (lưu ở BE nên reload vẫn thấy). */
  ack_required?: CreditAckRequired | null;
}

/** FLF-466: các lần báo credit theo số màn — sau Approve Brief, sau chốt danh sách màn (S-4.1), sau thêm màn. */
export type CreditAckScope = "after_brief" | "screens_locked" | "screens_added" | "reference_documents";

export interface CreditAckRequired {
  scope: CreditAckScope;
  credits: number;
  created_at: string;
  screens?: string[];
  /** FLF-458: `reference_documents` - số tài liệu tham khảo chờ đọc. */
  documents?: number;
}

export interface ScreenRange {
  min: number;
  max: number;
  credits_per_screen: number;
  credits_min: number;
  credits_max: number;
  inputs: { goals: number; other_requirements: number; feature_notes: number; total: number };
  /** FLF-485: căn cứ của dải — `scale_note` (ghi chú quy mô trong Brief) hoặc `inputs` (đầu vào S-1); BE cũ không trả. */
  basis?: "scale_note" | "inputs";
  estimated: true;
}

/** `POST /projects/:id/run-estimate/ack`. */
export interface RunEstimateAck {
  scope: CreditAckScope;
  credits: number;
  spine_version: number;
}

export type StepEventType = StepEvent["type"];

export interface RunStepRequest {
  session_id: string;
  base_version: number;
  /** Chạy lại step đã chốt (B7 reopen) — BE đặt lại `revision_requested` rồi chạy như thường. */
  reopen?: boolean;
  /** Tin chat khởi động lượt chạy (FLF-221: chat là nút chạy) — BE ghi vào transcript của step. */
  message?: string;
  /** `no_idea`: chip "Mình chưa có ý tưởng" — B-0.1 hỏi gợi mở, không đưa lựa chọn. */
  intent?: RunIntent;
}

export type RunIntent = "no_idea";

export interface StepAnswer {
  question_id: string;
  answer: string | string[];
}

export interface StepAnswerRequest {
  session_id: string;
  /** Được rỗng khi có `message` (FLF-221). */
  answers: StepAnswer[];
  /** Chat tự do khi đang chờ trả lời: AI chốt câu nào được trả lời đúng ý, nhắc câu còn chờ. */
  message?: string;
}

/** `PATCH /projects/:id/assumptions/:assumptionId` (FLF-221) — AI dịch `statement_vi` sang `statement`. */
export interface AssumptionEditRequest {
  statement_vi: string;
  base_version: number;
}

/** `revision` và `accept_as_is` bắt buộc `note`. `session_id` bắt buộc (contract-change 2026-09-15). */
export interface GateRequest {
  session_id: string;
  action: GateAction;
  note?: string;
  base_version: number;
  function_id?: string;
}

/** `POST /projects/:id/resume` (endpoint 24): step `in_progress` dang dở bị revert về `pending`. */
export interface ResumeResponse {
  reverted_step: string | null;
  spine_version: number;
  progress: ProgressResponse;
}

export interface GateResponse {
  step: StepSummary;
  next_step: string | null;
  spine_version: number;
  /** Sau `revision`: lời AI nói đã sửa gì (vắng khi BE không có gì để nói). */
  message_vi?: string;
  /** FLF-489: bước vừa duyệt đã từng được chốt trước lượt này (chạy lại bước đã qua). Client không tự chạy tiếp quy trình. */
  rerun?: boolean;
  /** FLF-482: sau `revision`, một phần lời sửa nằm ngoài mục bước ghi được ⇒ mở Sửa tài liệu với đúng câu user gõ. */
  route_to_change?: { instruction: string };
}

// ─── progress ────────────────────────────────────────────────────

export interface Readiness {
  accepted_pct: number;
  awaiting_reaccept: number;
  red_open: number;
  stale: number;
}

export interface StepProgress {
  done: number;
  total: number;
  current_phase: string | null;
  current_step: string | null;
  show_percent: boolean;
}

export interface SectionProgress {
  id: string;
  status: SectionStatus;
  awaiting_reaccept: boolean;
  required: boolean;
  derived: boolean;
}

/**
 * `GET /projects/:id/version` — đầu Spine + revision tài liệu bản nháp, không đọc cả Spine hay changelog. `document_revision`
 * là chuỗi mờ, chỉ so bằng nhau: không đổi khi chỉ cờ được tính lại / waive / giữ nguyên; đổi khi nội dung, bản dịch của
 * ngôn ngữ tài liệu, hay ngôn ngữ tài liệu đổi.
 */
export interface VersionResponse {
  spine_version: number;
  document_revision: string;
}

/** FLF-461: chế độ 3/4 đếm mục còn cần xử lý thay vì 12 giai đoạn. */
export interface SectionTodo {
  remaining: number;
  total: number;
}

/** `GET /projects/:id/progress`. */
export interface ProgressResponse {
  readiness: Readiness;
  progress: StepProgress;
  /** Chỉ chế độ 3/4 đang ở Luồng 2; dự án khác vắng / null. */
  section_progress?: SectionTodo | null;
  sections: SectionProgress[];
}
