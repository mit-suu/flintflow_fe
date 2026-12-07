"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Locale } from "@/lib/i18n";
import type { ChangeTurn, ChangeTurnsResult, NetChange } from "@/types/spine";
import { hookErrorText, type HookErrorKey } from "@/lib/hook-errors";
import { describeChange } from "./describe-change";
import { phaseNavLabel, workspaceStepLabel } from "./phase-labels";

/** Số dòng trước → sau hiện trong một lượt; còn lại gộp "+n". */
const DETAIL_LIMIT = 20;
const SUMMARY_LIMIT = 3;

export interface DraftChangesProps {
  data: ChangeTurnsResult | null;
  loading: boolean;
  error: string | null;
  loadDetail: (turnId: string) => Promise<NetChange[]>;
  /** Lượt đang chọn (`null` = không chọn) và chế độ "mọi thay đổi so với file tải lên". */
  selected: string | null;
  showSinceImport: boolean;
  /** Chọn / bỏ chọn một lượt: `sections` là các mục cần tô (rỗng với lượt đã hoàn tác). */
  onSelect: (turnId: string | null, sections: readonly string[]) => void;
  onToggleSinceImport: (on: boolean, sections: readonly string[]) => void;
  /** Tên mục đang có trên tài liệu (`§3.2 Actors`); `undefined` ⇒ mục không còn. */
  sectionName: (sectionId: string) => string | undefined;
  /** Tên màn của vòng đặc tả màn hình. */
  screenName: (screenId: string) => string | undefined;
  /** Panel đang hiện hay không: page chỉ tải danh sách lượt khi đang có người xem. */
  onActiveChange?: (active: boolean) => void;
}

const timeOf = (iso: string, locale: Locale): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleString(locale === "en" ? "en-US" : "vi-VN", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "2-digit" });
};

/** Nhóm theo giai đoạn, mới nhất trước; trong "Chi tiết màn" nhóm tiếp theo màn. */
const groupTurns = (turns: readonly ChangeTurn[]): { phase: string | null; loops: { loop: string | null; turns: ChangeTurn[] }[] }[] => {
  const phases = new Map<string, Map<string, ChangeTurn[]>>();
  for (const turn of [...turns].reverse()) {
    const phaseKey = turn.phase ?? "";
    const loops = phases.get(phaseKey) ?? new Map<string, ChangeTurn[]>();
    const loopKey = turn.loop_key ?? "";
    loops.set(loopKey, [...(loops.get(loopKey) ?? []), turn]);
    phases.set(phaseKey, loops);
  }
  return [...phases].map(([phase, loops]) => ({
    phase: phase || null,
    loops: [...loops].map(([loop, list]) => ({ loop: loop || null, turns: list })),
  }));
};

/**
 * "Thay đổi" trước baseline (UC-93): lượt chấp nhận bước, sửa trực tiếp, hoàn tác, AI rà soát lúc nhập file. Bấm một lượt ⇒
 * tài liệu tô các mục của lượt đó và panel hiện trước → sau. Chỉ đọc: không sửa được gì ở đây.
 */
