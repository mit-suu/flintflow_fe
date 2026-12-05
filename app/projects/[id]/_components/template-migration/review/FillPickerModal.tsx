"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Modal from "@/components/ui/Modal";
import SearchInput from "@/components/ui/SearchInput";
import { fold } from "../review-model";
import type { FillGroup } from "./fill-groups";

interface FillPickerModalProps {
  title: string;
  groups: FillGroup[];
  value: string;
  suggested: ReadonlySet<string>;
  onPick: (id: string) => void;
  onClose: () => void;
}

/** Modal chọn loại nội dung: 6 nhóm hiện hết trên lưới, phần nhỏ thụt dưới loại cha; ô tìm làm mờ loại không khớp. */
export default function FillPickerModal({ title, groups, value, suggested, onPick, onClose }: FillPickerModalProps) {
  const t = useTranslations("mode1.templateMigration.review.fill");
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const hit = (label: string) => !query.trim() || fold(label).includes(fold(query));

  useEffect(() => {
    box.current?.querySelector("input")?.focus();
  }, []);

  return (
    <Modal open onClose={onClose} title={t("modalTitle", { title })} size="xl">
      <div ref={box} className="flex flex-col gap-4">
        <SearchInput value={query} onChange={setQuery} label={t("search")} placeholder={t("search")} />
        <div className="grid grid-cols-2 gap-x-5 gap-y-4 min-[760px]:grid-cols-3">
          {groups.map((g) => (
            <section key={g.key} aria-label={t(`groups.${g.key}`)} className="flex flex-col gap-0.5">
              <h3 className="px-2 pb-1 text-caption font-bold uppercase tracking-wide text-on-surface-muted">{t(`groups.${g.key}`)}</h3>
              {g.kinds.map((k) => {
                const on = k.id === value;
                return (
                  <button
                    key={k.id}
                    type="button"
                    data-kind={k.id}
                    aria-pressed={on}
                    data-dim={hit(k.label) ? undefined : ""}
                    onClick={() => onPick(k.id)}
                    className={`flex cursor-pointer items-center gap-2 rounded-inner py-1.5 pr-2 text-left text-body transition-opacity focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${k.parent ? "pl-6" : "pl-2"} ${on ? "bg-primary font-bold text-on-primary" : "text-on-surface hover:bg-primary-soft"} ${hit(k.label) ? "" : "opacity-30"}`}
                  >
                    <span className="min-w-0 flex-1 break-words">{k.label}</span>
                    {suggested.has(k.id) && <span className={`text-[11px] font-bold ${on ? "text-on-primary" : "text-primary"}`}>{t("suggestedTag")}</span>}
                  </button>
                );
              })}
            </section>
          ))}
        </div>
      </div>
    </Modal>
  );
}
