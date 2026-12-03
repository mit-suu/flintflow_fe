"use client";

import { useTranslations } from "next-intl";
import { aiAble, approvable, type CardStatus, type SourceCardModel } from "../review-model";
import { PickBox, SelAction, SelectionBar } from "./controls";
import SourceCard, { type Spot } from "./SourceCard";

interface SourceCardsProps {
  cards: SourceCardModel[];
  selected: ReadonlySet<string>;
  spot: ReadonlySet<string> | null;
  draggingKeys: ReadonlySet<string>;
  busy: boolean;
  /** Nháy nhóm vàng (bấm Tiếp tục khi còn gợi ý chưa duyệt). */
  flashGuess: boolean;
  showOk: boolean;
  targetName: (key: string) => string;
  onSelect: (keys: string[], on: boolean) => void;
  onClear: () => void;
  onSpot: (keys: string[] | null) => void;
  onApprove: (cards: SourceCardModel[]) => void;
  onAi: (cards: SourceCardModel[]) => void;
  onLocate: (card: SourceCardModel) => void;
  onDragStart: (card: SourceCardModel, e: React.DragEvent) => void;
  onDragEnd: () => void;
  onOpenPicker: (card: SourceCardModel, anchor: HTMLElement) => void;
}

const GROUPS: readonly CardStatus[] = ["guess", "none", "ok"];

/** Cột trái: nhóm vàng và nhóm đỏ cạnh nhau, nhóm ổn trải ngang bên dưới; thanh chọn tối nổi ở đáy cột. */
export default function SourceCards({ cards, selected, spot, draggingKeys, busy, flashGuess, showOk, targetName, onSelect, onClear, onSpot, onApprove, onAi, onLocate, onDragStart, onDragEnd, onOpenPicker }: SourceCardsProps) {
  const t = useTranslations("mode1.templateMigration.review.place");
  const picked = cards.filter((c) => selected.has(c.oldKey));
  const approve = approvable(picked);
  const ai = aiAble(picked);
  const nSplit = ai.filter((c) => c.ai!.kind === "split").length;
  const nMove = ai.length - nSplit;
  const aiLabel = !nMove ? t("aiSplitN", { count: nSplit }) : !nSplit ? t("aiMoveN", { count: nMove }) : t("aiMixed", { split: nSplit, move: nMove });
  const spotOf = (key: string): Spot => (spot ? (spot.has(key) ? "in" : "out") : null);
  const shown = GROUPS.filter((g) => g !== "ok" || showOk)
    .map((status) => ({ status, list: cards.filter((c) => c.status === status) }))
    .filter((g) => g.list.length);

  return (
    <>
      <div className="grid flex-1 grid-cols-1 content-start gap-3 overflow-auto px-0.5 pt-0.5 pb-16 ff-scroll @min-[34rem]:grid-cols-2">
        {shown.length === 0 && <p className="col-span-full text-caption text-on-surface-muted">{showOk ? t("noMatch") : t("empty")}</p>}
        {shown.map(({ status, list }) => {
          const on = list.filter((c) => selected.has(c.oldKey)).length;
          return (
            <section key={status} data-group={status} aria-label={t(`groups.${status}`)} className={`flex flex-col gap-1.5 rounded-control ${status === "ok" ? "col-span-full" : ""} ${status === "guess" && flashGuess ? "ff-flash" : ""}`}>
              <div className="flex items-center gap-2 px-0.5 pt-1 pb-1.5 whitespace-nowrap">
                <PickBox checked={on === list.length} indeterminate={on > 0} onChange={(v) => onSelect(list.map((c) => c.oldKey), v)} label={t("pickGroup", { group: t(`groups.${status}`) })} />
                <b className="truncate text-body font-bold text-on-surface">{t(`groups.${status}`)}</b>
                <span className="text-caption font-semibold text-on-surface-muted">{list.length}</span>
                {status === "guess" && selected.size === 0 && (
                  <button type="button" disabled={busy} title={t("approveAllTitle")} onClick={() => onApprove(list)} className="ml-auto cursor-pointer text-caption font-bold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50">
                    {t("approveAll")}
                  </button>
                )}
              </div>
              {list.map((card) => (
                <SourceCard
                  key={card.oldKey}
                  card={card}
                  picked={selected.has(card.oldKey)}
                  selecting={selected.size > 0}
                  spot={spotOf(card.oldKey)}
                  dragging={draggingKeys.has(card.oldKey)}
                  busy={busy}
                  targetName={targetName}
                  onToggle={(v) => onSelect([card.oldKey], v)}
                  onLocate={() => onLocate(card)}
                  onAi={() => onAi([card])}
                  onDragStart={(e) => onDragStart(card, e)}
                  onDragEnd={onDragEnd}
                  onOpenPicker={(anchor) => onOpenPicker(card, anchor)}
                />
              ))}
            </section>
          );
        })}
      </div>
      {picked.length > 0 && (
        <SelectionBar label={t("selected", { count: picked.length })} labelTitle={t("dragSelected", { count: picked.length })} onClear={onClear} className="absolute bottom-4 left-1/2 -translate-x-1/2">
          {approve.length > 0 && (
            <SelAction tone="ok" title={t("approveTitle")} disabled={busy} onClick={() => onApprove(approve)} onSpot={(v) => onSpot(v ? approve.map((c) => c.oldKey) : null)}>
              {t("approveN", { count: approve.length })}
            </SelAction>
          )}
          {ai.length > 0 && (
            <SelAction tone="ai" cost={t("cost")} title={t("aiTitle")} disabled={busy} onClick={() => onAi(ai)} onSpot={(v) => onSpot(v ? ai.map((c) => c.oldKey) : null)}>
              {aiLabel}
            </SelAction>
          )}
        </SelectionBar>
      )}
    </>
  );
}
