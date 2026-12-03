"use client";

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import type { Bin } from "../review-model";
import { dropZone, type DropHandlers } from "./drop-zone";

/** Rê thẻ đang kéo lên nút bao lâu thì tự cuộn tới phần cuối. */
const HOVER_SCROLL_MS = 600;

interface JumpButtonsProps {
  counts: Record<Bin, number>;
  /** Phần cuối tài liệu đã hiện trên màn ⇒ ẩn nút. */
  hidden: boolean;
  drop: DropHandlers;
  onJump: (bin: Bin) => void;
}

/** Hai nút dính đáy cột Mẫu mới: bấm ⇒ cuộn tới phần cuối; rê thẻ lên 600 ms ⇒ tự cuộn; thả lên nút ⇒ đặt luôn. */
export default function JumpButtons({ counts, hidden, drop, onJump }: JumpButtonsProps) {
  const t = useTranslations("mode1.templateMigration.review.place");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);
  const reason = (r: string) => t(`reasons.${r}` as "reasons.taken");

  return (
    <div aria-hidden={hidden} className={`pointer-events-none sticky bottom-3 z-10 ml-auto flex w-max flex-col items-stretch gap-1.5 px-2 transition-[opacity,transform] duration-200 motion-reduce:transition-none ${hidden ? "translate-y-2 opacity-0" : ""}`}>
      {(["keep_custom", "drop_from_print"] as const).map((bin) => {
        const zone = dropZone(bin, drop, reason);
        return (
          <button
            key={bin}
            type="button"
            tabIndex={hidden ? -1 : 0}
            title={zone.title ?? t("jumpTitle")}
            onClick={() => onJump(bin)}
            {...zone.props}
            onDragEnter={() => {
              stop();
              timer.current = setTimeout(() => onJump(bin), HOVER_SCROLL_MS);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) stop();
              zone.props.onDragLeave(e);
            }}
            onDrop={(e) => {
              stop();
              zone.props.onDrop(e);
            }}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-[9px] text-body font-bold text-on-surface shadow-[0_4px_14px_rgba(25,24,23,0.16)] transition-[background-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${hidden ? "" : "pointer-events-auto"} ${drop.over === bin ? "bg-primary-fixed" : "bg-surface-container-lowest hover:bg-primary-soft"} ${drop.check && zone.state === "ok" ? "shadow-[0_0_0_2px_var(--color-primary),0_4px_14px_rgba(25,24,23,0.16)]" : ""}`}
          >
            <Icon name="arrow-up" size={14} weight="bold" className="rotate-180 text-primary" />
            {t(`bins.${bin}.jump`)}
            <span className="font-bold text-on-surface-muted">· {counts[bin]}</span>
          </button>
        );
      })}
    </div>
  );
}