export default function DraftChanges({
  data,
  loading,
  error,
  loadDetail,
  selected,
  showSinceImport,
  onSelect,
  onToggleSinceImport,
  sectionName,
  screenName,
  onActiveChange,
}: DraftChangesProps) {
  const t = useTranslations("workspace.draftChanges");
  const tHook = useTranslations("workspace.hookErrors");
  const locale = useLocale() as Locale;
  const groups = useMemo(() => groupTurns(data?.turns ?? []), [data]);

  useEffect(() => {
    onActiveChange?.(true);
    return () => onActiveChange?.(false);
  }, [onActiveChange]);

  // Esc bỏ tô
  useEffect(() => {
    if (!selected && !showSinceImport) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selected) onSelect(null, []);
      if (showSinceImport) onToggleSinceImport(false, []);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected, showSinceImport, onSelect, onToggleSinceImport]);

  if (error) return <p className="text-body text-on-surface-subtle">{hookErrorText(error, (key: HookErrorKey) => tHook(key))}</p>;
  if (!data) return loading ? <p className="text-body text-on-surface-subtle italic">{t("loading")}</p> : null;

  const kindLabel = (turn: ChangeTurn): string => {
    if (turn.kind === "step" && turn.step_id) return workspaceStepLabel(turn.step_id, locale);
    if (turn.kind === "undo") return t("kind.undo");
    if (turn.kind === "cr") return t("kind.cr", { id: turn.cr_id ?? "" });
    if (turn.kind === "system") return turn.import_review ? t("kind.importReview") : t("kind.system");
    return t("kind.edit");
  };
  const loopLabel = (loop: string): string => (loop === "nonscreen" ? t("nonScreen") : (screenName(loop) ?? t("screenFallback")));

  return (
    <div className="flex flex-col gap-3">
      {data.import_seed_at && (
        <button
          type="button"
          aria-pressed={showSinceImport}
          onClick={() => onToggleSinceImport(!showSinceImport, data.sections_since_import)}
          className="self-start px-2.5 py-1 rounded-control text-caption font-bold text-primary hover:bg-primary-soft cursor-pointer"
        >
          {showSinceImport ? t("hideSinceImport") : t("showSinceImport", { count: data.sections_since_import.length })}
        </button>
      )}
      {data.turns.length === 0 && <p className="text-body text-on-surface-subtle italic">{t("empty")}</p>}
      {groups.map((group) => (
        <section key={group.phase ?? "-"} className="flex flex-col gap-1.5">
          <h6 className="text-caption font-bold text-on-surface-variant">{(group.phase && phaseNavLabel(group.phase, locale)) ?? t("otherPhase")}</h6>
          {group.loops.map((loop) => (
            <div key={loop.loop ?? "-"} className="flex flex-col gap-1">
              {loop.loop && <span className="text-caption text-on-surface-subtle">{loopLabel(loop.loop)}</span>}
              <ul className="flex flex-col gap-1">
                {loop.turns.map((turn) => (
                  <TurnRow
                    key={turn.turn_id}
                    turn={turn}
                    label={kindLabel(turn)}
                    locale={locale}
                    open={selected === turn.turn_id}
                    onToggle={() => (selected === turn.turn_id ? onSelect(null, []) : onSelect(turn.turn_id, turn.undone ? [] : turn.sections))}
                    loadDetail={loadDetail}
                    sectionName={sectionName}
                  />
                ))}
              </ul>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

function TurnRow({
  turn,
  label,
  locale,
  open,
  onToggle,
  loadDetail,
  sectionName,
}: {
  turn: ChangeTurn;
  label: string;
  locale: Locale;
  open: boolean;
  onToggle: () => void;
  loadDetail: (turnId: string) => Promise<NetChange[]>;
  sectionName: (sectionId: string) => string | undefined;
}) {
  const t = useTranslations("workspace.draftChanges");
  const [detail, setDetail] = useState<{ rows: NetChange[] } | { failed: true } | null>(null);

  useEffect(() => {
    if (!open || detail) return;
    let live = true;
    loadDetail(turn.turn_id)
      .then((rows) => live && setDetail({ rows }))
      .catch(() => live && setDetail({ failed: true }));
    return () => {
      live = false;
    };
  }, [open, detail, loadDetail, turn.turn_id]);

  const meta = [timeOf(turn.at, locale), turn.by_name, t("sectionCount", { count: turn.sections.length })].filter(Boolean).join(" · ");
  const gone = turn.sections.filter((id) => sectionName(id) === undefined).length;

  return (
    <li className={`rounded-inner px-2.5 py-1.5 flex flex-col gap-1 ${open ? "bg-primary-soft" : "bg-surface-container-lowest"}`}>
      <button type="button" aria-expanded={open} onClick={onToggle} className="text-left flex flex-col gap-0.5 cursor-pointer">
        <span className="text-body font-semibold text-on-surface break-words">
          {label}
          {turn.undone && <span className="ml-1.5 text-caption font-normal text-on-surface-subtle">{t("undone")}</span>}
        </span>
        <span className="text-caption text-on-surface-subtle">{meta}</span>
        {turn.summary.slice(0, SUMMARY_LIMIT).map((row, i) => (
          <span key={i} className="text-caption text-on-surface-variant break-words">
            {row.title_vi}
          </span>
        ))}
        {turn.summary.length > SUMMARY_LIMIT && <span className="text-caption text-on-surface-subtle">{t("more", { count: turn.summary.length - SUMMARY_LIMIT })}</span>}
      </button>
      {open && (
        <div className="flex flex-col gap-1 pt-1">
          {gone > 0 && <span className="text-caption text-on-surface-subtle">{t("sectionGone", { count: gone })}</span>}
          {detail === null && <span className="text-caption text-on-surface-subtle italic">{t("loading")}</span>}
          {detail && "failed" in detail && <span className="text-caption text-on-surface-subtle">{t("detailFailed")}</span>}
          {detail && "rows" in detail && (
            <ul className="flex flex-col gap-0.5">
              {detail.rows.slice(0, DETAIL_LIMIT).map((row) => (
                <li key={`${row.seq}:${row.path}`} className="text-caption text-on-surface leading-relaxed break-words">
                  {describeChange(row, locale)}
                </li>
              ))}
              {detail.rows.length > DETAIL_LIMIT && <li className="text-caption text-on-surface-subtle">{t("more", { count: detail.rows.length - DETAIL_LIMIT })}</li>}
            </ul>
          )}
        </div>
      )}
    </li>
  );
}
