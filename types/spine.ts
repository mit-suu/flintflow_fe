/**
 * Kiểu dữ liệu Spine — ĐỒNG BỘ TAY với BE `flintflow_be/src/modules/spine/spine.types.ts` (T01),
 * đối chiếu lại ở T12 theo `docs/api/pipeline-contract.md`.
 * Tên field giữ snake_case y như `srs-spine.md` §2 để path op khớp tài liệu.
 */

import type { SourceComment } from "./comment";
import type { ChangeSummary } from "./pipeline";

/** Chuỗi ISO 8601. */
export type IsoDateTime = string;

export type WorkingMode = "fast" | "coaching";

/**
 * Mức duyệt (FLF-337, business-flow §1.2): `strict` mọi bước · `fast` cuối giai đoạn · `milestones` chỉ ở mốc chốt (cổng
 * cứng). `balanced` là giá trị cũ, BE đọc như `fast`. Không bao giờ do độ tự tin của AI.
 */
export type ReviewMode = "strict" | "balanced" | "fast" | "milestones";

/** Một quyết định đã chốt trong lúc hỏi đáp — khoá chống hỏi lặp là `topic_key`. */
export interface Decision {
  id: string;
  topic_key: string;
  question: string;
  answer: string;
  step_id: string;
  at: IsoDateTime;
  /** Quyết định mới thay thế nó (user đổi ý); null ⇒ còn hiệu lực. */
  superseded_by: string | null;
}

export interface ReleaseScope {
  in: string[];
  out: string[];
}

export interface SpineProject {
  name: string;
  /** Tên hệ thống tiếng Anh in trên sơ đồ và bìa tài liệu (FLF-177); null ⇒ dùng `name`. */
  system_name: string | null;
  vision: string | null;
  goals: string[];
  type: string | null;
  domain: string | null;
  complexity: string | null;
  /** Các nền tảng, phần tử đầu là chính; `[]` = chưa chốt (FLF-237). API cũ / cache có thể còn trả chuỗi. */
  form_factor: string[];
  stakes: string | null;
  working_mode: WorkingMode | null;
  /** Mức độ dừng lại hỏi ý (FLF-208 R5, FLF-337). */
  review_mode: ReviewMode;
  /** FLF-337: section đã bấm "Chấp nhận, không hỏi lại" — bản sửa chỉ chạm chúng tự qua. Spine cũ thiếu ⇒ `[]`. */
  skip_confirm_sections?: string[];
  release_scope: ReleaseScope;
  /** Giới hạn của sản phẩm (mẫu IEEE 29148). Spine cũ vắng. */
  limitations?: string[];
  /** Cách nhóm yêu cầu chức năng lúc in (29148 §9.6); vắng hoặc `feature` ⇒ theo tính năng. */
  req_organization?: RequirementOrganization;
  /** Nhóm in khi `req_organization` là user_class / mode / stimulus; `function_ids` trỏ function có thật. */
  org_groups?: OrgGroup[];
}

export type RequirementOrganization = "feature" | "user_class" | "mode" | "stimulus";

export interface OrgGroup {
  key: string;
  label: string;
  function_ids: string[];
}

export interface Progress {
  current_phase: string | null;
  current_step: string | null;
  screen_cursor: string | null;
  screen_queue: string[];
  elicit_turns_this_phase: number;
  /** FLF-466: lần báo credit đang chờ user xác nhận (vắng ⇒ không có). */
  credit_ack_required?: { scope: "after_brief" | "screens_locked" | "screens_added"; credits: number; created_at: string; screens?: string[] } | null;
}

/** `skipped` (FLF-182): step không áp dụng cho template của project mode 1 — ẩn, không tính tiến độ. */
export type StepStatus = "pending" | "in_progress" | "accepted" | "revision_requested" | "skipped";

export interface StepState {
  /** Step id theo registry, kèm `@<screen_id>` cho vòng S-5. */
  id: string;
  status: StepStatus;
  first_seq: number | null;
  last_seq: number | null;
  accepted_at: IsoDateTime | null;
}

export interface Feature {
  id: string;
  name: string;
  order: number;
}

export type ActorKind = "human" | "system" | "time";

export interface Actor {
  id: string;
  name: string;
  kind: ActorKind;
  description: string;
}

export interface Role {
  id: string;
  name: string;
  actor_id: string | null;
}

