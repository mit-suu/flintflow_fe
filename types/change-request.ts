/**
 * Change request mode 1 — bám `flintflow_be/src/modules/change-request/change-request.dto.ts` (FLF-171).
 * Tên `Cr*` để không trùng `ChangeRequest` của `types/pipeline.ts` (body `POST /changes` ở mode 2).
 */
import type { Block, InlineRun, TableCell } from "./document";
import type { Paused } from "./import";
import type { IsoDateTime } from "./spine";

export const CR_STATUSES = [
  "draft",
  "clarifying",
  "awaiting_answers",
  "impact_review",
  "proposing",
  "verifying",
  "manual_fix",
  "ready_to_submit",
  "in_review",
  "written",
  "released",
  "rejected",
  "cancelled",
] as const;
export type CrStatus = (typeof CR_STATUSES)[number];

export const CR_TERMINAL_STATUSES: readonly CrStatus[] = ["written", "released", "rejected", "cancelled"];
/** Trạng thái CR đang giữ khoá phần tử Spine (BE `CR_STATUSES_HOLDING_LOCKS`). */
export const CR_LOCKING_STATUSES: readonly CrStatus[] = ["impact_review", "proposing", "verifying", "manual_fix", "ready_to_submit", "in_review"];

/**
 * `chat` (FLF-182): chỉ còn ở CR cũ. Mode 1 v3 (BPMN 3.1): tạo CR mới chỉ nhận 6 nguồn `NEW_CR_SOURCE_KINDS` — lệnh
 * sửa trong chat là yêu cầu miệng (`verbal`, `ref: chat:<id>`).
 */
/** `revert`: CR do "Hoàn tác" tạo (`ref` = mã CR gốc), client không gửi nguồn này ở `POST /change-requests`. `template_migration` (FLF-395): CR do lần đổi mẫu tự ghi, không nhận khi tạo CR. `reference_document` (FLF-338): CR tạo từ danh sách rút yêu cầu của tài liệu thô — `ref` = tên tài liệu + mã đoạn. */
export type CrSourceKind = "stakeholder_email" | "meeting_minutes" | "gap_report" | "reupload" | "viewer_comment" | "verbal" | "chat" | "reference_document" | "template_migration" | "revert";

/** Nguồn nhận khi tạo CR (BE `NEW_CR_SOURCE_KINDS`) — đúng 6 nguồn BPMN 3.1. */
export const NEW_CR_SOURCE_KINDS = ["stakeholder_email", "meeting_minutes", "gap_report", "reupload", "viewer_comment", "verbal", "reference_document"] as const satisfies readonly CrSourceKind[];

/** Mode 1 v3: bản xem trước đính kèm lúc tạo CR — gợi ý cho C-2/C-3/C-4. */
export interface CrSeed {
  instruction: string | null;
  ops: Record<string, unknown>[];
  /** Phần tử Spine bị op chạm. */
  targets: string[];
}

/**
 * Tài liệu bổ sung của CR (mode 1 v3 phase 7): chữ người dùng dán / tách từ file / Gemini đọc từ ảnh — AI dùng làm
 * dữ kiện ở 3.2, 3.6, 3.9. `round` 0 = đính kèm lúc tạo, n = khi trả lời vòng n.
 */
export const CR_MATERIAL_KINDS = ["text", "file", "image"] as const;
export type CrMaterialKind = (typeof CR_MATERIAL_KINDS)[number];
export const CR_MAX_MATERIALS = 10;
/** Đuôi file BE nhận làm tài liệu bổ sung. */
export const CR_MATERIAL_ACCEPT = ".docx,.pdf,.txt,.md,.png,.jpg,.jpeg";

export interface CrMaterial {
  material_id: string;
  kind: CrMaterialKind;
  name: string;
  text: string;
  truncated: boolean;
  round: number;
  added_at: IsoDateTime;
}

export interface CrSource {
  kind: CrSourceKind;
  ref: string | null;
  note: string | null;
}

