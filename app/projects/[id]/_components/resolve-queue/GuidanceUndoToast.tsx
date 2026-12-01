"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";

/** Thời gian hiện nút Hoàn tác sau khi xoá đoạn (ms). */
export const GUIDANCE_UNDO_MS = 10_000;

interface GuidanceUndoToastProps {
  /** Đang hoàn tác ⇒ khoá nút. */
  busy: boolean;
  onUndo: () => void;
  onClose: () => void;
}

/**
 * Sau khi bấm "Xoá đoạn này" trên cờ đoạn nghi chữ hướng dẫn của mẫu: dòng "Đã xoá đoạn - Hoàn tác" vài giây (lỡ tay thì lấy lại
 * đoạn). Cùng kiểu toast của trang, tự đóng sau `GUIDANCE_UNDO_MS`.
 */
export default function GuidanceUndoToast({ busy, onUndo, onClose }: GuidanceUndoToastProps) {
  const t = useTranslations("workspace.resolveQueue.guidance");
  useEffect(() => {
    if (busy) return;
    const id = window.setTimeout(onClose, GUIDANCE_UNDO_MS);
    return () => window.clearTimeout(id);
  }, [busy, onClose]);
  return (
    <div
      role="status"
      className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-[#191817] text-white text-body font-semibold px-4 py-2 rounded-full shadow-[0_10px_30px_rgba(0,0,0,0.25)] flex items-center gap-3"
    >
      <span>{t("removed")}</span>
      <button type="button" disabled={busy} onClick={onUndo} className="text-caption underline cursor-pointer disabled:opacity-50">
        {busy ? t("undoing") : t("undo")}
      </button>
      <button type="button" onClick={onClose} className="text-caption underline cursor-pointer">
        {t("close")}
      </button>
    </div>
  );
}