export interface UseCase {
  id: string;
  name: string;
  actor_ids: string[];
  function_ids: string[];
  description: string;
  includes: string[];
  extends: string[];
}

export type ScreenDetailStatus = "pending" | "in_progress" | "signed_off" | "placeholder";

export interface Screen {
  id: string;
  feature_id: string;
  name: string;
  description: string;
  flow_to: string[];
  is_popup: boolean;
  tabs: string[];
  primary_function_id: string | null;
  queue_order: number | null;
  detail_status: ScreenDetailStatus;
}

export interface Permission {
  id: string;
  screen_id: string;
  role_id: string;
  action: string;
}

export interface Entity {
  id: string;
  name: string;
  description: string;
  relations: string[];
}

export type Priority = "must" | "should" | "could" | "wont";

export type ValidationKind = "business" | "format" | "required";

export interface Validation {
  id: string;
  kind: ValidationKind;
  statement: string;
}

/** `functions[]` của Spine (BE đặt tên `Function`; FE đổi tên để không che kiểu global `Function`). */
export interface SpineFunction {
  id: string;
  screen_id: string | null;
  feature_id: string;
  order: number;
  name: string;
  trigger: string;
  description: string;
  normal: string[];
  abnormal: string[];
  validations: Validation[];
  business_rule_ids: string[];
  priority: Priority | null;
}

export type NfrCategory =
  | "interface"
  | "usability"
  | "reliability"
  | "performance"
  | "security"
  | "availability"
  | "maintainability"
  | "portability"
  | "other";
export type NfrKind = "quantitative" | "descriptive";

export interface Nfr {
  id: string;
  category: NfrCategory;
  statement: string;
  kind: NfrKind;
  metric?: string;
  threshold?: string;
  priority: Priority | null;
}

export type BusinessRuleTier = "high" | "detail";

export interface BusinessRule {
  id: string;
  tier: BusinessRuleTier;
  statement: string;
  source_validation_ids: string[];
}

export interface CommonRequirement {
  id: string;
  category: string;
  statement: string;
}

export interface Message {
  id: string;
  code: string;
  text: string;
  function_ids: string[];
}

export type OtherRequirementKind = "risk" | "assumption" | "open_question" | "technical_risk";

export interface OtherRequirement {
  id: string;
  kind: OtherRequirementKind;
  statement: string;
  /** Câu bằng ngôn ngữ user (FLF-237); dữ liệu cũ không có ⇒ hiện `statement`. */
  statement_vi?: string | null;
}

export interface GlossaryTerm {
  id: string;
  term: string;
  term_native?: string;
  definition: string;
}

export interface Addendum {
  id: string;
  topic: string;
  content: string;
  content_en: string;
  target_section: string;
  captured_at: IsoDateTime;
}

/** Loại sơ đồ gốc đọc được từ ảnh của file upload (§4.13; FLF-390 thêm sequence, activity — của một function — và deployment). */
export type OriginalDiagramKind = "context" | "usecase" | "screen_flow" | "erd" | "sequence" | "activity" | "deployment";

/** Khối nguyên văn của mục riêng (FLF-182). */
export interface CustomBlock {
  kind: "paragraph" | "list_item" | "table" | "image";
  text: string;
  rows: string[][] | null;
  image_ref: string | null;
  /** Ảnh là sơ đồ gốc của người dùng (§4.13): giữ y hình, PlantUML cùng loại không in. */
  diagram?: { kind: OriginalDiagramKind; owner_id?: string | null; source_hash: string } | null;
}

/** Mục ngoài mẫu FPT của template người dùng (mode 1 v2) — render ở section `custom:<id>`. */
export interface CustomSection {
  id: string;
  heading: string;
  level: number;
  blocks: CustomBlock[];
  source: "import" | "manual";
}

export type DiagramKind = "context" | "usecase" | "screen_flow" | "erd" | "class" | "state_machine" | "sequence" | "activity" | "deployment" | "screen_layout";

/** Engine vẽ (BE FLF-339): `puml` = text PlantUML, `svg` = SVG tự dựng. */
export type DiagramFormat = "puml" | "svg";