export interface Cr {
  cr_id: string;
  project_id: string;
  title: string;
  description: string;
  source: CrSource;
  requester: string;
  status: CrStatus;
  paused: Paused | null;
  /** `suggestions` (phase 7): đáp án AI gợi ý, song song `questions` (`[]` khi không có). */
  clarifications: {
    round: number;
    questions: string[];
    answers: string[];
    suggestions: string[][];
    /** FLF-474: loại từng câu (song song `questions`); `contradiction` bắt buộc trả lời. BE cũ / CR cũ không có. */
    kinds?: ("contradiction" | "ambiguous")[];
    /** FLF-546: người dùng gõ tự do trong ô chat thay cho trả lời từng câu (khi có thì `answers` = `[]`). */
    free_reply?: string;
  }[];
  /** FLF-474: nhãn vòng làm rõ đang chờ trả lời do BE đếm; `extra` = vòng thêm sau trần 3. BE cũ không có ⇒ FE tự đếm. */
  clarify_round?: { n: number; max: number; extra: boolean } | null;
  base_doc_version: string;
  result_doc_version: string | null;
  created_by: string;
  /** Tên người tạo CR (BA giữ đề xuất) — BF §3.2 "treo ở người đó". */
  created_by_name?: string | null;
  /** Email người tạo CR, hiện cạnh tên để phân biệt người trùng tên. */
  created_by_email?: string | null;
  submitted_at: IsoDateTime | null;
  decided_by: string | null;
  closed_reason: string | null;
  /** FLF-445: cờ CR này sửa (tạo từ một nhóm cờ ở hàng việc chờ quyết); CR khác ⇒ `[]`. */
  flag_ids?: string[];
  seed: CrSeed | null;
  materials: CrMaterial[];
  /** Phase 7: dữ kiện 3.2 báo vẫn thiếu khi buộc đi tiếp — 3.6 viết kèm giả định. */
  missing_info: string[];
  /** C-2 đọc câu trả lời vừa gửi là lời rút lại yêu cầu ⇒ hỏi người dùng có huỷ CR không (BE không tự huỷ). */
  withdraw_suggested?: boolean;
  /** Phase 8: lệnh sửa gộp thêm từ chat (theo thứ tự). */
  /** `after_round`: số vòng làm rõ đã có lúc gộp (BE cũ không có ⇒ coi như 0). */
  amendments: { text: string; at: IsoDateTime; after_round?: number }[];
  /** FLF-529: câu hỏi giữa chừng + câu AI trả lời (BE lưu theo CR; vắng ở BE cũ ⇒ coi như rỗng). */
  side_messages?: CrSideMessage[];
  created_at: IsoDateTime;
  updated_at: IsoDateTime;
}

/** `preview` (mode 1 v3): phần tử bị op của bản xem trước đính kèm CR chạm tới. */
/** `diagram` (§4.13): phần nối giữ hình gốc của người dùng — BE tự đề xuất vẽ lại (không qua AI). */
/**
 * `vector` (import-change-contract §4.17): phần tử gần nghĩa với CR theo Atlas Vector Search. Có ứng viên
 * vector thì chúng **thay** nguồn `keyword`; tắt tính năng (`EMBEDDING_PROVIDER=off`) thì `keyword` như cũ.
 * Một vị trí có thể vừa `spine_link` vừa `vector`.
 */
export type LocationFoundBy = "spine_link" | "mention" | "keyword" | "preview" | "diagram" | "vector";
export type LocationConclusion = "edit" | "comment" | "not_related";

/**
 * Vị trí CR — mode 1 v2 (FLF-186): phần tử Spine (`path`, vd `nfrs[id=NFR-01]`) + section hiển thị nó, thay block docx.
 * `current_text` / `proposal.old_text` / `proposal.new_text` là giá trị phần tử dạng JSON (khoá sắp xếp).
 */
