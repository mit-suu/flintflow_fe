"use client";

import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import type { Bin, DocNode, PlacedItem, SourceCardModel } from "../review-model";
import { Grip } from "./controls";
import { dropZone, type DropHandlers } from "./drop-zone";

interface ChipHandlers {
  busy: boolean;
  flashKey: string | null;
  /** Mục cũ đã đổi chỗ so với gợi ý ban đầu: chip có × (trả về). */
  changed: ReadonlySet<string>;
  onChipPointerDown: (card: SourceCardModel, e: React.PointerEvent) => void;
  onRemove: (card: SourceCardModel) => void;
  onOpenPicker: (card: SourceCardModel, anchor: HTMLElement) => void;
}

const LEVEL = {
  1: "text-[length:var(--tpl-h1-size)] text-[color:var(--tpl-h1-color)] [text-transform:var(--tpl-h1-transform)] [font-weight:var(--tpl-h1-weight)] [font-style:var(--tpl-h1-style)] pl-[var(--tpl-h1-indent)] mt-4",
  2: "text-[length:var(--tpl-h2-size)] text-[color:var(--tpl-h2-color)] [text-transform:var(--tpl-h2-transform)] [font-weight:var(--tpl-h2-weight)] [font-style:var(--tpl-h2-style)] pl-[var(--tpl-h2-indent)] mt-2",
  3: "text-[length:var(--tpl-h3-size)] text-[color:var(--tpl-h3-color)] [text-transform:var(--tpl-h3-transform)] [font-weight:var(--tpl-h3-weight)] [font-style:var(--tpl-h3-style)] pl-[var(--tpl-h3-indent)] mt-1",
} as const;
const SLOT_PAD = { 1: "pl-[calc(var(--tpl-h1-indent)+18px)]", 2: "pl-[calc(var(--tpl-h2-indent)+18px)]", 3: "pl-[calc(var(--tpl-h3-indent)+18px)]" } as const;
const levelOf = (n: number): 1 | 2 | 3 => (n <= 1 ? 1 : n === 2 ? 2 : 3);

/** Một phần đang nằm dưới heading / ở phần cuối: chip kéo được, Enter mở "Chuyển tới…", nút × trả về chỗ gợi ý ban đầu. */
export function Chip({ item, h }: { item: PlacedItem; h: ChipHandlers }) {
  const t = useTranslations("mode1.templateMigration.review.place");
  const { card, note } = item;
  // Chỉ chip đã bị đổi chỗ mới có ×: chip đang ở đúng gợi ý ban đầu thì không có gì để trả về
  const removable = h.changed.has(card.oldKey);
  const name = [card.number, card.title].filter(Boolean).join(" ");
  const tone = card.status === "guess" ? "bg-accent-gold-soft" : card.status === "none" ? "bg-error-container" : "hover:bg-surface-container-high";
  return (
    <div
      role="button"
      tabIndex={0}
      data-chip={card.oldKey}
      title={t("chipTitle", { title: name })}
      onPointerDown={(e) => h.onChipPointerDown(card, e)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && (e.key === "Enter" || e.key === "ContextMenu")) {
          e.preventDefault();
          h.onOpenPicker(card, e.currentTarget);
        }
      }}
      className={`group/chip inline-flex max-w-full cursor-grab select-none items-center gap-1.5 rounded-inner py-0.5 pr-0.5 pl-2 font-[family-name:var(--tpl-font)] text-[12pt] text-on-surface outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--color-primary)] ${tone} ${h.flashKey === card.oldKey ? "ff-flash bg-primary-fixed" : ""}`}
    >
      <Grip className="text-on-surface-muted opacity-35 group-hover/chip:opacity-100" />
      <span className="min-w-0 break-words">
        {card.title}
        {note && <span className="ml-1 font-sans text-[0.85em] text-on-surface-muted">{note === "ai" ? t("noteAi") : t("noteSplit")}</span>}
      </span>
      {removable ? (
        <button
          type="button"
          disabled={h.busy}
          aria-label={t("removeChip", { title: card.title })}
          data-drag-hide
          title={t("removeTitle")}
          onClick={(e) => {
            e.stopPropagation();
            h.onRemove(card);
          }}
          onKeyDown={(e) => e.stopPropagation()}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-[7px] text-on-surface-muted opacity-55 transition-opacity hover:bg-on-surface/8 hover:text-error group-hover/chip:opacity-100 focus-visible:opacity-100 disabled:cursor-not-allowed"
        >
          <Icon name="close" size={14} />
        </button>
      ) : (
        <span className="w-1.5" />
      )}
    </div>
  );
}

