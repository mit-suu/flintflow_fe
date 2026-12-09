import type { Flag } from "@/types/flags";
import { isOpenFlag } from "@/types/flags";
import type { PendingItem } from "@/types/pending-queue";
import type { Spine } from "@/types/spine";
import type { Locale } from "@/lib/i18n";
import { assumptionText } from "../brief-labels";
import { isAiRedFlag, readableMessage } from "../flag-rules";
import { CHOICES, GUIDANCE_CHOICES, GUIDANCE_CHOICES_AFTER_BASELINE, GUIDANCE_TARGET_PREFIX, choicesFor, type ChoiceDef, type ChoiceTarget } from "./resolve-queue-actions";

/** Translator của namespace `workspace.resolveQueue` dạng lỏng (key động theo loại việc / lựa chọn). */
export type ResolveQueueT = (key: string, values?: Record<string, string | number>) => string;

/** Một việc đã dựng chữ từ Spine + cờ đã tải. BE chỉ trả danh tính, không trả chữ. */
export interface ItemView extends ChoiceTarget {
  key: string;
  item: PendingItem;
  kindLabel: string;
  /** Câu cần quyết. */
  question: string;
  /** Nội dung ngắn nói việc này về cái gì - dùng cho dòng chat sau khi quyết. */
  subject: string;
  /** Câu trích từ Spine (giả định, nội dung ghi chú, mô tả màn, các lưu ý của nhóm). */
  quoteLines: string[];
  /** Dòng phụ nhỏ hơn câu trích (lý do của giả định). */
  detail: string | null;
  sectionId: string | null;
  sectionName: string | null;
  /** Nhóm đã bấm "sửa cả nhóm trong chat" mà vẫn còn lưu ý. */
  leftAfterChat: boolean;
  choices: ChoiceDef[];
  /** Chế độ 1: từng cờ của nhóm (thẻ cho chọn / bỏ chọn từng cờ); chế độ khác ⇒ `[]`. */
  flagList: { id: string; message: string }[];
}

export interface ViewContext {
  spine: Spine;
  flags: readonly Flag[];
  locale: Locale;
  t: ResolveQueueT;
  sectionName: (sectionId: string) => string | undefined;
  /** Nhóm cờ vàng đã gửi sang chat sửa trong phiên này. */
  editedGroups: ReadonlySet<string>;
  /** Chế độ 1 (FLF-445): cờ đỏ / nhóm cờ vàng thành thẻ nhóm cờ, sửa qua change request. */
  mode1?: boolean;
  /** Tên luật cờ đọc được (`workspace.flagRules`); không có ⇒ `null`. */
  ruleTitle?: (ruleId: string) => string | null;
}

/** Thẻ nhóm cờ ở chế độ 1: tên nhóm (luật + mục), danh sách cờ để chọn, câu từng cờ làm mô tả CR. */
const mode1FlagView = (base: Omit<ItemView, "subject" | "question" | "quoteLines" | "choices" | "flagList" | "entityId">, group: Flag[], ctx: ViewContext): ItemView => {
  const { t } = ctx;
  const flagList = group.map((f) => ({ id: f.id, message: readableMessage(f.message, f.section_id, ctx.sectionName(f.section_id)) }));
  const rules = new Set(group.map((f) => f.rule_id));
  const rule = (rules.size === 1 && ctx.ruleTitle?.(group[0].rule_id)) || shortText(flagList[0].message, 60);
  const title = base.sectionName ? t("mode1.groupTitle", { rule, section: base.sectionName }) : rule;
  return {
    ...base,
    entityId: base.key,
    kindLabel: t(`mode1.kind.${base.kind}`),
    title,
    subject: title,
    question: t("mode1.question", { count: group.length }),
    quoteLines: [],
    flagIds: flagList.map((f) => f.id),
    flagMessages: Object.fromEntries(flagList.map((f) => [f.id, f.message])),
    prefill: title,
    flagList,
    choices: choicesFor(base.kind, true, base.kind === "flag_red" && group.every(isAiRedFlag)),
  };
};

const MAX_GROUP_LINES = 3;

