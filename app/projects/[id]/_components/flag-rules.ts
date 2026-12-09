import type { Flag, FlagRuleId } from "@/types/flags";

/**
 * Luật cờ có tên nhóm dễ hiểu (`messages → workspace.flagRules`) — thay mã luật (`unconfirmed_assumption`) trên giao diện.
 * Khoá theo `FlagRuleId` (TS báo thiếu khi type thêm luật) cộng các luật BE đang phát mà type chưa liệt kê.
 * Luật lạ (BE thêm sau) ⇒ `flagGroupTitle` trả null, panel rơi về câu `message` của chính cờ.
 */
const EXTRA_RULES = [
  // BE phát nhưng type FE chưa liệt kê
  "derived_from_changed_assumption",
  "screen_placeholder",
  "orphan_screen_at_baseline",
  // FLF-428: màn có trong luồng mà chưa tác nhân nào dùng (tách khỏi orphan_screen)
  "screen_no_actor",
  "system_name_missing",
  "actor_name_shape",
  // Mode 1 §4.13: hình người dùng vẽ sẵn không còn khớp dữ liệu — mở CR để thay bằng sơ đồ vẽ lại
  "original_diagram_stale",
  // Ảnh use case gốc chưa vẽ đủ use case của mô tả — nhắc, FlintFlow không tự vẽ thêm
  "original_diagram_incomplete",
  "function_without_uc",
  "usecase_floating",
  "usecase_relation_invalid",
  "usecase_auth_relation",
  "goal_not_covered",
  // FLF-509: S-9.3 phân tích kiểu BA
  "feature_no_goal",
  "goal_no_kpi",
  "domain_gap",
  "accepted_as_is",
  // FLF-278 trên FLF-335/336 — chế độ 3 (mẫu bắt buộc): mục FlintFlow mẫu không có / mục của mẫu còn trống
  "template_section_absent",
  "template_section_empty",
  // FLF-395: sau khi đổi mẫu — tham chiếu số mục theo đánh số cũ (vàng); mục của mẫu mới chưa viết dùng chung template_section_empty
  "section_reference_after_migration",
  // Luật Code mới: tên trùng, từ mơ hồ, thiếu nguồn, thiếu loại nội dung chuẩn, thiếu mục của mẫu chuẩn
  "duplicate_name",
  "vague_wording",
  "source_missing",
  "content_type_missing",
  "standard_section_missing",
  // 29148 5.2.7: luật câu chữ, vàng và bỏ qua được
  "loophole",
  "absolute_claim",
  "tbd_left",
  "must_not_shall",
  "compound_requirement",
  "statement_stale",
  // Code đỏ: tác nhân của use case không có quyền trên màn nào của use case đó
  "usecase_actor_no_permission",
] as const;

export type FlagRuleTitleKey = FlagRuleId | (typeof EXTRA_RULES)[number];

const HAS_TITLE: Record<FlagRuleId, true> = {
  section_empty: true,
  array_empty: true,
  dead_reference: true,
  render_error: true,
  diagram_stale: true,
  nfr_missing_number: true,
  unconfirmed_assumption: true,
  section_stale_at_baseline: true,
  section_awaiting_reaccept: true,
  screen_pending_at_baseline: true,
  orphan_actor: true,
  usecase_no_function: true,
  screen_no_function: true,
  empty_feature: true,
  role_no_actor: true,
  non_english_content: true,
};

const isTitledRule = (ruleId: string): ruleId is FlagRuleTitleKey =>
  ruleId in HAS_TITLE || (EXTRA_RULES as readonly string[]).includes(ruleId);

/** `t` = `useTranslations("workspace.flagRules")`. */
export const flagGroupTitle = (ruleId: string, t: (key: FlagRuleTitleKey) => string): string | null =>
  isTitledRule(ruleId) ? t(ruleId) : null;

/**
 * Luật mà câu của BE chỉ nhắc lại "mục X có vấn đề" (`Section bắt buộc fixed:3.1.2 chưa có dữ liệu`) — tên nhóm đã
 * nói vấn đề là gì, nên mỗi dòng chỉ cần tên mục.
 */
const SECTION_LEVEL_RULES = new Set(["section_empty", "section_stale_at_baseline", "section_awaiting_reaccept"]);
export const isSectionLevelRule = (ruleId: string): boolean => SECTION_LEVEL_RULES.has(ruleId);

