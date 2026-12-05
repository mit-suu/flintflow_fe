"use client";

import { motion } from "motion/react";
import { useState } from "react";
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

/** Thử trước lúc bắt đầu kéo: bao nhiêu dòng của lượt kéo vào được từng nhóm. */
export interface DragFit {
  moved: number;
  /** Số dòng sẽ đổi được + số dòng ở lại (không gồm dòng đã ở sẵn nhóm). */
  total: number;
  /** Dòng đã ở sẵn nhóm này. */
  already: number;
}

/** Lượt kéo đang chạy: `strict` = lô tự chọn (chỉ thả vào nhóm nhận được cả lô); kéo chương / một dòng thì nhóm nào cũng nhận. */
export interface DragInfo {
  kinds: boolean;
  strict: boolean;
  fits: Partial<Record<SectionBinKey, DragFit>>;
  /** Kéo một tiêu đề (`kinds`): phần của từng nhóm chưa có tiêu đề khác giữ. */
  free?: Partial<Record<SectionBinKey, string[]>>;
  /** Phần đã có tiêu đề giữ mà chọn vào vẫn được (gộp chung): mã phần ⇒ tiêu đề đang giữ. */
  merge?: Partial<Record<SectionBinKey, Record<string, string>>>;
  /** Nhóm mà thả lên tên nhóm chưa đủ: FlintFlow không chắc phần nào ⇒ phải chọn phần trong bảng. */
  pick?: SectionBinKey[];
  /** Số mục vào được nếu thả vào đúng phần `kind` (rê vào từng phần thì tính lại). */
  fitFor?: (bin: SectionBinKey, kind: string) => DragFit;
  /** Nhóm gợi ý cho tiêu đề đang cầm (chỉ dẫn, không chặn). */
  suggested?: SectionBinKey[];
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
  drag: DragInfo | null;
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
/** Chiều cao ước lượng của bảng phần (đủ để quyết mở lên hay xuống). */
const POPUP_EST = 260;

export default function UnderstandColumn({ totals, countIn, playing, reduceMotion, onSkip, onReplay, activeBin, pinnedBin, hintBin, onFocusBin, onPinBin, chipRef, drag, over, kindsOf, onDragOver, onDrop }: UnderstandColumnProps) {
  const t = useTranslations("workspace.import.absorb");
  const tt = useTranslations("workspace.import.tree");
  const bins = SECTION_BINS.filter((b) => b.key !== "verbatim" || (totals.verbatim?.total ?? 0) > 0);

  /** Nhóm đang rê nằm sát đáy vùng cuộn ⇒ bảng phần mở lên trên (mở xuống sẽ bị vùng cuộn cắt mất). */
  const [flipUp, setFlipUp] = useState<DropTarget | null>(null);
  const dropProps = (target: DropTarget) => ({
    onDragEnter: (e: React.DragEvent) => {
      const li = e.currentTarget as HTMLElement;
      const box = li.closest("ul")?.getBoundingClientRect();
      if (!box) return;
      const r = li.getBoundingClientRect();
      const up = box.bottom - r.bottom < POPUP_EST && r.top - box.top > box.bottom - r.bottom;
      if ((flipUp === target) !== up) setFlipUp(up ? target : null);
    },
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
    // header 58px và lề trên / dưới 16px); tiêu đề đứng yên, chỉ danh sách nhóm cuộn (thanh cuộn nằm trong khung xám).
    <section aria-label={t("storeLabel")} className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-90px)] lg:self-start">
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
      {/* Lô tự chọn không có nhóm nào nhận được cả lô ⇒ nói ngay lúc kéo, trước khi thả */}
      {drag?.strict && !bins.some((b) => (drag.fits[b.key]?.moved ?? 0) === (drag.fits[b.key]?.total ?? -1)) && (
        <p role="status" className="rounded-control bg-surface-container-high px-3 py-2 text-caption text-on-surface-variant">
          {tt("dragMixed")}
        </p>
      )}
      <ul className="ff-scroll flex flex-col gap-0.5 rounded-card bg-surface-container p-1.5 lg:min-h-0 lg:overflow-y-auto">
        {bins.map((b) => {
          const total = totals[b.key]?.total ?? 0;
          const present = totals[b.key]?.present ?? 0;
          const count = countIn(b.key);
          const missing = total > 0 && b.key !== "verbatim" && present === 0;
          const empty = total === 0;
          const active = activeBin === b.key;
          const allKinds = drag ? kindsOf(b.key) : [];
          // Kéo một tiêu đề: chỉ mở phần chưa có tiêu đề khác giữ (chọn phần đã có chủ ⇒ tiêu đề lặp, ra khỏi nhóm)
          const free = drag?.kinds ? drag.free?.[b.key] : undefined;
          const merged = drag?.kinds ? (drag.merge?.[b.key] ?? {}) : {};
          const kinds = free ? allKinds.filter((k) => free.includes(k.id) || k.id in merged) : allKinds;
          const full = !!drag && allKinds.length > 0 && kinds.length === 0;
          const fit = drag?.fits[b.key];
          // Đã ở sẵn cả: thả vào không đổi gì ⇒ chặn, nói rõ
          const allThere = !!fit && fit.total === 0 && fit.already > 0;
          // Lô tự chọn: chỉ nhóm nhận được cả lô; kéo chương / một dòng: phải có ít nhất một mục vào được (0 mục ⇒ chặn từ lúc kéo)
          const droppable = !!drag && kinds.length > 0 && !!fit && fit.moved > 0 && (!drag.strict || fit.moved === fit.total);
          const isOver = droppable && over?.target === b.key;
          // Kéo chương: nói trước bao nhiêu mục vào được nhóm này, phần còn lại ở chỗ cũ
          // Đang rê vào một phần cụ thể ⇒ số theo đúng phần đó (chọn phần lớn có thể khiến mục con ở lại)
          const kindFit = isOver && over?.kind && drag.fitFor ? drag.fitFor(b.key, over.kind) : fit;
          const partial = droppable && !!kindFit && kindFit.total > 1 && kindFit.moved < kindFit.total;
          const mustPick = droppable && !!drag.pick?.includes(b.key) && !(isOver && over?.kind);
          const caption = full
            ? tt("dragFull")
            : allThere
            ? tt("dragAlready")
            : drag && !droppable && !drag.strict && allKinds.length > 0
            ? tt("dragNone")
            : partial
            ? tt("dragFit", { moved: kindFit!.moved, total: kindFit!.total })
            : mustPick
            ? tt("dragPick")
            : empty
              ? t("binEmpty")
              : b.key === "verbatim"
                ? t("binVerbatim", { count: total })
                : missing
                  ? t("binMissing", { count: total })
                  : t("binCount", { count: total });
          const fill = total === 0 ? 0 : count / total;
          // "Còn trống - sẽ soạn" là chuyện bình thường (nhất là khi người dùng chọn Soạn mới), không phải cảnh báo ⇒ xám trung tính.
          // Vàng chỉ dành cho "được đề xuất" bên cây, không dùng hai nghĩa.
          const tone = empty || missing ? "muted" : "primary";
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
                      className={`absolute inset-0 rounded-inner ${tone === "muted" ? "bg-on-surface-muted" : "bg-primary"}`}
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
                        : tone === "muted"
                          ? "bg-surface-container-high text-on-surface-variant"
                          : "bg-primary-soft text-primary"
                    }`}
                  >
                    <Icon name={b.icon} size={16} />
                  </motion.span>
                </span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={`flex min-w-0 items-baseline gap-1.5 text-body font-semibold ${empty ? "text-on-surface-muted" : "text-on-surface"}`}>
                    <span className="truncate">{t(`bins.${b.key}`)}</span>
                    {droppable && drag.suggested?.includes(b.key) && <span className="shrink-0 text-caption font-bold text-primary">{tt("suggested")}</span>}
                  </span>
                  <span className={`truncate text-caption text-on-surface-muted`} title={caption}>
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
                      className={`block h-full w-full origin-left rounded-full ${tone === "muted" ? "bg-on-surface-muted/45" : "bg-primary"}`}
                      initial={false}
                      animate={{ scaleX: fill }}
                      transition={{ type: "spring", stiffness: 200, damping: 26 }}
                    />
                  </span>
                </span>
              </button>
              {/* Bảng loại con nổi: thả vào đúng phần; không đẩy bố cục */}
              {isOver && drag?.kinds && (
                <div role="listbox" aria-label={tt("kindsTitle")} className={`absolute right-2 left-11 z-30 flex flex-col gap-px rounded-card bg-surface-container-lowest p-1.5 shadow-[0_12px_32px_rgba(25,24,23,0.16)] ${flipUp === b.key ? "bottom-[calc(100%-4px)]" : "top-[calc(100%-4px)]"}`}>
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
                      {merged[k.id] && <span className="block text-[11px] font-normal text-on-surface-muted">{tt("mergeWith", { title: merged[k.id] })}</span>}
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