/** `null` khi phần tử mà việc trỏ tới không còn trong Spine / cờ đã tải (lệch phiên bản) ⇒ bỏ khỏi dãy, không dựng thẻ rỗng. */
export function buildItemView(item: PendingItem, ctx: ViewContext): ItemView | null {
  const { spine, flags, locale, t } = ctx;
  const sectionId = item.section_id;
  const sectionName = sectionId ? (ctx.sectionName(sectionId) ?? null) : null;
  const base = {
    key: item.key,
    item,
    kind: item.kind,
    kindLabel: t(`kind.${item.kind}`),
    sectionId,
    sectionName,
    leftAfterChat: false,
    detail: null as string | null,
    flagIds: [] as string[],
    prefill: "",
    flagList: [] as ItemView["flagList"],
  };
  const choices = CHOICES[item.kind];

  // Cờ Cần xem của đoạn nghi chữ hướng dẫn của mẫu (BE tách mỗi đoạn một việc): hai nút Xoá đoạn này / Giữ nguyên
  if (item.kind === "flag_yellow_group") {
    const ids = item.refs.flag_ids ?? [];
    const f = ids.length === 1 ? flags.find((x) => x.id === ids[0]) : undefined;
    if (f?.target_id?.startsWith(GUIDANCE_TARGET_PREFIX)) {
      if (!isOpenFlag(f)) return null;
      const issue = readableMessage(f.message, f.section_id, ctx.sectionName(f.section_id));
      const excerpt = /đoạn "(.+)" trong mục/.exec(f.message)?.[1] ?? issue;
      return {
        ...base,
        entityId: f.id,
        kindLabel: t("guidance.kind"),
        subject: issue,
        flagIds: [f.id],
        question: t("guidance.question"),
        quoteLines: [excerpt],
        detail: null,
        // Đã có bản gốc: nút Xoá nói thêm là ghi vào bản nháp như một thay đổi hệ thống, Lead thấy trong gói duyệt
        choices: spine.baselines.length > 0 ? GUIDANCE_CHOICES_AFTER_BASELINE : GUIDANCE_CHOICES,
      };
    }
  }

  if (ctx.mode1 && (item.kind === "flag_red" || item.kind === "flag_yellow_group")) {
    const group = (item.refs.flag_ids ?? []).map((id) => flags.find((f) => f.id === id)).filter((f): f is Flag => f !== undefined && isOpenFlag(f));
    return group.length === 0 ? null : mode1FlagView(base, group, ctx);
  }

  switch (item.kind) {
    case "assumption": {
      const a = spine.assumptions.find((x) => x.id === item.refs.assumption_id);
      if (!a) return null;
      const why = (locale === "vi" && a.rationale_vi) || a.rationale || a.rationale_vi || null;
      return { ...base, entityId: a.id, subject: assumptionText(a, locale), question: t("question.assumption"), quoteLines: [assumptionText(a, locale)], detail: why, choices };
    }
    case "brief_note": {
      const n = spine.addendum.find((x) => x.id === item.refs.addendum_id);
      if (!n) return null;
      return { ...base, entityId: n.id, subject: n.content, question: t("question.brief_note"), quoteLines: [n.content], choices };
    }
    case "screen": {
      const s = spine.screens.find((x) => x.id === item.refs.screen_id);
      if (!s) return null;
      return {
        ...base,
        entityId: s.id,
        subject: s.name,
        question: t("question.screen", { name: s.name }),
        quoteLines: s.description ? [s.description] : [],
        choices,
      };
    }
    case "flag_red": {
      const f = flags.find((x) => x.id === item.refs.flag_ids?.[0]);
      if (!f) return null;
      const issue = readableMessage(f.message, f.section_id, ctx.sectionName(f.section_id));
      return {
        ...base,
        entityId: f.id,
        subject: issue,
        flagIds: [f.id],
        question: issue,
        quoteLines: [],
        prefill: t("prefill.flag", { label: sectionName ?? ctx.sectionName(f.section_id) ?? "", issue }),
        choices,
      };
    }
    case "flag_yellow_group": {
      const group = (item.refs.flag_ids ?? []).map((id) => flags.find((f) => f.id === id)).filter((f): f is Flag => f !== undefined && isOpenFlag(f));
      if (group.length === 0) return null;
      const messages = group.map((f) => readableMessage(f.message, f.section_id, ctx.sectionName(f.section_id)));
      const leftAfterChat = ctx.editedGroups.has(item.key);
      return {
        ...base,
        entityId: item.key,
        subject: messages[0],
        flagIds: group.map((f) => f.id),
        question: leftAfterChat ? t("question.groupLeft", { count: group.length }) : t("question.group", { count: group.length }),
        quoteLines: messages.slice(0, MAX_GROUP_LINES).concat(messages.length > MAX_GROUP_LINES ? [t("moreLines", { count: messages.length - MAX_GROUP_LINES })] : []),
        prefill: t("prefill.group", { issues: messages.join("; ") }),
        leftAfterChat,
        // Đã nhờ AI sửa cả nhóm mà còn sót ⇒ không mời AI sửa lại (tốn credit lần nữa), chỉ còn bỏ qua
        choices: leftAfterChat ? choices.filter((c) => !c.handoff) : choices,
      };
    }
  }
}

