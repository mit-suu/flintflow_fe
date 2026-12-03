"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";

/** Tập đã chọn sau khi tích / bỏ tích một nhóm khoá (chọn hàng loạt ở cả 3 tab). */
export const toggled = (prev: ReadonlySet<string>, keys: readonly string[], on: boolean): Set<string> => {
  const next = new Set(prev);
  for (const k of keys) {
    if (on) next.add(k);
    else next.delete(k);
  }
  return next;
};

/** Ô tích phẳng của màn Xem lại: có trạng thái gạch (chọn một phần nhóm). */
export function PickBox({ checked, indeterminate = false, onChange, label, className }: { checked: boolean; indeterminate?: boolean; onChange: (checked: boolean) => void; label: string; className?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);
  return (
    <span className={`relative inline-grid size-[18px] shrink-0 place-items-center ${className ?? ""}`}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        aria-label={label}
        onChange={(e) => onChange(e.target.checked)}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="peer absolute inset-0 m-0 cursor-pointer appearance-none rounded-[5px] bg-surface-container-lowest shadow-[inset_0_0_0_1.5px_var(--color-on-surface-subtle)] transition-[background-color,box-shadow] hover:shadow-[inset_0_0_0_1.5px_var(--color-primary)] checked:bg-primary checked:shadow-none indeterminate:bg-primary indeterminate:shadow-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      />
      <Icon name="check" size={12} weight="bold" className="pointer-events-none relative hidden text-on-primary peer-checked:block" />
      <span aria-hidden className="pointer-events-none relative hidden h-0.5 w-2 rounded-full bg-on-primary peer-indeterminate:block" />
    </span>
  );
}

/** Công tắc bật / tắt nhỏ (nhãn đặt cạnh qua `<label>`). */
export function Switch({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <input
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="relative m-0 h-[18px] w-[30px] shrink-0 cursor-pointer appearance-none rounded-full bg-surface-dim transition-colors checked:bg-primary after:absolute after:top-0.5 after:left-0.5 after:size-3.5 after:rounded-full after:bg-surface-container-lowest after:shadow-sm after:transition-transform checked:after:translate-x-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    />
  );
}

/** Tay nắm kéo (6 chấm). */
export function Grip({ className }: { className?: string }) {
  return (
    <svg width="12" height="16" viewBox="0 0 12 16" fill="currentColor" aria-hidden className={`shrink-0 ${className ?? ""}`}>
      {[3, 8, 13].flatMap((y) => [3, 9].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.4" />))}
    </svg>
  );
}

/** Thanh chọn tối nổi ở đáy: "N đã chọn" · các nút · ×. */
export function SelectionBar({ label, labelTitle, onClear, children, className }: { label: string; labelTitle?: string; onClear: () => void; children: React.ReactNode; className?: string }) {
  const t = useTranslations("mode1.templateMigration.review.place");
  return (
    <div role="toolbar" aria-label={label} className={`z-10 flex items-center gap-1.5 whitespace-nowrap rounded-control bg-review-selbar py-1.5 pr-1.5 pl-3.5 text-body text-on-primary shadow-[0_10px_28px_rgba(25,24,23,0.28)] ${className ?? ""}`}>
      <span title={labelTitle} className="pr-1.5 font-medium text-on-primary/70">
        {label}
      </span>
      {children}
      <span aria-hidden className="mx-1 h-[18px] w-px bg-on-primary/20" />
      <button type="button" onClick={onClear} aria-label={t("clear")} title={t("clear")} className="grid size-[30px] cursor-pointer place-items-center rounded-inner text-on-primary/70 hover:bg-on-primary/10 hover:text-on-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}

/**
 * Nút trên thanh chọn. `ok` = nút trắng (duyệt / xếp, miễn phí), `ai` = nút tím kèm "tính credit", `plain` = nút chữ cho việc phụ.
 * `onSpot` báo rê / focus vào nút để nơi gọi làm nổi đúng các thẻ bị tác động. `check = false` bỏ dấu ✓ của nút trắng (việc chính
 * không phải duyệt); `spotHover` = rê / focus thì nút nền tím.
 */
export function SelAction({ tone, cost, onClick, onSpot, title, disabled, check = true, spotHover = false, children }: { tone: "ok" | "ai" | "plain"; cost?: string; onClick: () => void; onSpot?: (on: boolean) => void; title?: string; disabled?: boolean; check?: boolean; spotHover?: boolean; children: React.ReactNode }) {
  const look =
    tone === "ok"
      ? "bg-surface-container-lowest text-review-selbar hover:bg-surface-container-high"
      : tone === "ai"
        ? "bg-primary text-on-primary hover:bg-primary-hover"
        : "bg-transparent text-on-primary hover:bg-on-primary/10";
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      onMouseEnter={() => onSpot?.(true)}
      onMouseLeave={() => onSpot?.(false)}
      onFocus={() => onSpot?.(true)}
      onBlur={() => onSpot?.(false)}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[9px] px-3 py-[7px] font-bold disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${look} ${spotHover ? "hover:!bg-primary hover:!text-on-primary focus-visible:!bg-primary focus-visible:!text-on-primary" : ""}`}
    >
      {tone === "ok" && check && <Icon name="check" size={15} weight="bold" />}
      {children}
      {cost && (
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-on-primary/75">
          <span aria-hidden className="h-3.5 w-px bg-on-primary/30" />
          {cost}
        </span>
      )}
    </button>
  );
}

/** Dòng hướng dẫn nền tím nhạt, bấm × để ẩn (trong phiên). */
export function HintBox({ text, hideLabel }: { text: string; hideLabel: string }) {
  const [open, setOpen] = useState(true);
  if (!open) return null;
  return (
    <div className="mx-1 mb-2.5 flex items-start gap-2 rounded-control bg-primary-soft py-2 pr-2 pl-2.5 text-caption leading-normal text-on-surface-variant">
      <Icon name="info" size={16} className="mt-px text-primary" />
      <span className="flex-1">{text}</span>
      <button type="button" aria-label={hideLabel} title={hideLabel} onClick={() => setOpen(false)} className="grid size-6 cursor-pointer place-items-center rounded-md text-on-surface-muted hover:bg-on-surface/5 hover:text-on-surface">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
}