export interface Diagram {
  id: string;
  kind: DiagramKind;
  format: DiagramFormat;
  /** Nguồn hình: text PlantUML (`format = puml`) hoặc markup SVG (`format = svg`). FE hiển thị qua file `.svg`/`.png`. */
  source: string;
  section: string;
  owner_kind: string | null;
  owner_id: string | null;
  render_status: "ok" | "error";
  error?: string;
  source_hash: string;
  rendered_at: IsoDateTime | null;
}

export type AssumptionStatus = "unconfirmed" | "confirmed" | "rejected";

export interface Assumption {
  id: string;
  path: string;
  statement: string;
  /** Bản ngôn ngữ của user (FLF-221) — hiện ở cổng duyệt/Brief; Spine cũ không có ⇒ hiện `statement`. */
  statement_vi?: string | null;
  rationale: string;
  /** Lý do bằng ngôn ngữ user (hiện "Vì sao" ở cổng duyệt); Spine cũ không có. */
  rationale_vi?: string | null;
  origin_step_id: string;
  status: AssumptionStatus;
  confirmed_at: IsoDateTime | null;
}

export type FlagLevel = "red" | "yellow";

/** 10 luật cờ đỏ tất định (`srs-spine.md` §7). */
export type RedFlagRuleId =
  | "section_empty"
  | "array_empty"
  | "dead_reference"
  | "render_error"
  | "diagram_stale"
  | "nfr_missing_number"
  | "unconfirmed_assumption"
  | "section_stale_at_baseline"
  | "section_awaiting_reaccept"
  | "screen_pending_at_baseline";

/** 6 luật cờ vàng cardinality (`srs-spine.md` §8.1). */
export type YellowFlagRuleId =
  | "orphan_actor"
  | "usecase_no_function"
  | "screen_no_function"
  | "empty_feature"
  | "role_no_actor"
  | "non_english_content";

export type FlagRuleId = RedFlagRuleId | YellowFlagRuleId;

export interface Flag {
  id: string;
  level: FlagLevel;
  /** Luật tất định; cờ vàng từ lens LLM hoặc Accept as-is có thể mang rule_id khác. */
  rule_id: FlagRuleId | (string & {});
  section_id: string;
  target_id?: string | null;
  message: string;
  remediation_step: string;
  opened_at_version: number;
  resolved_at: IsoDateTime | null;
  waived_by_user: boolean;
  waive_reason: string | null;
  waived_at_version: number | null;
  /** FLF-329 "Giữ nguyên + lý do": cờ vẫn mở, cờ đỏ vẫn chặn. Spine cũ ⇒ null / thiếu. */
  kept_reason?: string | null;
  kept_by?: string | null;
  kept_at?: IsoDateTime | null;
  /** Góc nhìn của cờ do AI review (`rule_id = "ai_review"`); cờ do Code không có. Chỉ dùng để phân loại, không hiện lên UI. */
  lens?: string | null;
  /** Câu trích đã kiểm của cờ AI nghi sai nghiệp vụ (cờ đỏ: hai phía). */
  quotes?: string[] | null;
}

/** `sections[]` chỉ lưu `asset_version`; status là hàm tính ở BE (`srs-spine.md` §5). */
export interface SectionState {
  id: string;
  asset_version: string;
}

/** Nguồn gốc baseline (FLF-171): mode 2 ký ở S-9.5 = `generated`; mode 1 import = `imported`, release = `release`. */
export type BaselineType = "generated" | "imported" | "release";

export interface Baseline {
  id: string;
  /** Mode 2: `v1.0`, `v1.1`… Mode 1: `0.1`, `1.0`… Mức `-conditional` đã bỏ (BR-04: cờ đỏ không waive được). */
  version: string;
  type: BaselineType;
  /** Mode 1: version tài liệu baseline chụp; mode 2 luôn `null`. */
  doc_version: string | null;
  at: IsoDateTime;
  snapshot_ref: string;
  checked_at_version: number;
  waived_count: number;
}

export type BaselineSubmissionStatus = "pending" | "rejected";

/**
 * Lượt nộp baseline đang chờ Lead quyết (UC-45) hoặc vừa bị từ chối (UC-46). `null` = chưa ai nộp —
 * Lead tự duyệt đi thẳng từ trạng thái này. Đọc từ `GET /spine`, không có endpoint riêng.
 */
