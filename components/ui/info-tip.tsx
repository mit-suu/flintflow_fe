"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/shadcn/tooltip";

const CONTENT = "max-w-[280px] bg-inverse-surface text-inverse-on-surface [&_svg]:bg-inverse-surface [&_svg]:fill-inverse-surface";

/**
 * Câu giải thích không cần đọc mỗi lần: icon (i) cạnh tiêu đề, rê chuột / focus bàn phím mới hiện. Trình đọc màn hình đọc câu đó
 * qua nhãn của nút, không phải rê chuột.
 */
export default function InfoTip({ text, className = "" }: { text: string; className?: string }) {
  const t = useTranslations("common");
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={`${t("moreInfo")}: ${text}`}
          className={`inline-grid place-items-center size-5 shrink-0 rounded-full text-on-surface-muted hover:text-on-surface cursor-help focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`.trim()}
        >
          <Icon name="info" size={14} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} collisionPadding={8} className={CONTENT}>
        {text}
      </TooltipContent>
    </Tooltip>
  );
}

/** Lý do một nút đang tắt: bọc nút (span nhận rê chuột thay cho nút disabled), hiện lý do khi rê / focus. */
export function DisabledReasonTip({ reason, children }: { reason: string | null; children: ReactNode }) {
  if (!reason) return <>{children}</>;
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <span tabIndex={0} aria-label={reason} className="inline-flex w-fit rounded-control focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6} collisionPadding={8} className={CONTENT}>
        {reason}
      </TooltipContent>
    </Tooltip>
  );
}
