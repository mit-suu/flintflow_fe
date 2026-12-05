"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import type { BatchAction, EditedItem, Migration } from "@/types/template-migration";

const decisionOf = (m: Migration, id: string): string | undefined => m.decisions.find((d) => d.id === id)?.choice;

/** Đổi ngược: mục đã sửa sau lần đổi trước, chọn Giữ / Bỏ từng mục hoặc cả nhóm. Đặt trên hai cột của tab Ghép mục. */
export default function EditedGroup({ items, migration, busy, onChoose, onBatch }: { items: EditedItem[]; migration: Migration; busy: boolean; onChoose: (id: string, choice: string) => void; onBatch: (batch: BatchAction) => void }) {
  const t = useTranslations("mode1.templateMigration.review");
  const group = useId();
  return (
    <section aria-label={t("editedTitle", { count: items.length })} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <h4 className="min-w-[200px] flex-1 text-body font-extrabold text-on-surface">{t("editedTitle", { count: items.length })}</h4>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onBatch("keep_all")}>
          {t("keepAll")}
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onBatch("discard_all")}>
          {t("discardAll")}
        </Button>
      </div>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => {
          const value = decisionOf(migration, item.id) ?? item.default;
          const name = `${group}-${item.id}`;
          return (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control bg-surface-container-low px-3 py-2">
              <div className="flex min-w-[200px] flex-1 flex-col">
                <span className="break-words text-body font-semibold text-on-surface">{item.heading_text}</span>
                <span className="text-caption text-on-surface-muted">{t("editedMeta", { count: item.changes })}</span>
              </div>
              <div role="radiogroup" aria-label={item.heading_text} className="flex gap-1 rounded-full bg-surface-container-high p-1">
                {(["keep", "discard"] as const).map((choice) => (
                  <label key={choice} className={`cursor-pointer rounded-full px-3 py-1 text-body font-bold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary ${value === choice ? "bg-surface-container-lowest text-on-surface shadow-sm" : "text-on-surface-variant"}`}>
                    <input type="radio" name={name} value={choice} checked={value === choice} disabled={busy} onChange={() => onChoose(item.id, choice)} className="sr-only" />
                    {t(choice)}
                  </label>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
