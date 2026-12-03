"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { fold, type FillRow } from "../review-model";
import { NOTHING, parentLabel, type FillGroup } from "./fill-groups";
import FillPickerModal from "./FillPickerModal";

const MAX_ALTERNATIVES = 3;

interface FillComboProps {
  row: FillRow;
  groups: FillGroup[];
  disabled: boolean;
  onPick: (sectionId: string) => void;
}

/**
 * Ô "Điền bằng" gọn: mở ra là gợi ý (loại đang chọn + tối đa 3 loại BE đề xuất, kèm lý do), "Không điền gì", và "Không đúng? Chọn
 * loại khác…" mở modal đủ 6 nhóm. Gõ vào ô ⇒ tìm trong mọi loại.
 */
export default function FillCombo({ row, groups, disabled, onPick }: FillComboProps) {
  const t = useTranslations("mode1.templateMigration.review.fill");
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const all = groups.flatMap((g) => g.kinds);
  const labelOf = (id: string) => all.find((k) => k.id === id)?.label ?? id;
  const name = [row.number, row.title].filter(Boolean).join(" ");
  const alternatives = row.alternatives.filter((a) => a.section_id !== row.sectionId).slice(0, MAX_ALTERNATIVES);
  const suggestions = [{ id: row.sectionId, reason: row.alternatives.find((a) => a.section_id === row.sectionId)?.matched_title ?? null }, ...alternatives.map((a) => ({ id: a.section_id, reason: a.matched_title }))].filter((s) => s.id !== NOTHING);
  const found = query.trim() ? all.filter((k) => fold(k.label).includes(fold(query))) : null;

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);

  const pick = (id: string) => {
    setOpen(false);
    setQuery("");
    setModal(false);
    if (id !== row.sectionId) onPick(id);
    input.current?.focus();
  };
  const sub = (id: string) => {
    const parent = parentLabel(groups, id);
    return parent ? t("partOf", { parent }) : null;
  };
  const option = (id: string, hint: string | null, key = id) => (
    <li key={key} role="option" aria-selected={id === row.sectionId}>
      <button type="button" data-fill={id} onClick={() => pick(id)} className={`flex w-full cursor-pointer flex-col rounded-inner px-2.5 py-1.5 text-left hover:bg-primary-soft focus-visible:bg-primary-soft focus-visible:outline-none ${id === row.sectionId ? "font-bold text-primary" : "text-on-surface"}`}>
        <span className="text-body">{labelOf(id)}</span>
        {(hint || sub(id)) && <span className="text-caption font-normal text-on-surface-muted">{[hint, sub(id)].filter(Boolean).join(" · ")}</span>}
      </button>
    </li>
  );

  return (
    <div ref={wrap} className="relative w-full max-w-[320px]">
      <div className="flex items-center gap-1.5 rounded-control bg-surface-container-lowest px-2.5 py-1.5 shadow-[inset_0_0_0_1px_var(--color-surface-dim)] focus-within:shadow-[inset_0_0_0_2px_var(--color-primary)]">
        <input
          ref={input}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label={t("comboLabel", { title: name })}
          disabled={disabled}
          value={open ? query : labelOf(row.sectionId)}
          placeholder={labelOf(row.sectionId)}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              setQuery("");
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              requestAnimationFrame(() => wrap.current?.querySelector<HTMLButtonElement>("[data-fill]")?.focus());
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-body font-semibold text-on-surface outline-none disabled:cursor-not-allowed"
        />
        <Icon name="chevron-down" size={14} className="text-on-surface-muted" />
      </div>
      {open && !disabled && (
        <ul
          id={listId}
          role="listbox"
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setOpen(false);
              input.current?.focus();
            } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              const items = [...(wrap.current?.querySelectorAll<HTMLButtonElement>("[data-fill], [data-more]") ?? [])];
              const at = items.indexOf(document.activeElement as HTMLButtonElement);
              items[Math.max(0, Math.min(items.length - 1, at + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
            }
          }}
          className="ff-scroll absolute top-full left-0 z-30 mt-1 flex max-h-80 w-full min-w-[280px] flex-col overflow-auto rounded-control bg-surface-container-lowest p-1.5 shadow-[0_12px_32px_rgba(25,24,23,0.16)]"
        >
          {found ? (
            <>
              {found.map((k) => option(k.id, null))}
              {found.length === 0 && <li className="px-2.5 py-1.5 text-caption text-on-surface-muted">{t("noResult")}</li>}
            </>
          ) : (
            <>
              <li className="px-2.5 pt-1 pb-0.5 text-caption font-bold text-on-surface-muted">{t("suggestions")}</li>
              {suggestions.map((s) => option(s.id, s.reason ? t("sameName", { title: s.reason }) : null))}
              {option(NOTHING, t("nothingHint"), "nothing")}
              <li>
                <button type="button" data-more onClick={() => { setOpen(false); setModal(true); }} className="w-full cursor-pointer rounded-inner px-2.5 py-1.5 text-left text-body font-bold text-primary hover:bg-primary-soft focus-visible:bg-primary-soft focus-visible:outline-none">
                  {t("more")}
                </button>
              </li>
            </>
          )}
        </ul>
      )}
      {modal && <FillPickerModal title={name} groups={groups} value={row.sectionId} suggested={new Set(suggestions.map((s) => s.id))} onPick={pick} onClose={() => { setModal(false); input.current?.focus(); }} />}
    </div>
  );
}
