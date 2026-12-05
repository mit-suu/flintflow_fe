"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import type { Flag } from "@/types/spine";
import type { CrPrefillFlag } from "../../hooks/mode1/useCrChat";
import { useMode1Labels } from "./i18n";

const SHORT = 48;
const short = (s: string): string =>
  s.length > SHORT ? `${s.slice(0, SHORT - 1)}…` : s;

/**
 * FLF-519: cờ của workspace thành chip đính kèm trong ô chat - tên ngắn (mã phần tử + loại cờ), câu đầy đủ và dòng
 * "Mục · Loại" khi mở chip. Cờ không còn trong workspace ⇒ chỉ có mã cờ.
 */
export function useFlagChip(): (
  id: string,
  flags: readonly Flag[],
  fallbackText?: string,
) => CrPrefillFlag {
  const t = useTranslations("mode1.composerChips");
  const L = useMode1Labels();
  return (id, flags, fallbackText) => {
    const f = flags.find((x) => x.id === id);
    if (!f)
      return {
        id,
        title: fallbackText ? short(fallbackText) : id,
        text: fallbackText,
      };
    const kind = L.ruleLabel(f.rule_id);
    const where =
      f.target_id || (f.section_id ? L.sectionName(f.section_id) : "");
    return {
      id,
      title: short(
        [where, kind].filter(Boolean).join(" · ") || L.humanizeText(f.message),
      ),
      text: L.humanizeText(f.message),
      meta: [
        f.section_id &&
          t("metaSection", { section: L.sectionName(f.section_id) }),
        kind && t("metaKind", { kind }),
      ]
        .filter(Boolean)
        .join(" · "),
    };
  };
}

/** Nút ✕ tròn ở góc trên phải chip: chỉ hiện khi rê chuột / focus trong chip; 24px kể cả viền để dễ bấm. */
function CornerRemove({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="absolute -top-2 -right-2 w-6 h-6 rounded-full border-2 border-surface-container-lowest bg-on-surface-muted text-surface grid place-items-center opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 hover:bg-on-surface transition-opacity cursor-pointer"
    >
      <Icon name="close" size={10} weight="bold" />
    </button>
  );
}

/** Chip cờ: bấm mở thành đoạn chữ đầy đủ (nền xám, nhãn "Từ cờ" đỏ), bấm đoạn chữ thu lại. Không có nút ⌄. */
export function FlagChip({
  flag,
  onRemove,
}: {
  flag: CrPrefillFlag;
  onRemove: () => void;
}) {
  const t = useTranslations("mode1.composerChips");
  const [open, setOpen] = useState(false);
  const canOpen = !!flag.text;
  return (
    <div className="group relative max-w-full">
      {open && canOpen ? (
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-expanded
          title={t("collapse")}
          className="flex flex-col gap-0.5 text-left rounded-control bg-surface-container px-3 py-2 text-caption text-on-surface-muted leading-relaxed hover:bg-surface-container-high cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <span className="inline-flex items-center gap-1.5 font-bold text-error">
            <Icon name="flag" size={13} />
            {t("fromFlagLabel")}
          </span>
          <span className="text-on-surface">{flag.text}</span>
          {flag.meta && <span>{flag.meta}</span>}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => canOpen && setOpen(true)}
          aria-expanded={canOpen ? false : undefined}
          title={canOpen ? t("expand") : undefined}
          className="inline-flex max-w-full items-center gap-1.5 rounded-control bg-surface-container px-3 py-1.5 text-body font-semibold text-on-surface hover:bg-surface-container-high cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          <Icon name="flag" size={14} className="text-error" />
          <span className="sr-only">{t("fromFlag")}</span>
          <span className="truncate">{flag.title}</span>
        </button>
      )}
      <CornerRemove
        label={t("removeFlag", { title: flag.title })}
        onClick={onRemove}
      />
    </div>
  );
}

/** Chip "<mục>" (bút chì + tên ngắn) khi đang gõ hướng soạn lại một đề xuất; ✕ huỷ chế độ đó. */
export function ReplyChip({
  title,
  onCancel,
}: {
  title: string;
  onCancel: () => void;
}) {
  const t = useTranslations("mode1.composerChips");
  return (
    <div className="group relative max-w-full">
      <span className="inline-flex max-w-full items-center gap-1.5 rounded-control bg-primary-soft px-3 py-1.5 text-body font-semibold text-on-surface">
        <Icon name="pencil" size={14} className="text-primary-hover" />
        <span className="sr-only">{t("replying")}</span>
        <span className="truncate">{title}</span>
      </span>
      <CornerRemove label={t("cancelReply")} onClick={onCancel} />
    </div>
  );
}

/** Dòng chip tĩnh trên bong bóng đã gửi: "Từ cờ: …" (không bấm được) - in đủ tên cờ, xuống dòng khi dài (ô chat mới rút gọn). */
export function SentFlagLine({
  titles,
  count,
}: {
  titles: string[];
  count: number;
}) {
  const t = useTranslations("mode1.composerChips");
  return (
    <span className="mb-1 flex flex-wrap gap-1.5">
      {titles.length > 0 ? (
        titles.map((title, i) => (
          <span
            key={i}
            className="inline-flex max-w-full items-start gap-1 rounded-inner bg-surface-container-lowest/70 px-2 py-0.5 text-caption font-semibold text-on-surface"
          >
            {/* Icon cờ đỏ đã nói "từ cờ" - chữ chỉ còn cho trình đọc màn hình */}
            <Icon name="flag" size={12} className="mt-0.5 shrink-0 text-error" />
            <span className="sr-only">{t("fromFlag")}</span>
            <span className="min-w-0 break-words">{title}</span>
          </span>
        ))
      ) : (
        <span className="inline-flex items-center gap-1 rounded-inner bg-surface-container-lowest/70 px-2 py-0.5 text-caption font-semibold text-on-surface">
          <Icon name="flag" size={12} className="text-error" />
          {t("fromFlags", { count })}
        </span>
      )}
    </span>
  );
}

/** Vùng đính kèm trong ô chat (trên dòng gõ). Gỡ hết chip cờ ⇒ một dòng nhắc cách gắn lại. */
export function ComposerChips({
  flags,
  onRemoveFlag,
  removedAll,
  reply,
}: {
  flags: readonly CrPrefillFlag[];
  onRemoveFlag: (id: string) => void;
  removedAll: boolean;
  reply?: { title: string; onCancel: () => void } | null;
}): ReactNode {
  const t = useTranslations("mode1.composerChips");
  if (!flags.length && !reply && !removedAll) return null;
  return (
    <div className="flex flex-col gap-1.5">
      {(flags.length > 0 || reply) && (
        <div className="flex flex-wrap gap-2 pt-1 pr-1">
          {reply && <ReplyChip title={reply.title} onCancel={reply.onCancel} />}
          {flags.map((f) => (
            <FlagChip key={f.id} flag={f} onRemove={() => onRemoveFlag(f.id)} />
          ))}
        </div>
      )}
      {removedAll && !flags.length && (
        <p className="text-caption text-on-surface-muted">{t("removedAll")}</p>
      )}
    </div>
  );
}