export interface CrLocation {
  location_id: string;
  path: string;
  section_id: string;
  section_title: string;
  current_text: string;
  found_by: LocationFoundBy[];
  /**
   * Điểm gần nghĩa 0..1 của vị trí có `found_by: vector`; `null` với vị trí tìm bằng đồ thị / từ khoá.
   * Tuỳ chọn trong DTO của BE, nên có thể thiếu hẳn ở CR cũ.
   */
  vector_score?: number | null;
  entity_paths: string[];
  owner_step: string | null;
  conclusion: LocationConclusion | null;
  reason: string | null;
  /** FLF-511: hình đích do hệ thống chọn cho phần tử mới của vị trí sơ đồ gốc (chỉ đọc); `target` = khoá chỗ hoặc `new:<nhóm>`. */
  diagram_targets?: { element_id: string; target: string; reason: string }[];
  proposal: {
    old_text: string;
    new_text: string | null;
    comment_text: string | null;
    spine_ops: unknown[];
    /** Phase 7: dữ kiện AI tự giả định — người duyệt cần xác nhận. */
    assumptions: string[];
    /** Câu AI giải thích đề xuất cho người yêu cầu (ngôn ngữ chat, có thể có **đậm**); đề xuất cũ: null / thiếu. */
    explanation?: string | null;
  } | null;
  manual: boolean;
  redo_count: number;
  /** FLF-555: vì sao AI đã soạn lại đề xuất đang hiện (lỗi lần kiểm trước); rỗng / thiếu khi chưa soạn lại hoặc đã đạt. */
  redo_reasons?: { rule: string; message: string }[];
  verify: {
    code_ok: boolean;
    violations: { rule: string; message: string; path?: string }[];
    ai_flags: { rule: string; message: string }[];
    at: IsoDateTime;
  } | null;
  group_id: string | null;
  /** C-4: AI cảnh báo yêu cầu không hợp lý ở chỗ này; chưa `kept_intent` ⇒ chặn Gửi duyệt tới khi "Vẫn làm" hoặc bỏ chỗ này. */
  warning?: { text: string; reason: string } | null;
  /** C-4: BA đã chọn "Vẫn làm" sau cảnh báo. */
  kept_intent?: boolean;
  /** Có đề xuất AI bạn vừa bỏ ⇒ "Đưa lại" chép về y nguyên (`action: "restore"`), không phải gõ lại. */
  can_restore?: boolean;
  /** C-5: mã luật BA chọn giữ theo ý mình (chỉ `new_red_flag`); cờ đỏ sinh ra sẽ chặn Gửi duyệt. */
  kept_violations?: string[];
  /** FLF-375: tên chỗ + nội dung trước / sau người đọc được (không mã nội bộ) — hiện cái này, không tự ghép path / id. */
  display?: CrLocationDisplay;
  /** FLF-375 (BF §3.2 "Hai người sửa cùng lúc"): lúc xác nhận, người khác đã sửa đúng phần đề xuất định đổi ⇒ so 3 cột. */
  conflict?: CrLocationConflict | null;
  /** FLF-375: CR khác chưa đóng đang có bản sửa chưa xác nhận ở đúng chỗ này. */
  others_pending?: { cr_id: string; requester: string }[];
}

export interface CrLocationDisplay {
  /** Tên mảng Spine (`use_cases`, `nfrs`…) hoặc khối văn bản của file (`paragraph` · `table` · `image`). */
  kind: string;
  label: string;
  change: "edit" | "add" | "remove" | "comment" | "none";
  before: string | null;
  after: string | null;
}

export interface CrLocationConflict {
  /** ① lúc AI soạn */
  at_proposal: string;
  /** ② hiện tại (người khác vừa sửa) */
  current: string;
  /** ③ đề xuất của bạn */
  proposal: string | null;
  changed_by: string;
  changed_at: IsoDateTime | null;
  /** Thời điểm AI soạn đề xuất ① (BF §3.2: "Lúc AI soạn (9:00)"). */
  proposed_at?: IsoDateTime | null;
  /** BF §3.2: AI hỏi lại khi yêu cầu gốc đụng thẳng phần vừa sửa — trả lời bằng gợi ý hoặc gõ tự do. */
  question?: { text: string; suggestions: string[] } | null;
}

