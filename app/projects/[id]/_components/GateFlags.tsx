"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import QuickReplyChips, { QuickReplyChip } from "./QuickReplyChips";
import { WAIVE_REASON_MIN_LENGTH } from "./flag-rules";
import type { BlockingFlag } from "./gate-helpers";
import { userErrorMessage } from "@/lib/api/error-messages";

/** Cờ mới nêu trong tin gate (đã đọc được: `message` thay mã mục bằng tên mục). */
export interface GateNewFlag {
  id: string;
  level: "red" | "yellow";
  message: string;
  /** Cờ không waive được (`isFlagWaivable`) ⇒ chỉ có "Sửa theo đề xuất". */
  waivable: boolean;
}

interface GateFlagsProps {
  blockingFlags?: BlockingFlag[];
  /** Cờ nghi sai nghiệp vụ chưa được Lead xác nhận: liệt kê để Lead biết cờ nào, xác nhận ở panel Kiểm tra. */
  suspectedFlags?: BlockingFlag[];
  onGoToStep?: (stepId: string) => void;
  newFlags?: GateNewFlag[];
  onFixFlag?: (flag: GateNewFlag) => void;
  /** Bỏ qua cờ kèm lý do (waive). Ném lỗi khi BE từ chối. */
  onKeepFlag?: (flag: GateNewFlag, reason: string) => Promise<void>;
  locked: boolean;
  /**
   * FLF-411 U1-4: ô lý do "Giữ nguyên" mở / đóng. Thẻ cổng khoá "Đúng rồi, đi tiếp" khi ô đang mở — bấm đi tiếp lúc đó làm ô
   * biến mất và cờ qua luôn không lý do (BF nguyên tắc 6: Giữ nguyên **+ lý do**).
   */
  onKeepingChange?: (open: boolean) => void;
}

/**
 * Phần cờ của tin gate: cờ đỏ đang chặn ký baseline (chip tới chỗ bị chặn) và cờ mới của lượt này (chip "Sửa theo đề xuất"
 * / "Giữ nguyên"). Màu chỉ phụ trợ — mỗi khối luôn có câu nói rõ mức độ.
 */
export default function GateFlags({ blockingFlags = [], suspectedFlags = [], onGoToStep, newFlags = [], onFixFlag, onKeepFlag, locked, onKeepingChange }: GateFlagsProps) {
  const t = useTranslations("workspace.gateFlags");
  const [keeping, setKeepingState] = useState<string | null>(null);
  const setKeeping = (id: string | null) => {
    setKeepingState(id);
    onKeepingChange?.(id !== null);
  };
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const closeKeep = () => {
    setKeeping(null);
    setReason("");
    setError(null);
  };
  const submitKeep = async (flag: GateNewFlag) => {
    if (!onKeepFlag || saving) return;
    setSaving(true);
    setError(null);
    try {
      await onKeepFlag(flag, reason.trim());
      closeKeep();
    } catch (err) {
      setError(userErrorMessage(err, t("keepFailed")));
    } finally {
      setSaving(false);
    }
  };

  if (blockingFlags.length === 0 && suspectedFlags.length === 0 && newFlags.length === 0) return null;
  return (
    <div className="flex flex-col gap-3">
      {blockingFlags.length > 0 && (
        <div role="alert" className="bg-error-container rounded-card px-3.5 py-3 flex flex-col gap-2 text-body leading-6 text-on-error-container">
          <p className="font-semibold">{t("blocking", { count: blockingFlags.length })}</p>
          {blockingFlags.map((flag) => (
            <div key={flag.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span className="flex-1 min-w-0">{flag.message}</span>
              {flag.remediation_step && onGoToStep && (
                <QuickReplyChip tone="soft" ariaLabel={t("goToBlockedLabel", { message: flag.message })} onClick={() => onGoToStep(flag.remediation_step as string)}>
                  {t("goToBlocked")}
                </QuickReplyChip>
              )}
            </div>
          ))}
        </div>
      )}

      {suspectedFlags.length > 0 && (
        <div role="alert" className="bg-error-container rounded-card px-3.5 py-3 flex flex-col gap-2 text-body leading-6 text-on-error-container">
          <p className="font-semibold">{t("suspected", { count: suspectedFlags.length })}</p>
          {suspectedFlags.map((flag) => (
            <span key={flag.id}>{flag.message}</span>
          ))}
        </div>
      )}

      {newFlags.map((flag) => (
        <div key={flag.id} className="flex flex-col gap-2">
          <p className="text-heading leading-7 text-on-surface">
            <span className={`font-semibold ${flag.level === "red" ? "text-error" : "text-accent-gold-text"}`}>
              {flag.level === "red" ? t("red") : t("yellow")}
            </span>
            {flag.message}
          </p>
          <QuickReplyChips label={t("handle", { message: flag.message })}>
            {onFixFlag && (
              <QuickReplyChip tone="soft" disabled={locked || saving} onClick={() => onFixFlag(flag)}>
                {t("fix")}
              </QuickReplyChip>
            )}
            {onKeepFlag && flag.waivable && (
              <QuickReplyChip tone="soft" disabled={locked || saving} onClick={() => (keeping === flag.id ? closeKeep() : setKeeping(flag.id))}>
                {t("keep")}
              </QuickReplyChip>
            )}
          </QuickReplyChips>
          {keeping === flag.id && (
            <div className="flex flex-col gap-2">
              <label htmlFor={`gate-keep-${flag.id}`} className="text-body font-semibold text-on-surface-variant">
                {t("keepReason", { min: WAIVE_REASON_MIN_LENGTH })}
              </label>
              <textarea
                id={`gate-keep-${flag.id}`}
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full px-3 py-2 rounded-control bg-surface-container text-body outline-none resize-none focus:bg-surface-container-high"
              />
              {error && (
                <p role="alert" className="text-body text-error">
                  {error}
                </p>
              )}
              <div className="flex gap-2">
                <QuickReplyChip tone="primary" busy={saving} disabled={reason.trim().length < WAIVE_REASON_MIN_LENGTH} onClick={() => void submitKeep(flag)}>
                  {t("confirmKeep")}
                </QuickReplyChip>
                <QuickReplyChip tone="soft" disabled={saving} onClick={closeKeep}>
                  {t("cancel")}
                </QuickReplyChip>
              </div>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