export interface BaselineSubmission {
  status: BaselineSubmissionStatus;
  submitted_by: string;
  submitted_at: IsoDateTime;
  /** `spine_version` lúc nộp — Lead biết tài liệu có đổi sau khi nộp hay không. */
  spine_version: number;
  decided_by: string | null;
  decided_at: IsoDateTime | null;
  /** Lý do từ chối; `null` khi đang chờ duyệt. */
  reason: string | null;
  /** `CM-nnn` Lead ghim kèm lần từ chối — phải kết luận hết mới gửi lại được (UC-47). */
  rejection_comment_ids: string[];
}

/** Loại op (`op.types.ts` của T08) và `revert` do engine ghi lại. */
export type OpKind = "set" | "add" | "remove" | "renumber" | "clone" | "migrate" | "revert";

/** Một dòng lịch sử ghi — BE lưu ở collection riêng, đọc qua `GET /projects/:id/changes`. */
export interface Change {
  projectId: string;
  seq: number;
  txn: string;
  op: OpKind | (string & {});
  path: string;
  before: unknown;
  value: unknown;
  reason: string | null;
  at: IsoDateTime;
  by: string;
  step_id: string | null;
  /** `GET /changes`: comment được lượt thay đổi này sửa (`null` nếu không có); chỗ khác không gửi. */
  source_comment?: SourceComment | null;
}

export type UsageState = "reserved" | "deducted" | "refunded";

/** Một lượt gọi model — BE lưu ở collection `usages`. */
export interface Usage {
  projectId: string;
  userId: string;
  step_id: string;
  call_kind: string;
  attempt: number;
  tokens_in: number;
  tokens_out: number;
  cost: number;
  state: UsageState;
  expires_at: IsoDateTime;
  logId: string | null;
}

/**
 * `GET /projects/:id/spine` — `SpineRecord` của BE. `changes[]`, `usage[]`, snapshot baseline và
 * `sessions[]` (cờ `is_pipeline` của chat session) nằm ngoài document này.
 */
export interface Spine {
  projectId: string;
  spine_version: number;
  project: SpineProject;
  progress: Progress;
  steps: StepState[];
  features: Feature[];
  actors: Actor[];
  roles: Role[];
  use_cases: UseCase[];
  screens: Screen[];
  permissions: Permission[];
  entities: Entity[];
  functions: SpineFunction[];
  nfrs: Nfr[];
  business_rules: BusinessRule[];
  common_requirements: CommonRequirement[];
  messages: Message[];
  other_requirements: OtherRequirement[];
  glossary: GlossaryTerm[];
  addendum: Addendum[];
  custom_sections: CustomSection[];
  diagrams: Diagram[];
  assumptions: Assumption[];
  /** Sổ quyết định đã chốt (R4) — nguồn chống hỏi lặp. */
  decisions: Decision[];
  flags: Flag[];
  sections: SectionState[];
  baselines: Baseline[];
  /** Lượt nộp baseline đang chờ Lead quyết hoặc vừa bị từ chối. Spine cũ ⇒ `null`. */
  baseline_submission: BaselineSubmission | null;
}

/** UC-93 `GET /projects/:id/change-turns`: một lượt thay đổi trước baseline đầu tiên (BE gom từ log change). */
export interface ChangeTurn {
  turn_id: string;
  kind: "step" | "edit" | "undo" | "system" | "cr";
  /** Lượt máy sau khi đọc file: AI rà soát lúc nhập file. */
  import_review: boolean;
  step_id: string | null;
  phase: string | null;
  /** Màn của vòng đặc tả màn hình (`S07`, `nonscreen`). */
  loop_key: string | null;
  started_at: IsoDateTime;
  at: IsoDateTime;
  by: string | null;
  by_name: string | null;
  cr_id: string | null;
  txns: string[];
  sections: string[];
  counts: { added: number; changed: number; removed: number };
  summary: ChangeSummary[];
  undone: boolean;
}

export interface ChangeTurnsResult {
  turns: ChangeTurn[];
  /** Lúc đọc xong file tải lên; `null` khi dự án không nhập file. */
  import_seed_at: IsoDateTime | null;
  sections_since_import: string[];
}

/** `GET /projects/:id/change-turns/:turnId/changes`: change ròng của một lượt. */
export interface NetChange {
  seq: number;
  op: OpKind | (string & {});
  path: string;
  before: unknown;
  value: unknown;
  at: IsoDateTime;
}
