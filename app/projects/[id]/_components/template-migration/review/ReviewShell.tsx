"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Tabs from "@/components/ui/Tabs";
import type { BatchAction, MappingEdit, Migration, MigrationDecision, PairEdit } from "@/types/template-migration";
import BrokenLinksNotice from "../BrokenLinksNotice";
import CancelMigrationButton from "../CancelMigrationButton";
import { buildCards, buildFills, buildTables, fillsEditable, runRequests, type ReviewRequest } from "../review-model";
import EditedGroup from "./EditedGroup";
import FillTab from "./FillTab";
import PlaceTab from "./PlaceTab";
import TablesTab from "./TablesTab";

export interface ReviewShellProps {
  migration: Migration;
  busy: boolean;
  onDecide: (change: { decisions?: MigrationDecision[]; batch?: BatchAction }) => Promise<Migration | null>;
  onEditPairs: (edits: PairEdit[]) => Promise<Migration | null>;
  /** Trả mục cũ về chỗ gợi ý ban đầu (× trên chip / kéo về cột mục cũ). */
  onRevertPlacements: (oldKeys: string[]) => Promise<Migration | null>;
  /** Sửa cách điền của file mẫu tải lên (`PATCH …/mapping`); mẫu tổ chức chỉ xem. */
  onEditMapping?: (edits: MappingEdit[]) => Promise<Migration | null>;
  onContinue: () => void;
  onCancel: () => void;
}

type Tab = "place" | "tables" | "fill";
const FLASH_MS = 2200;

/**
 * Bước "Xem lại thay đổi" toàn trang: header dính (tiêu đề, 3 bước, số gợi ý chưa duyệt, Huỷ, Tiếp tục) + 3 tab. Tiếp tục bị chặn khi BE
 * còn dòng đoán (`undecided`); bấm lúc đó thì về tab Ghép mục và nháy nhóm vàng.
 */
export default function ReviewShell({ migration, busy, onDecide, onEditPairs, onRevertPlacements, onEditMapping, onContinue, onCancel }: ReviewShellProps) {
  const t = useTranslations("mode1.templateMigration.review.shell");
  const tRoot = useTranslations("mode1.templateMigration");
  const tReview = useTranslations("mode1.templateMigration.review");
  const [tab, setTab] = useState<Tab>("place");
  const [flashGuess, setFlashGuess] = useState(false);
  const [top, setTop] = useState(0);
  const head = useRef<HTMLElement>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cards = useMemo(() => buildCards(migration), [migration]);
  const tables = useMemo(() => buildTables(migration), [migration]);
  const fills = useMemo(() => buildFills(migration), [migration]);
  const undecided = migration.undecided.length;
  const reverse = migration.direction === "reverse";
  const fillEditable = fillsEditable(migration) && !!onEditMapping;
  const showFill = fillEditable || fills.some((f) => f.uncertain);

  useEffect(() => {
    const el = head.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setTop(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => () => void (flashTimer.current && clearTimeout(flashTimer.current)), []);

  const run = (requests: ReviewRequest[]) => runRequests(requests, { editPairs: onEditPairs, decide: (change) => onDecide(change), revertPlacements: onRevertPlacements }, migration);
  const continueClick = () => {
    if (!undecided) return onContinue();
    setTab("place");
    setFlashGuess(true);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlashGuess(false), FLASH_MS);
    requestAnimationFrame(() => document.querySelector('[data-group="guess"]')?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  return (
    <div className="flex flex-col gap-3" style={{ "--review-top": `${top}px` } as React.CSSProperties}>
      <header ref={head} className="sticky top-0 z-20 -mx-6 flex flex-col gap-2.5 bg-surface px-6 pt-3 pb-2.5 sm:-mx-7 sm:px-7">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <h3 className="text-title font-extrabold text-on-surface">{t("title", { name: migration.to.name })}</h3>
          <ol aria-label={tRoot("stepsLabel")} className="flex gap-2 text-caption text-on-surface-muted">
            {(["target", "review", "apply"] as const).map((s, i) => (
              <li key={s} aria-current={s === "review" ? "step" : undefined} className={s === "review" ? "font-bold text-primary" : ""}>
                {i > 0 && <span aria-hidden className="mr-2">›</span>}
                {i + 1}. {tRoot(`steps.${s}`)}
              </li>
            ))}
          </ol>
          <div className="ml-auto flex items-center gap-3">
            {undecided > 0 && <span className="text-caption font-bold text-accent-gold-text">{t("undecided", { count: undecided })}</span>}
            <CancelMigrationButton busy={busy} onConfirm={onCancel} />
            <Button size="sm" loading={busy} aria-disabled={undecided > 0} title={undecided ? t("continueBlocked") : undefined} onClick={continueClick} className={undecided ? "opacity-50" : ""}>
              {tReview("continue")}
            </Button>
          </div>
        </div>
        <Tabs
          label={t("tabsLabel")}
          idBase="review-tab"
          value={tab}
          onChange={setTab}
          className="self-start"
          options={[
            { value: "place", label: t("tabs.place"), count: cards.filter((c) => c.status !== "ok").length },
            { value: "tables", label: t("tabs.tables"), count: tables.filter((r) => r.undecided).length },
            ...(showFill ? [{ value: "fill" as const, label: t("tabs.fill"), count: fills.filter((f) => f.uncertain).length }] : []),
          ]}
        />
      </header>

      {migration.warnings.length > 0 && (
        <ul role="status" className="flex flex-col gap-1 rounded-card bg-accent-gold-soft p-3 text-body text-accent-gold-text">
          {migration.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      <BrokenLinksNotice links={migration.broken_links} />

      <div role="tabpanel" id="review-tab-panel" aria-labelledby={`review-tab-tab-${tab}`}>
        {tab === "place" && (
          <div className="flex flex-col gap-3">
            {reverse && migration.groups.restored_from_snapshot !== null && (
              <p role="status" className="rounded-card bg-success-soft p-3 text-body font-semibold text-success">
                {tReview("restored", { count: migration.groups.restored_from_snapshot })}
              </p>
            )}
            {reverse && migration.groups.edited_since.length > 0 && (
              <EditedGroup items={migration.groups.edited_since} migration={migration} busy={busy} onChoose={(id, choice) => void onDecide({ decisions: [{ id, choice }] })} onBatch={(batch) => void onDecide({ batch })} />
            )}
            <PlaceTab migration={migration} cards={cards} busy={busy} run={run} flashGuess={flashGuess} />
          </div>
        )}
        {tab === "tables" && <TablesTab rows={tables} busy={busy} run={run} />}
        {tab === "fill" && showFill && <FillTab rows={fills} editable={fillEditable} busy={busy} onEdit={(edits) => void onEditMapping?.(edits)} />}
      </div>
    </div>
  );
}
