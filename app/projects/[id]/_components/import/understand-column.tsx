"use client";

import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { SECTION_BINS, type SectionBinKey } from "@/lib/section-bins";
import type { SpecialTarget } from "./doc-tree";
import { EASE_OUT } from "./use-absorb-scan";

export type DropTarget = SectionBinKey | SpecialTarget;

export interface BinTotals {
  total: number;
  present: number;
}

export interface KindOption {
  id: string;
  label: string;
  sub: boolean;
}

interface UnderstandColumnProps {
  totals: Partial<Record<SectionBinKey, BinTotals>>;
  /** Số đang hiện của nhóm (đang quét = số mảnh đã vào). */
  countIn: (bin: SectionBinKey) => number;
  playing: boolean;
  reduceMotion: boolean;
  onSkip: () => void;
  onReplay: () => void;
  activeBin: SectionBinKey | null;
  pinnedBin: SectionBinKey | null;
  /** Nhóm của dòng đang rê bên trái. */
  hintBin: SectionBinKey | null;
  /** `scroll`: focus bàn phím ⇒ cuộn trang tới nhóm; rê chuột chỉ làm sáng, không cuộn. */
  onFocusBin: (bin: SectionBinKey | null, scroll?: boolean) => void;
  onPinBin: (bin: SectionBinKey) => void;
  chipRef: (bin: SectionBinKey, el: HTMLElement | null) => void;
  /** Đang kéo: `null` = không kéo; `kinds = false` ⇒ nhóm chỉ sáng lên, không mở loại con. */
  drag: { kinds: boolean } | null;
  over: { target: DropTarget; kind: string | null } | null;
  kindsOf: (bin: SectionBinKey) => KindOption[];
  onDragOver: (target: DropTarget, kind: string | null) => void;
  onDrop: (target: DropTarget, kind: string | null) => void;
}

/**
 * Cột phải "What FlintFlow understands": các nhóm nội dung FlintFlow nắm, số mục, vạch đầy dần; cả cột dính khi cuộn. Rê nhóm ⇒
 * làm sáng mục của nhóm; focus bàn phím ⇒ trang trái cuộn tới mục của nhóm; bấm ⇒ ghim lọc. Lúc kéo, mỗi nhóm là chỗ thả (rê vào mở bảng loại con), thêm hai ô Ngoài phạm
 * vi và Giữ nguyên không đọc.
 */
