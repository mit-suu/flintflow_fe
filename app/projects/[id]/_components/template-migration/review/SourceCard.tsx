"use client";

import { useTranslations } from "next-intl";
import type { SourceCardModel } from "../review-model";
import { Grip, PickBox } from "./controls";

export type Spot = "in" | "out" | null;

interface SourceCardProps {
  card: SourceCardModel;
  picked: boolean;
  /** Đang có thẻ được chọn: tay nắm đổi thành ô tích ở mọi thẻ. */
  selecting: boolean;
  spot: Spot;
  dragging: boolean;
  busy: boolean;
  targetName: (key: string) => string;
  onToggle: (on: boolean) => void;
  onLocate: () => void;
  onAi: () => void;
  onDragStart: (e: React.DragEvent) => void;
  onDragEnd: () => void;
  /** Enter / phím menu ⇒ mở "Chuyển tới…" neo vào thẻ. */
  onOpenPicker: (anchor: HTMLElement) => void;
}

const BG: Record<SourceCardModel["status"], [string, string]> = {
  guess: ["bg-review-guess", "bg-review-guess-strong"],
  none: ["bg-review-none", "bg-review-none-strong"],
  ok: ["bg-surface-container-lowest", "bg-surface-container-high"],
};
const WHERE: Record<SourceCardModel["status"], string> = { guess: "text-accent-gold-text", none: "text-on-surface-variant", ok: "text-primary-hover" };

/** Thẻ một mục cũ: kéo được, bấm để xem chỗ bên mẫu mới, ô đầu thẻ là tay nắm / ô tích. Chiều cao không đổi khi tích. */
export default function SourceCard({ card, picked, selecting, spot, dragging, busy, targetName, onToggle, onLocate, onAi, onDragStart, onDragEnd, onOpenPicker }: SourceCardProps) {
  const t = useTranslations("mode1.templateMigration.review.place");
  const name = [card.number, card.title].filter(Boolean).join(" ");
  const place = card.place;
  const where =
    place.kind === "split" ? t("splitInto", { count: place.keys.length })
    : place.kind === "heading" ? t("to", { target: targetName(place.key) })
    : place.kind === "bin" ? t("to", { target: t(`bins.${place.bin}.title`) })
    : t("unplaced");
  const showPick = picked || selecting;

  return (
    <div
      role="button"
      tabIndex={0}
      draggable={!busy}
      data-card={card.oldKey}
      aria-pressed={picked}
      title={t("cardTitle", { title: name })}
      onClick={onLocate}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === "ContextMenu") {
          e.preventDefault();
          onOpenPicker(e.currentTarget);
        } else if (e.key === " ") {
          e.preventDefault();
          onToggle(!picked);
        }
      }}
      className={`group/card flex cursor-grab select-none items-start gap-2.5 rounded-control py-2.5 pr-3 pl-2 shadow-[0_1px_2px_rgba(25,24,23,0.08)] outline-none transition-[opacity,box-shadow,background-color] duration-150 hover:shadow-[0_4px_12px_rgba(25,24,23,0.12)] focus-visible:shadow-[inset_0_0_0_2px_var(--color-primary)] active:cursor-grabbing motion-reduce:transition-none ${BG[card.status][picked ? 1 : 0]} ${dragging ? "opacity-35" : ""} ${spot === "out" ? "opacity-35" : ""} ${spot === "in" ? "shadow-[inset_0_0_0_2px_var(--color-primary)]" : ""}`}
    >
      <span className="mt-px grid size-5 shrink-0 place-items-center" onClick={(e) => e.stopPropagation()}>
        <Grip className={`col-start-1 row-start-1 text-on-surface-muted transition-opacity ${showPick ? "opacity-0" : "group-hover/card:opacity-0"}`} />
        <PickBox
          checked={picked}
          onChange={onToggle}
          label={t("pickCard", { title: name })}
          className={`col-start-1 row-start-1 transition-opacity ${showPick ? "opacity-100" : "opacity-0 group-hover/card:opacity-100 focus-within:opacity-100"}`}
        />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline gap-1.5 text-body font-semibold leading-snug text-on-surface">
          {card.number && <span className="shrink-0 text-caption font-medium text-on-surface-muted">{card.number}</span>}
          <span className="min-w-0 break-words">{card.title}</span>
        </span>
        <span className="flex min-h-5 flex-wrap items-center gap-x-2.5 text-caption leading-5">
          <span className={`font-semibold ${WHERE[card.status]}`}>{where}</span>
          {card.followers > 0 && <span className="text-on-surface-muted">{t("followers", { count: card.followers })}</span>}
          {card.aiChosen && <span className="font-bold text-primary">{t("aiChosen")}</span>}
          {card.ai && (
            <button
              type="button"
              disabled={busy}
              title={card.ai.kind === "split" ? t("aiSplitTitle") : t("aiMoveTitle", { target: targetName(card.ai.target ?? "") })}
              onClick={(e) => {
                e.stopPropagation();
                onAi();
              }}
              onKeyDown={(e) => e.stopPropagation()}
              className="ml-auto cursor-pointer p-0 font-bold leading-5 text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              {card.ai.kind === "split" ? t("aiSplit") : t("aiMove", { target: targetName(card.ai.target ?? "") })}
            </button>
          )}
        </span>
      </span>
    </div>
  );
}