/** Câu của BE có thể chứa mã mục nội bộ (`fixed:3.1.2`) — thay bằng tên mục đọc được. */
export const readableMessage = (message: string, sectionId: string, sectionLabel: string | undefined): string =>
  sectionLabel ? message.split(sectionId).join(sectionLabel) : message;

// ─── gom theo việc người dùng phải làm (không theo luật) ─────────────

export type IssueAction = "confirm" | "run_step" | "fill" | "link" | "actor" | "reaccept" | "redraw" | "fix";

const ACTION_OF_RULE: Record<string, IssueAction> = {
  unconfirmed_assumption: "confirm",
  section_empty: "run_step",
  array_empty: "run_step",
  screen_pending_at_baseline: "run_step",
  usecase_no_function: "run_step",
  screen_no_function: "run_step",
  empty_feature: "run_step",
  orphan_screen_at_baseline: "run_step",
  // FLF-428: màn chưa có tác nhân — việc phải làm là thêm phân quyền (sửa qua chat), không chờ bước nào
  screen_no_actor: "actor",
  section_awaiting_reaccept: "reaccept",
  section_stale_at_baseline: "reaccept",
  diagram_stale: "redraw",
  render_error: "redraw",
};

/** Luật chưa xếp ⇒ "fix" (nội dung có chỗ chưa đúng, sửa ở bước gốc hoặc bằng lệnh sửa trong chat). */
export const actionOf = (ruleId: string): IssueAction => ACTION_OF_RULE[ruleId] ?? "fix";

/** Luật "phần tử chưa gắn chức năng" (màn, use case, tính năng) — việc phải làm là gắn / thêm chức năng, không phải điền mục. */
const LINK_RULES: ReadonlySet<string> = new Set(["screen_no_function", "usecase_no_function", "empty_feature", "orphan_screen_at_baseline"]);

/**
 * FLF-248: "sẽ điền ở bước sau" chỉ đúng khi bước sở hữu CHƯA chốt. Bước đã chốt mà mục vẫn rỗng thì không
 * còn bước nào điền nữa — BE vẫn coi cờ đỏ đó chặn ký baseline, nên panel phải đếm và cho đường xử lý.
 */
export const actionOfFlag = (flag: Pick<Flag, "rule_id" | "remediation_step"> & Partial<Pick<Flag, "section_id">>, acceptedSteps?: ReadonlySet<string>): IssueAction => {
  const action = actionOf(flag.rule_id);
  if (action !== "run_step" || !acceptedSteps?.has(flag.remediation_step)) return action;
  // FLF-428: màn mồ côi vì chưa có tác nhân (BE đặt mục §3.1.3 Screen Authorization) ⇒ nhóm "Chưa gắn tác nhân"
  if (flag.rule_id === "orphan_screen_at_baseline" && flag.section_id === "fixed:3.1.3") return "actor";
  // FLF-411 U2-3: màn / use case / tính năng chưa gắn chức năng không phải "mục bắt buộc còn trống" — nhóm riêng
  return LINK_RULES.has(flag.rule_id) ? "link" : "fill";
};


/** Thứ tự hiện các nhóm. Tiêu đề + câu giải thích của mỗi nhóm: `workspace.flags.action.<action>`. */
export const ACTION_ORDER: readonly IssueAction[] = ["confirm", "fix", "fill", "link", "actor", "reaccept", "redraw", "run_step"];

export interface ActionGroup {
  action: IssueAction;
  flags: Flag[];
}

/** Gom cờ theo việc phải làm, theo `ACTION_ORDER`; bỏ nhóm rỗng. */
export const groupByAction = (flags: readonly Flag[], acceptedSteps?: ReadonlySet<string>): ActionGroup[] =>
  ACTION_ORDER.map((action) => ({ action, flags: flags.filter((f) => actionOfFlag(f, acceptedSteps) === action) })).filter(
    (g) => g.flags.length > 0
  );

export interface IssueCounts {
  /** Vấn đề thật phải xử lý trước khi chốt bản: cờ đỏ (trừ "sẽ điền ở bước sau"). */
  blocking: number;
  /** Gợi ý nên xem: cờ vàng (trừ "sẽ điền ở bước sau") + mục cần viết lại (BE hạ "Cần xem lại" xuống vàng, không chặn). */
  suggestions: number;
  /** Số mục còn trống vì bước viết ra nó chưa chạy — không phải lỗi, không tính vào hai số trên. */
  later: number;
}