export default function UnderstandColumn({ totals, countIn, playing, reduceMotion, onSkip, onReplay, activeBin, pinnedBin, hintBin, onFocusBin, onPinBin, chipRef, drag, over, kindsOf, onDragOver, onDrop }: UnderstandColumnProps) {
  const t = useTranslations("workspace.import.absorb");
  const tt = useTranslations("workspace.import.tree");
  const bins = SECTION_BINS.filter((b) => b.key !== "verbatim" || (totals.verbatim?.total ?? 0) > 0);

  const dropProps = (target: DropTarget) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      const kind = (e.target as HTMLElement).closest<HTMLElement>("[data-kind]")?.dataset.kind ?? null;
      if (over?.target !== target || over.kind !== kind) onDragOver(target, kind);
    },
    onDrop: (e: React.DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      onDrop(target, (e.target as HTMLElement).closest<HTMLElement>("[data-kind]")?.dataset.kind ?? null);
    },
  });

  return (
    // Cột dính cao hơn khung nhìn thì phần cuối bị khuất mãi (dính theo mép trên): giới hạn cao = khung cuộn của trang (100dvh trừ
    // header 58px và lề trên / dưới 16px) rồi cho cột tự cuộn bên trong.
    <section aria-label={t("storeLabel")} className="ff-scroll flex min-w-0 flex-col gap-2 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-90px)] lg:self-start lg:overflow-y-auto">
      <div className="flex min-h-6 items-center justify-between gap-2">
        <h3 className="text-body font-bold text-on-surface-medium">{t("storeLabel")}</h3>
        {playing ? (
          <button type="button" onClick={onSkip} className="cursor-pointer text-caption font-bold text-primary hover:underline">
            {t("skip")}
          </button>
        ) : (
          !reduceMotion && (
            <button type="button" onClick={onReplay} className="inline-flex cursor-pointer items-center gap-1 text-caption font-bold text-primary hover:underline">
              <Icon name="play" size={12} />
              {t("replay")}
            </button>
          )
        )}
      </div>
      <ul className="flex flex-col gap-0.5 rounded-card bg-surface-container p-1.5">
        {bins.map((b) => {
          const total = totals[b.key]?.total ?? 0;
          const present = totals[b.key]?.present ?? 0;
          const count = countIn(b.key);
          const missing = total > 0 && b.key !== "verbatim" && present === 0;
          const empty = total === 0;
          const active = activeBin === b.key;
          const kinds = drag ? kindsOf(b.key) : [];
          const droppable = !!drag && kinds.length > 0;
          const isOver = droppable && over?.target === b.key;
          const caption = empty ? t("binEmpty") : b.key === "verbatim" ? t("binVerbatim", { count: total }) : missing ? t("binMissing", { count: total }) : t("binCount", { count: total });
          const fill = total === 0 ? 0 : count / total;
          const tone = empty ? "muted" : missing ? "gold" : "primary";
          return (
            <li key={b.key} className="relative" {...(droppable ? dropProps(b.key) : {})}>
              <button
                type="button"
                aria-pressed={pinnedBin === b.key}
                aria-label={`${t(`bins.${b.key}`)}: ${caption}`}
                disabled={empty && !drag}
                onMouseEnter={() => onFocusBin(b.key)}
                onMouseLeave={() => onFocusBin(null)}
                onFocus={(e) => onFocusBin(b.key, e.currentTarget.matches(":focus-visible"))}
                onBlur={() => onFocusBin(null)}
                onClick={() => !drag && onPinBin(b.key)}
                className={`flex min-h-[52px] w-full cursor-pointer items-center gap-3 rounded-control px-2.5 py-2 text-left transition-[background-color,box-shadow] duration-200 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-default ${
                  isOver
                    ? "bg-primary-fixed"
                    : drag
                      ? droppable
                        ? "bg-surface-container-lowest"
                        : "opacity-50"
                      : active
                        ? "bg-surface-container-lowest shadow-[0_1px_3px_rgba(30,25,60,0.1)]"
                        : hintBin === b.key
                          ? "bg-primary-soft"
                          : empty
                            ? ""
                            : "hover:bg-surface-container-high"
                }`}
              >
                <span ref={(node) => chipRef(b.key, node)} className="relative h-8 w-8 shrink-0">
                  {/* Gợn khi một mảnh vừa rơi vào */}
                  {playing && count > 0 && (
                    <motion.span
                      key={`ripple-${count}`}
                      aria-hidden
                      className={`absolute inset-0 rounded-inner ${tone === "gold" ? "bg-accent-gold" : "bg-primary"}`}
                      initial={{ scale: 1, opacity: 0.35 }}
                      animate={{ scale: 1.9, opacity: 0 }}
                      transition={{ duration: 0.5, ease: EASE_OUT }}
                    />
                  )}
                  <motion.span
                    key={`chip-${playing ? count : "rest"}`}
                    initial={playing && count > 0 ? { scale: 1.18 } : false}
                    animate={{ scale: 1 }}
                    transition={{ type: "spring", stiffness: 480, damping: 16 }}
                    className={`relative flex h-8 w-8 items-center justify-center rounded-inner transition-colors duration-200 ${
                      active && tone === "primary"
                        ? "bg-primary text-on-primary"
                        : tone === "gold"
                          ? "bg-accent-gold-soft text-accent-gold-text"
                          : tone === "muted"
                            ? "bg-surface-container-high text-on-surface-muted"
                            : "bg-primary-soft text-primary"
                    }`}
                  >
                    <Icon name={b.icon} size={16} />
                  </motion.span>
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`truncate text-body font-semibold ${empty ? "text-on-surface-muted" : "text-on-surface"}`}>{t(`bins.${b.key}`)}</span>
                  <span className={`truncate text-caption ${missing || empty ? "text-accent-gold-text" : "text-on-surface-muted"}`} title={caption}>
                    {caption}
                  </span>
                </span>
                <span className="flex w-12 shrink-0 flex-col items-end gap-1">
                  <motion.span
                    key={`n-${b.key}-${count}`}
                    initial={playing && count > 0 ? { y: -6, opacity: 0.4 } : false}
                    animate={{ y: 0, opacity: 1 }}
                    transition={{ duration: 0.22, ease: EASE_OUT }}
                    className={`text-heading leading-none font-bold tabular-nums ${empty ? "text-on-surface-muted" : "text-on-surface"}`}
                  >
                    {count}
                  </motion.span>
                  {/* Vạch đầy dần theo số mảnh đã vào nhóm */}
                  <span aria-hidden className="h-1 w-full overflow-hidden rounded-full bg-surface-container-highest/70">
                    <motion.span
                      className={`block h-full w-full origin-left rounded-full ${tone === "gold" ? "bg-accent-gold" : "bg-primary"}`}
                      initial={false}
                      animate={{ scaleX: fill }}
                      transition={{ type: "spring", stiffness: 200, damping: 26 }}
                    />
                  </span>
                </span>
              </button>
              {/* Bảng loại con nổi: thả vào đúng phần; không đẩy bố cục */}
              {isOver && drag?.kinds && (
                <div role="listbox" aria-label={tt("kindsTitle")} className="absolute top-[calc(100%-4px)] right-2 left-11 z-30 flex flex-col gap-px rounded-card bg-surface-container-lowest p-1.5 shadow-[0_12px_32px_rgba(25,24,23,0.16)]">
                  <p className="px-2 pt-1 pb-1.5 text-[11px] font-bold text-on-surface-muted">{tt("kindsTitle")}</p>
                  {kinds.map((k) => (
                    <div
                      key={k.id}
                      role="option"
                      aria-selected={over?.kind === k.id}
                      data-kind={k.id}
                      className={`rounded-inner py-1.5 pr-2.5 text-[13px] transition-colors ${k.sub ? "pl-6" : "pl-2.5"} ${over?.kind === k.id ? "bg-primary-soft font-bold text-primary" : k.sub ? "text-on-surface-variant" : "text-on-surface"}`}
                    >
                      {k.label}
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
        {drag ? (
          <>
            {(["oos", "unmapped"] as const).map((target) => (
              <li key={target} {...dropProps(target)} className={`mt-1 flex min-h-[52px] items-center gap-3 rounded-control px-2.5 py-2 transition-colors ${over?.target === target ? "bg-primary-fixed" : "bg-surface"}`}>
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-inner bg-surface-container-high text-on-surface-muted">
                  <Icon name={target === "oos" ? "eye-off" : "archive"} size={16} />
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body font-semibold text-on-surface">{tt(`target.${target}`)}</span>
                  <span className="truncate text-caption text-on-surface-muted">{tt(`target.${target}Hint`)}</span>
                </span>
              </li>
            ))}
          </>
        ) : (
          <li className="px-2.5 pt-2 pb-1 text-caption text-on-surface-muted">{t("hint")}</li>
        )}
      </ul>
    </section>
  );
}
