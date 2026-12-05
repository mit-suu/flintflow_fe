"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useSectionOptions } from "@/components/org-template/mapping-review";
import type { MappingEdit } from "@/types/template-migration";
import { approveFillEdits, fillEdit, type FillRow } from "../review-model";
import { PickBox, SelAction, SelectionBar, toggled } from "./controls";
import FillCombo from "./FillCombo";
import { fillGroups } from "./fill-groups";

interface FillTabProps {
  rows: FillRow[];
  /** File mẫu riêng của dự án, đổi xuôi: sửa được. Mẫu tổ chức chỉ xem (ẩn ô chọn và ô tích). */
  editable: boolean;
  busy: boolean;
  onEdit: (edits: MappingEdit[]) => void;
}

/** Tab "Mục điền nội dung gì": nhóm chưa chắc (vàng, duyệt / đổi), rồi nhóm điền đúng gập lại. Không chặn Tiếp tục. */
export default function FillTab({ rows, editable, busy, onEdit }: FillTabProps) {
  const t = useTranslations("mode1.templateMigration.review.fill");
  const options = useSectionOptions();
  const groups = useMemo(() => fillGroups(options, t("nothing")), [options, t]);
  const labelOf = (id: string) => groups.flatMap((g) => g.kinds).find((k) => k.id === id)?.label ?? id;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const uncertain = rows.filter((r) => r.uncertain);
  const done = rows.filter((r) => !r.uncertain);
  const picked = uncertain.filter((r) => selected.has(r.key));
  const toggle = (keys: string[], on: boolean) => setSelected((prev) => toggled(prev, keys, on));
  const approve = (list: FillRow[]) => {
    setSelected(new Set());
    onEdit(approveFillEdits(list));
  };
  const nameOf = (r: FillRow) => [r.number, r.title].filter(Boolean).join(" ");
  const combo = (r: FillRow) => <FillCombo row={r} groups={groups} disabled={busy} onPick={(id) => onEdit([fillEdit(r.key, id)])} />;

  return (
    <div className="relative mx-auto flex max-w-[920px] flex-col gap-4 pb-20">
      <p className="text-body text-on-surface-variant">{t("lead")}</p>
      {!editable && <p className="text-caption text-on-surface-muted">{t("locked")}</p>}

      {uncertain.length > 0 && (
        <section aria-label={t("uncertain")} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 px-0.5 pb-1">
            {editable && <PickBox checked={picked.length === uncertain.length} indeterminate={picked.length > 0} onChange={(v) => toggle(uncertain.map((r) => r.key), v)} label={t("pickAll")} />}
            <b className="text-body font-bold text-on-surface">{t("uncertain")}</b>
            <span className="text-caption font-semibold text-on-surface-muted">{uncertain.length}</span>
            {editable && picked.length === 0 && (
              <button type="button" disabled={busy} onClick={() => approve(uncertain)} className="ml-auto cursor-pointer text-caption font-bold text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50">
                {t("approveAll")}
              </button>
            )}
          </div>
          {uncertain.map((r) => {
            const top = r.alternatives[0];
            return (
              <article key={r.key} data-fill-row={r.key} className={`flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control py-2.5 pr-3 pl-2.5 shadow-[0_1px_2px_rgba(25,24,23,0.08)] ${selected.has(r.key) ? "bg-review-guess-strong" : "bg-review-guess"}`}>
                {editable && <PickBox checked={selected.has(r.key)} onChange={(v) => toggle([r.key], v)} label={t("pick", { title: nameOf(r) })} />}
                <div className="flex min-w-[200px] flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline gap-1.5 text-body font-semibold text-on-surface">
                    {r.number && <span className="text-caption font-medium text-on-surface-muted">{r.number}</span>}
                    <span className="break-words">{r.title}</span>
                  </span>
                  <span className="text-caption text-accent-gold-text">{top ? t("because", { reason: t("sameName", { title: top.matched_title }) }) : t("unsure")}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-caption font-semibold text-on-surface-variant">{t("fillWith")}</span>
                  {editable ? combo(r) : <b className="text-body text-on-surface">{labelOf(r.sectionId)}</b>}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {done.length > 0 && (
        <details className="group rounded-card bg-surface-container-lowest px-4 py-3">
          <summary className="cursor-pointer text-body font-bold text-on-surface">
            {t("done", { count: done.length })} <span className="text-caption font-normal text-on-surface-muted">· {t("doneHint")}</span>
          </summary>
          <ul className="mt-2 flex flex-col">
            {done.map((r) => (
              <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5">
                <span className="min-w-[200px] flex-1 break-words text-body text-on-surface">{nameOf(r)}</span>
                <span className="text-caption text-on-surface-muted">{t("fillWithLower")}</span>
                {editable ? combo(r) : <b className="text-body text-on-surface">{labelOf(r.sectionId)}</b>}
              </li>
            ))}
          </ul>
        </details>
      )}

      {picked.length > 0 && (
        <SelectionBar label={t("selected", { count: picked.length })} onClear={() => setSelected(new Set())} className="sticky bottom-4 mx-auto w-max">
          <SelAction tone="ok" disabled={busy} onClick={() => approve(picked)}>
            {t("approveN", { count: picked.length })}
          </SelAction>
        </SelectionBar>
      )}
    </div>
  );
}