/** FLF-375: `POST …/messages` — lệnh sửa gộp vào CR, câu hỏi được trả lời. */
export type CrMessageOutcome =
  | { kind: "amended" }
  | { kind: "clarified" }
  | { kind: "redrafted"; location_id: string }
  | { kind: "answer"; reply: string }
  /** Ngoài vòng hỏi, AI đọc tin là muốn bỏ cả yêu cầu ⇒ FE hỏi "Huỷ CR?" (BE không huỷ, không lưu gì). */
  | { kind: "withdraw" };

/**
 * FLF-529: câu hỏi giữa chừng + câu AI trả lời. `after_round` / `while_asking`: vị trí so với các vòng làm rõ (số vòng đã có lúc
 * hỏi; vòng cuối đang chờ trả lời hay không) - BE cũ / CR cũ không có ⇒ để cuối luồng tin.
 */
export interface CrSideMessage {
  question: string;
  reply: string;
  at: IsoDateTime;
  after_round?: number;
  while_asking?: boolean;
}

export type GroupDecision = "pending" | "approved" | "rejected";

export interface CrGroup {
  group_id: string;
  title: string;
  location_ids: string[];
  decision: GroupDecision;
  reason: string | null;
  decided_by: string | null;
  decided_at: IsoDateTime | null;
}

export interface CrDetail {
  change_request: Cr;
  locations: CrLocation[];
  groups: CrGroup[];
  pending_questions: string[];
  /** Chỉ khác null khi CR ở `impact_review` và có hơn 80 vị trí (số lô × 3 credit) — hiện trước khi chạy đề xuất. */
  propose_estimate?: { locations: number; batches: number; credits: number } | null;
}

/** Lý do quyết định group (duyệt lẫn từ chối — BPMN 3.12, mode 1 v3) / đóng / huỷ tối thiểu (BE `DECISION_REASON_MIN_LENGTH`). */
export const DECISION_REASON_MIN_LENGTH = 10;
export const MAX_REDO_PER_LOCATION = 2;
export const MAX_CLARIFY_ROUNDS = 3;

/** Phase 8: CR chưa nộp — chat còn gộp lệnh / dẫn từng bước được. */
export const CR_OPEN_STATUSES: readonly CrStatus[] = ["draft", "clarifying", "awaiting_answers", "impact_review", "proposing", "verifying", "manual_fix", "ready_to_submit"];
/** Phase 8: trạng thái BE nhận `POST …/amend`. */
export const CR_AMENDABLE_STATUSES: readonly CrStatus[] = ["draft", "impact_review", "proposing", "verifying", "manual_fix", "ready_to_submit"];
/** Phase 8: trạng thái BE nhận "Sửa lại" một vị trí (`owner-step-draft`). */
export const CR_REDRAFT_STATUSES: readonly CrStatus[] = ["proposing", "verifying", "manual_fix", "ready_to_submit"];

// ─── request ─────────────────────────────────────────────────────

export interface CreateCrRequest {
  title: string;
  description: string;
  source: { kind: (typeof NEW_CR_SOURCE_KINDS)[number]; ref?: string | null; note?: string | null };
  requester: string;
  /** Mode 1 v3: bản xem trước (`POST /changes/preview`) đính kèm làm gợi ý. Hết hạn ⇒ CR vẫn tạo, `meta.seed_dropped`. */
  preview_id?: string;
  /** UC-49: comment `CM-nnn` còn mở được chuyển thành CR này — cần `source.kind = viewer_comment`. */
  comment_id?: string;
  /** Phase 7: đoạn văn bản nguồn dán ở 3.1 (≤ 5). File upload sau khi tạo qua `addCrMaterialFile`. */
  materials?: { name: string; text: string }[];
  /** FLF-445: nhóm cờ mở CR này sửa (1-`CR_MAX_FLAG_IDS` id) — phần tử / mục của cờ thành đích tìm vị trí. */
  flag_ids?: string[];
}

