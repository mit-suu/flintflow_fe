"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { tableRequests, type ReviewRequest, type TableRow } from "../review-model";
import { PickBox, SelAction, SelectionBar, toggled } from "./controls";
import TablePreview from "./TablePreview";

/** Ba cách xếp hiện trên thẻ, chỉ cách nào có trong `choices` của bảng. */
const WAYS = ["map_by_header", "keep_old_table", "ai_resolve"] as const;

/** Tab Bảng đổi cột: mỗi bảng một thẻ có nhóm nút cách xếp + xem trước đầu bảng; tích nhiều bảng rồi chọn cách xếp một lần. */
export default function TablesTab({ rows, busy, run }: { rows: TableRow[]; busy: boolean; run: (requests: ReviewRequest[]) => Promise<unknown> }) {
  const t = useTranslations("mode1.templateMigration.review.tables");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const picked = rows.filter((r) => selected.has(r.id));
  const toggle = (keys: string[], on: boolean) => setSelected((prev) => toggled(prev, keys, on));
  const choose = (ids: string[], choice: string, clear = false) => {
    if (clear) setSelected(new Set());
    void run(tableRequests(ids, choice));
  };
  const bulkWays = WAYS.filter((w) => picked.length > 0 && picked.every((r) => r.choices.includes(w)));

  if (!rows.length) return <p className="mx-auto max-w-[920px] py-6 text-body text-on-surface-muted">{t("empty")}</p>;
  return (
    <div className="relative mx-auto flex max-w-[920px] flex-col gap-3 pb-20">
      <p className="text-body text-on-surface-variant">{t("lead")}</p>
      <div className="flex items-center gap-2 px-0.5">
        <PickBox checked={picked.length === rows.length} indeterminate={picked.length > 0} onChange={(v) => toggle(rows.map((r) => r.id), v)} label={t("pickAll")} />
        <b className="text-body font-bold text-on-surface">{t("groupTitle")}</b>
        <span className="text-caption font-semibold text-on-surface-muted">{rows.length}</span>
      </div>
      {rows.map((row) => {
        const on = selected.has(row.id);
        return (
          <article key={row.id} data-table={row.id} className={`flex flex-col gap-3 rounded-card p-4 shadow-[0_1px_2px_rgba(25,24,23,0.08)] ${on ? "bg-review-picked" : "bg-surface-container-lowest"}`}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <PickBox checked={on} onChange={(v) => toggle([row.id], v)} label={t("pick", { title: row.title })} />
              <h4 className="min-w-[160px] flex-1 break-words text-body font-bold text-on-surface">
                {row.title}
                {row.undecided && <span className="ml-2 text-caption font-bold text-accent-gold-text">{t("undecided")}</span>}
              </h4>
              <div role="radiogroup" aria-label={t("waysLabel", { title: row.title })} className="flex flex-wrap gap-1 rounded-full bg-surface-container-high p-1">
                {WAYS.filter((w) => row.choices.includes(w)).map((w) => (
                  <label key={w} className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-body font-bold ${row.value === w ? "bg-surface-container-lowest text-on-surface shadow-sm" : "text-on-surface-variant hover:text-on-surface"}`}>
                    <input type="radio" name={`table-${row.id}`} value={w} checked={row.value === w} disabled={busy} onChange={() => choose([row.id], w)} className="sr-only" />
                    {t(`ways.${w}`)}
                    {row.aiChoices.includes(w) && <span className="rounded-full bg-primary-soft px-1.5 text-[11px] font-bold text-primary">{t("credit")}</span>}
                  </label>
                ))}
              </div>
            </div>
            <TablePreview row={row} value={row.value} />
          </article>
        );
      })}
      {picked.length > 0 && (
        <SelectionBar label={t("selected", { count: picked.length })} onClear={() => setSelected(new Set())} className="sticky bottom-4 mx-auto w-max">
          {bulkWays.map((w) => (
            <SelAction key={w} tone={w === "ai_resolve" ? "ai" : "ok"} cost={w === "ai_resolve" ? t("credit") : undefined} disabled={busy} onClick={() => choose(picked.map((r) => r.id), w, true)}>
              {t(`ways.${w}`)}
            </SelAction>
          ))}
        </SelectionBar>
      )}
    </div>
  );
}