interface TemplateDocProps {
  nodes: DocNode[];
  bins: Record<Bin, SourceCardModel[]>;
  query: string;
  matches: (text: string) => boolean;
  chips: ChipHandlers;
  drop: DropHandlers;
  flashNode: string | null;
  tailRef: React.Ref<HTMLDivElement>;
}

/** Cột Mẫu mới: heading theo style của file mẫu (biến `--tpl-*`), các phần đang nằm dưới mỗi heading, rồi phần cuối tài liệu. */
export default function TemplateDoc({ nodes, bins, query, matches, chips, drop, flashNode, tailRef }: TemplateDocProps) {
  const t = useTranslations("mode1.templateMigration.review.place");
  const reason = (r: string) => t(`reasons.${r}` as "reasons.taken");
  return (
    <>
      <div className="mx-auto w-full max-w-[760px] px-7 pt-2 pb-8 font-[family-name:var(--tpl-font)] text-on-surface">
        {nodes
          .filter((n) => !query || matches(`${n.number} ${n.title}`))
          .map((n) => {
            const lv = levelOf(n.level);
            const zone = n.locked ? null : dropZone(n.key, drop, reason);
            const showSlot = !n.locked && (n.items.length > 0 || n.level > 1 || n.needsContent);
            return (
              <div
                key={n.key}
                data-node={n.key}
                title={zone?.title}
                {...(zone?.props ?? {})}
                className={`flex flex-col gap-1.5 rounded-control px-2 py-1.5 transition-colors ${drop.over === n.key ? "bg-primary-fixed" : zone?.state === "ok" && drop.suggested.has(n.key) ? "bg-primary-soft" : ""} ${zone?.state === "no" || (drop.check && n.locked) ? "opacity-40" : ""} ${flashNode === n.key ? "ff-flash bg-primary-soft" : ""}`}
              >
                <div className={`flex items-baseline gap-2.5 ${LEVEL[lv]}`}>
                  {n.number && <span>{n.number}</span>}
                  <span className="min-w-0 break-words">{n.title}</span>
                  {drop.check && zone?.state === "ok" && drop.suggested.has(n.key) && <span className="font-sans text-[11px] font-bold normal-case not-italic text-primary">{t("suggestedHere")}</span>}
                  {n.locked && <span className="ml-auto font-sans text-caption font-normal normal-case italic text-on-surface-muted">{t(n.locked === "example" ? "example" : "merged")}</span>}
                </div>
                {showSlot && (
                  <div className={`flex flex-col items-start gap-1.5 ${SLOT_PAD[lv]}`}>
                    {n.items.map((item) => (
                      <Chip key={`${item.card.oldKey}`} item={item} h={chips} />
                    ))}
                    {n.items.length === 0 && (
                      <div className={`flex w-full items-center gap-2 rounded-control border-[1.5px] border-dashed px-3 py-2.5 font-sans text-body ${drop.check && zone?.state === "ok" ? "border-primary text-primary" : "border-surface-dim text-on-surface-muted"}`}>
                        {n.needsContent ? (
                          <>
                            <b className="font-bold text-accent-gold-text">{t("emptySlot")}</b>
                            <span>{t("emptySlotHint")}</span>
                          </>
                        ) : (
                          <span>{t("dropHere")}</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
      </div>
      <div ref={tailRef} className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-7 pb-8">
        {(["keep_custom", "drop_from_print"] as const).map((bin) => {
          const zone = dropZone(bin, drop, reason);
          const list = bins[bin].filter((c) => !query || matches(`${c.number} ${c.title}`));
          return (
            <section
              key={bin}
              data-bin={bin}
              aria-label={t(`bins.${bin}.title`)}
              title={zone.title}
              {...zone.props}
              className={`rounded-control px-3.5 py-3 transition-colors ${drop.over === bin ? "bg-primary-fixed" : bin === "drop_from_print" ? "bg-surface" : ""} ${zone.state === "no" ? "opacity-40" : ""} ${flashNode === bin ? "ff-flash" : ""}`}
            >
              <h3 className="mb-2 flex items-baseline gap-2 text-[15px] font-bold text-on-surface">
                {t(`bins.${bin}.title`)} <small className="text-caption font-normal text-on-surface-muted">{t(`bins.${bin}.hint`)}</small>
              </h3>
              <div className="flex flex-col items-start gap-1.5">
                {list.map((card) => (
                  <Chip key={card.oldKey} item={{ card, note: null }} h={chips} />
                ))}
                {list.length === 0 && <div className="w-full rounded-control border-[1.5px] border-dashed border-surface-dim px-3 py-2.5 text-body text-on-surface-muted">{t(`bins.${bin}.empty`)}</div>}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