/** FLF-445: số cờ tối đa một CR tạo từ nhóm cờ (BE `CR_MAX_FLAG_IDS`); nhóm lớn hơn thì tách. */
export const CR_MAX_FLAG_IDS = 50;

/** Lời gọi AI của một CR — ước tính credit trước khi tạo CR từ nhóm cờ (`estimateActionCost`). */
export type CrCostActionType = "cr_clarify" | "cr_propose" | "cr_consistency";

/** BE `PROPOSE_BATCH`: AI đề xuất theo lô, mỗi lô tối đa 4 chỗ. */
export const CR_PROPOSE_BATCH = 4;

/** `POST …/locations/:locId/owner-step-draft` (BPMN 3.9) — hướng sửa của BA cho skill step sở hữu. */
export interface OwnerStepDraftRequest {
  instruction: string;
}

export interface AnswersRequest {
  answers: string[];
}

/**
 * Quyết định một chỗ: chấp nhận đề xuất AI (`edit` / `comment`) hoặc giữ nguyên / bỏ (`not_related` + lý do).
 * FLF-375 (BF nguyên tắc 6): không gửi nội dung tự gõ — muốn khác thì gõ hướng sửa cho AI (`draftInOwnerStep`).
 */
export interface PatchLocationRequest {
  conclusion?: LocationConclusion;
  reason?: string;
  /** Đi một mình: `proceed` = "Vẫn làm" sau cảnh báo (C-4); `keep` = giữ theo ý mình lỗi cờ đỏ mới (C-5). */
  action?: "keep" | "proceed" | "restore";
}

/** `POST …/change-requests/:crId/revert` — tạo CR mới (nguồn `revert`) đưa các chỗ CR đã ghi về như cũ. */
export interface RevertCrRequest {
  requester: string;
}

export interface GroupDecisionRequest {
  decision: "approved" | "rejected";
  /** Bắt buộc cả khi duyệt (BPMN 3.12, mode 1 v3), ≥ `DECISION_REASON_MIN_LENGTH`. */
  reason: string;
  base_version: number;
}

export interface CloseCrRequest {
  reason: string;
}

// ─── meta lỗi ────────────────────────────────────────────────────

/** 409 PATH_LOCKED (FLF-186) — phần tử Spine nào đang bị CR nào giữ. */
export interface PathLockedMeta {
  locked: { path: string; cr_id: string }[];
}

/**
 * 409 CHANGE_REQUIRES_CR — project mode 1 đã import (mode 1 v3, BPMN 3.1): lời gọi có ghi (`/changes`, `/reconcile`,
 * `/undo`) và lệnh sửa trong chat ⇒ **không** tạo CR, chỉ trả nội dung điền sẵn cho form 3.1 (BA chọn lại nguồn).
 */
export interface ChangeRequiresCrMeta {
  prefill: { title: string; description: string; source?: { kind: CrSourceKind; ref: string | null } };
}

/** 409 CR_LOCATION_UNCONCLUDED */
export interface LocationUnconcludedMeta {
  location_ids: string[];
}

/**
 * 409 CR_NO_LOCATIONS — C-3 không tìm được phần tử Spine nào. `empty_sections`: đích của C-2 là mục còn trống
 * (không có gì để sửa — chạy `step_id` để AI soạn nội dung; mục riêng thì `step_id = null`).
 */
export interface CrNoLocationsMeta {
  targets: { entity_paths: string[]; keywords: string[] };
  empty_sections: { section_id: string; title: string; step_id: string | null }[];
}