// FLF-329 (BR-04): cờ đỏ đã waive / giữ nguyên vẫn mở, vẫn chặn
const isOpenFlag = (f: Flag) => !f.resolved_at && (f.level === "red" || !f.waived_by_user);

// ─── cờ đỏ do AI + cờ nghi sai nghiệp vụ (cùng luật với BE `flag-blocking.ts`; fixture dùng chung) ─────────────

/** `rule_id` của mọi cờ do AI review đặt. */
const AI_REVIEW_RULE = "ai_review";

const CONFLICT_LENSES: ReadonlySet<string> = new Set([
  "decision_conflict",
  "assumption_conflict",
  "requirement_conflict",
  "fr_nfr_conflict",
  "source_conflict",
]);

const SUSPECTED_BUSINESS_LENSES: ReadonlySet<string> = new Set([...CONFLICT_LENSES, "security_risk"]);

type FlagLike = Pick<Flag, "level" | "rule_id" | "resolved_at"> & { kept_reason?: string | null; lens?: string | null };

/** Cờ đỏ do AI (mâu thuẫn nghiệp vụ, trích được hai phía). */
export const isAiRedFlag = (f: Pick<Flag, "level" | "rule_id">): boolean => f.rule_id === AI_REVIEW_RULE && f.level === "red";

/** Cờ đang chặn: mở, đỏ, và không phải cờ đỏ do AI đã Giữ nguyên kèm lý do. Cờ đỏ do Code giữ nguyên hay waive đều vẫn chặn. */
export const isBlockingFlag = (f: FlagLike): boolean =>
  f.level === "red" && !f.resolved_at && !(isAiRedFlag(f) && !!f.kept_reason);

/** Cờ đỏ do AI còn mở đã Giữ nguyên kèm lý do: hết chặn, Lead thấy lý do khi duyệt. */
export const isKeptAiRedFlag = (f: FlagLike): boolean => isAiRedFlag(f) && !f.resolved_at && !!f.kept_reason;

/** Cờ vàng do AI nghi sai nghiệp vụ còn mở: Lead xác nhận từng cờ trước khi duyệt. */
export const isSuspectedBusinessFlag = (f: FlagLike): boolean =>
  f.rule_id === AI_REVIEW_RULE && f.level === "yellow" && !f.resolved_at && !!f.lens && SUSPECTED_BUSINESS_LENSES.has(f.lens);

/**
 * Đếm cho chip trạng thái, câu tóm tắt và số trên tab — cùng một định nghĩa ở mọi chỗ. `acceptedSteps`: các bước
 * đã chốt (xem `actionOfFlag`); thiếu thì mọi cờ "rỗng" coi như còn chờ bước sau.
 */
export const issueCounts = (flags: readonly Flag[], outdated = 0, acceptedSteps?: ReadonlySet<string>): IssueCounts => {
  const open = flags.filter(isOpenFlag);
  const isLater = (f: Flag) => actionOfFlag(f, acceptedSteps) === "run_step";
  const now = open.filter((f) => !isLater(f));
  return {
    blocking: now.filter(isBlockingFlag).length,
    suggestions: now.filter((f) => f.level === "yellow" || isKeptAiRedFlag(f)).length + outdated,
    later: new Set(open.filter(isLater).map((f) => f.section_id)).size,
  };
};

/** Lý do bỏ qua một cờ phải dài ít nhất chừng này ký tự (in kèm trong tài liệu). */
export const WAIVE_REASON_MIN_LENGTH = 20;

/** Cờ mà việc cần làm là vẽ lại sơ đồ, không phải sửa nội dung. */
export const isRedrawable = (flag: Flag): boolean => flag.rule_id === "diagram_stale" || flag.rule_id === "render_error";

/**
 * Kết quả của một lượt "Vẽ lại" (một hay nhiều cờ): panel dựng thông báo từ đây, không tự đoán.
 * `failed`: cờ có sơ đồ không vẽ lại được (hoặc không tìm thấy sơ đồ); `stillBroken`: cờ vẫn mở sau khi vẽ xong,
 * lấy từ lượt tính lại cờ; `flagsCheckFailed`: vẽ xong nhưng tính lại cờ lỗi ⇒ không biết còn lỗi hay không.
 */
export interface RedrawReport {
  failed: Flag[];
  stillBroken: Flag[];
  flagsCheckFailed: boolean;
  /** Câu lỗi đầu tiên của lượt vẽ (nếu có), đã chuyển sang tiếng người. */
  error?: string;
}
