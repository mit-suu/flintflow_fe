"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import SearchInput from "@/components/ui/SearchInput";
import { fold } from "../review-model";

export interface PickerOption {
  target: string;
  label: string;
  /** Mục BE gợi ý cho thẻ này. */
  suggested?: boolean;
  /** Tiêu đề nhóm của lựa chọn; đổi nhóm thì hiện tiêu đề mới. */
  group?: string;
  /** Loại con (thụt vào dưới loại cha). */
  sub?: boolean;
  /** Dòng phụ dưới nhãn (vd "Gộp chung với …"). */
  hint?: string;
}

interface MoveToPickerProps {
  title: string;
  options: PickerOption[];
  anchor: HTMLElement;
  onPick: (target: string) => void;
  onClose: () => void;
  /** Nhãn / gợi ý ô tìm; thiếu ⇒ nhãn của màn đổi mẫu. */
  searchLabel?: string;
}

const WIDTH = 360;
const MAX_H = 380;

/**
 * "Chuyển tới…" bằng bàn phím (thay kéo thả, chạm cũng dùng được): ô tìm + các chỗ hợp lệ cho thẻ. Mũi tên lên / xuống đi trong danh
 * sách, Enter chọn, Esc đóng và trả focus về thẻ.
 */
export default function MoveToPicker({ title, options, anchor, onPick, onClose, searchLabel }: MoveToPickerProps) {
  const t = useTranslations("mode1.templateMigration.review.place.picker");
  const [query, setQuery] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const [pos] = useState(() => {
    const r = anchor.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, window.innerWidth - WIDTH - 8));
    const below = window.innerHeight - r.bottom > MAX_H;
    return below ? { left, top: r.bottom + 6 } : { left, bottom: window.innerHeight - r.top + 6 };
  });
  const shown = options.filter((o) => !query.trim() || fold(o.label).includes(fold(query)));

  useEffect(() => {
    box.current?.querySelector("input")?.focus();
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onClose]);

  const close = () => {
    onClose();
    anchor.focus();
  };
  const move = (from: HTMLElement, step: number) => {
    const items = [...(box.current?.querySelectorAll<HTMLButtonElement>("[data-opt]") ?? [])];
    const at = items.indexOf(from as HTMLButtonElement);
    items[Math.max(0, Math.min(items.length - 1, at + step))]?.focus();
  };

  return createPortal(
    <div
      ref={box}
      role="dialog"
      aria-label={title}
      style={{ width: WIDTH, maxHeight: MAX_H, ...pos }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          close();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const target = e.target as HTMLElement;
          if (target.tagName === "INPUT") (box.current?.querySelector<HTMLButtonElement>("[data-opt]"))?.focus();
          else move(target, e.key === "ArrowDown" ? 1 : -1);
        }
      }}
      className="fixed z-[60] flex flex-col gap-1.5 rounded-card bg-surface-container-lowest p-2 shadow-[0_12px_32px_rgba(25,24,23,0.16)]"
    >
      <p className="px-2 pt-1 text-caption font-bold text-on-surface-variant">{title}</p>
      <SearchInput value={query} onChange={setQuery} label={searchLabel ?? t("search")} placeholder={searchLabel ?? t("search")} />
      <ul aria-label={t("label")} className="ff-scroll flex flex-col overflow-auto">
        {shown.map((o, i) => (
          <li key={`${o.group ?? ""}:${o.target}`}>
            {o.group && o.group !== shown[i - 1]?.group && <p className="px-2 pt-2 pb-0.5 text-[11px] font-extrabold tracking-wide text-on-surface-muted uppercase">{o.group}</p>}
            <button type="button" data-opt onClick={() => onPick(o.target)} className={`flex w-full cursor-pointer items-center gap-2 rounded-inner py-1.5 pr-2 text-left text-body hover:bg-primary-soft focus-visible:bg-primary-soft focus-visible:outline-none ${o.sub ? "pl-6 text-on-surface-variant" : "pl-2 text-on-surface"}`}>
              <span className="min-w-0 flex-1 break-words">
                {o.label}
                {o.hint && <span className="block text-[11px] text-on-surface-muted">{o.hint}</span>}
              </span>
              {o.suggested && <span className="text-[11px] font-bold text-primary">{t("suggested")}</span>}
            </button>
          </li>
        ))}
        {shown.length === 0 && <li className="px-2 py-1.5 text-caption text-on-surface-muted">{t("empty")}</li>}
      </ul>
    </div>,
    document.body
  );
}