/** Mã lỗi mode 1 (`docs/api/import-change-contract.md` §0.3). */
export type Mode1ErrorCode =
  | "CR_SOURCE_REQUIRED"
  | "IMPORT_NOT_FOUND"
  | "DOC_VERSION_NOT_FOUND"
  | "CR_NOT_FOUND"
  | "CR_LOCATION_NOT_FOUND"
  | "CR_GROUP_NOT_FOUND"
  | "PROJECT_MODE_MISMATCH"
  | "IMPORT_NEEDS_LATEST_CONFIRM"
  | "IMPORT_INVALID_STATE"
  | "CR_REQUIRES_BASELINE"
  | "CR_INVALID_TRANSITION"
  | "PATH_LOCKED"
  | "CR_LOCATION_UNCONCLUDED"
  | "CR_NO_LOCATIONS"
  | "CR_NOTHING_TO_APPROVE"
  | "CR_VALUE_CHANGED"
  | "CHANGE_REQUIRES_CR"
  | "IMPORT_FILE_REJECTED"
  | "IMPORT_STAMP_FOREIGN_PROJECT"
  | "RELEASE_RED_FLAGS_OPEN"
  | "CR_OWN_OPEN"
  | "CR_WARNING_PENDING"
  | "CR_NO_WARNING"
  | "CR_CANNOT_KEEP"
  | "CR_REVERT_NOT_WRITTEN"
  | "CR_REVERT_NOTHING";

/** 409 CR_OWN_OPEN — mỗi người một CR mở; `cr_id` là CR đang dở của chính người đó. */
export interface CrOwnOpenMeta {
  cr_id: string;
  title?: string;
}

/** Luật mà "giữ theo ý mình" nhận (BE `KEEPABLE_RULES`): chỉ lỗi cờ đỏ mới sinh ra. */
export const KEEPABLE_VIOLATION_RULES: readonly string[] = ["new_red_flag"];

/** BF §3.2: mục của tài liệu đang có bản sửa chưa xác nhận (CR chưa đóng), ai giữ — `GET …/change-requests/pending-sections`. */
export interface PendingSection {
  section_id: string;
  title: string;
  /** `cr_id` vắng ⇒ bản xem trước sửa qua chat trước baseline (chưa thành CR). */
  items: { cr_id?: string; who: string }[];
}

/*
 * FLF-495 (#23b `GET …/change-requests/:crId/document-diff`) — ĐỒNG BỘ TAY, nguồn là BE `cr-document-diff.service.ts`.
 * Đề xuất của CR tô lên tài liệu: block đầy đủ của bản SAU CR (block bị xoá chèn lại đúng chỗ) kèm dấu thay đổi.
 */

export type DocChange = "unchanged" | "added" | "removed" | "modified" | "moved";

export interface DocDiffRow {
  cells: TableCell[];
  change: DocChange;
  /** Chữ từng ô trước CR khi `modified`. */
  before?: string[];
  cells_changed?: number[];
  location_id?: string;
}

export interface DocDiffItem {
  runs: InlineRun[];
  change: DocChange;
  before?: string;
  location_id?: string;
}

export interface DocDiffBlock {
  /** Bảng / danh sách vẽ theo `rows` / `items`; block khác vẽ thẳng `block`. */
  block: Block;
  change: DocChange;
  before?: string;
  location_id?: string;
  rows?: DocDiffRow[];
  items?: DocDiffItem[];
  /** Chữ từng ô tiêu đề bảng trước CR, chỉ khi hàng tiêu đề đổi. */
  header_before?: string[];
}

export interface DocDiffSection {
  id: string;
  number: string;
  heading: string;
  heading_before?: string;
  level: number;
  /** Vị trí `edit` của CR nằm ở mục này (cuộn tới mục khi vị trí không có block / dòng riêng). */
  location_ids: string[];
  /** `unchanged` = mục CR không đụng, BE trả kèm để pane hiện cả tài liệu. */
  change: "added" | "removed" | "modified" | "unchanged";
  blocks: DocDiffBlock[];
}

export interface CrDocumentDiff {
  cr_id: string;
  spine_version: number;
  change_count: number;
  sections: DocDiffSection[];
}
