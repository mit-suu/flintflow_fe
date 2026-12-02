"use client";

import { useTranslations } from "next-intl";
import type { ScreenDetailStatus, Spine } from "@/types/spine";
import { screenLoopOrder } from "@/lib/constants/step-registry";

interface ScreenQueuePanelProps {
  spine: Pick<Spine, "screens" | "progress">;
  onMarkPlaceholder: (screenId: string) => void;
  busy?: boolean;
}

/** Kiểu chip theo trạng thái; nhãn ở `workspace.screenQueue.status.<trạng thái>`. */
const STATUS_STYLE: Record<ScreenDetailStatus, string> = {
  pending: "bg-surface-container-high text-on-surface-variant",
  in_progress: "bg-primary-soft text-primary",
  signed_off: "bg-success-soft text-success",
  placeholder: "bg-accent-gold-soft text-accent-gold-text",
};


/** Hàng đợi vòng S-5 (Phases §6.2): màn pending đi tiếp; "Để lại" đánh dấu placeholder (cắt theo độ sâu). */
export default function ScreenQueuePanel({ spine, onMarkPlaceholder, busy = false }: ScreenQueuePanelProps) {
  const t = useTranslations("workspace.screenQueue");
  // P06: cùng thứ tự vòng S-5 với thanh tiến độ (theo số màn)
  const screens = screenLoopOrder(spine.screens);
  if (screens.length === 0) {
    return <div className="text-body text-on-surface-subtle italic px-3 py-2">{t("empty")}</div>;
  }
  return (
    <ul className="flex flex-col gap-1.5" aria-label={t("aria")}>
      {screens.map((screen) => {
        const isCursor = spine.progress.screen_cursor === screen.id;
        return (
          <li key={screen.id} className={`flex items-center gap-2 px-3 py-2 rounded-control ${isCursor ? "bg-primary-soft" : "bg-surface-container-low"}`}>
            <span className="font-mono text-caption text-on-surface-muted">{screen.id}</span>
            <span className="text-body font-semibold text-on-surface flex-1 truncate">{screen.name}</span>
            <span className={`text-caption font-bold px-2 py-0.5 rounded-full ${STATUS_STYLE[screen.detail_status]}`}>
              {t(`status.${screen.detail_status}`)}
            </span>
            {screen.detail_status === "pending" && !isCursor && (
              <button
                type="button"
                disabled={busy}
                title={t("markPlaceholderHint")}
                onClick={() => onMarkPlaceholder(screen.id)}
                className="text-caption font-bold text-accent-gold-text hover:underline disabled:opacity-50 cursor-pointer"
              >
                {t("markPlaceholder")}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