/** Khoá một nhóm tách: id cờ đã xếp, nối bằng dấu phẩy (id cờ không có dấu phẩy). */
export const splitKey = (flagIds: readonly string[]): string => [...flagIds].sort().join(",");

/**
 * Chế độ 1 (FLF-445): nhóm cờ người dùng đã tách (trước khi tạo CR) thành việc riêng, đứng ngay sau phần còn lại của nhóm
 * gốc. Nhóm tách chỉ giữ cờ còn trong nhóm gốc; tách hết cờ của nhóm thì nhóm gốc không còn mục riêng.
 */
export const applySplits = (items: readonly PendingItem[], splits: ReadonlySet<string>): PendingItem[] => {
  if (splits.size === 0) return [...items];
  const groups = [...splits].map((key) => key.split(","));
  return items.flatMap((item) => {
    const ids = item.refs.flag_ids ?? [];
    if (item.kind !== "flag_yellow_group" || ids.length < 2) return [item];
    const taken = new Set<string>();
    const parts: string[][] = [];
    for (const group of groups) {
      const part = group.filter((id) => ids.includes(id) && !taken.has(id));
      if (part.length === 0 || part.length === ids.length) continue;
      part.forEach((id) => taken.add(id));
      parts.push(part);
    }
    if (parts.length === 0) return [item];
    const rest = ids.filter((id) => !taken.has(id));
    const piece = (part: string[]): PendingItem => ({ ...item, key: `${item.key}~${splitKey(part)}`, refs: { ...item.refs, flag_ids: part } });
    return [...(rest.length ? [{ ...item, refs: { ...item.refs, flag_ids: rest } }] : []), ...parts.map(piece)];
  });
};

/** Bỏ nhóm tách không còn cờ nào trong hàng (cờ đã đóng / đã vào CR); không đổi gì thì trả lại chính tập vào. */
export const pruneSplits = (splits: ReadonlySet<string>, items: readonly PendingItem[]): ReadonlySet<string> => {
  const alive = new Set(items.flatMap((item) => item.refs.flag_ids ?? []));
  const kept = [...splits].filter((key) => key.split(",").some((id) => alive.has(id)));
  return kept.length === splits.size ? splits : new Set(kept);
};

/** Thêm một nhóm tách: các cờ đó rời mọi nhóm tách cũ (một cờ chỉ thuộc một nhóm). */
export const addSplit = (splits: ReadonlySet<string>, flagIds: readonly string[]): Set<string> => {
  const moving = new Set(flagIds);
  const next = new Set<string>();
  for (const key of splits) {
    const left = key.split(",").filter((id) => !moving.has(id));
    if (left.length) next.add(splitKey(left));
  }
  next.add(splitKey(flagIds));
  return next;
};

/** Rút gọn câu trích cho dòng chat. */
export const shortText = (text: string, max = 80): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}...` : flat;
};
