"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import AnchoredPopover from "../AnchoredPopover";

interface RejectWithNoteProps {
  /** Chữ trên nút mở, vd "Bỏ" / "Bỏ phần này - không sửa nữa". */
  label: string;
  ariaLabel?: string;
  /** Kiểu nút mở - giữ đúng kiểu nút "Bỏ" đang có ở chỗ gọi. */
  className: string;
  disabled: boolean;
  /** `note` trống ⇒ `undefined`: hệ thống tự ghi lý do mặc định. */
  onReject: (note?: string) => void;
  align?: "left" | "right";
}

/**
 * Bỏ một chỗ đề xuất trong change request (business-flow C-4): bỏ = kết luận "không liên quan", lý do **không bắt buộc**.
 * Bấm nút mở một ô nhỏ để ghi vì sao bỏ (Lead đọc được khi xem CR); để trống vẫn bỏ được.
 */
export default function RejectWithNote({ label, ariaLabel, className, disabled, onReject, align = "right" }: RejectWithNoteProps) {
  const t = useTranslations("mode1.crThread.rejectNote");
  const [note, setNote] = useState("");
  const inputId = useId();

  return (
    <AnchoredPopover
      label={t("title")}
      align={align}
      widthClassName="w-[320px]"
      trigger={(popover) => (
        <button
          type="button"
          disabled={disabled}
          onClick={popover.toggle}
          aria-label={ariaLabel}
          aria-expanded={popover["aria-expanded"]}
          aria-haspopup={popover["aria-haspopup"]}
          className={className}
        >
          {label}
        </button>
      )}
    >
      {(close) => (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onReject(note.trim() || undefined);
            setNote("");
            close();
          }}
        >
          <label htmlFor={inputId} className="text-body font-bold text-on-surface">
            {t("title")}
          </label>
          <textarea
            id={inputId}
            autoFocus
            rows={2}
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("placeholder")}
            className="w-full resize-none rounded-inner bg-surface-container-low px-2.5 py-2 text-body text-on-surface placeholder:text-on-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
          <p className="text-caption text-on-surface-muted">{t("hint")}</p>
          <div className="flex justify-end gap-1.5">
            <button type="button" onClick={close} className="px-3 py-1.5 rounded-full text-caption font-bold text-on-surface hover:bg-surface-container-high cursor-pointer">
              {t("cancel")}
            </button>
            <button type="submit" disabled={disabled} className="px-3 py-1.5 rounded-full text-caption font-bold bg-error-container text-error disabled:opacity-50 cursor-pointer">
              {t("confirm")}
            </button>
          </div>
        </form>
      )}
    </AnchoredPopover>
  );
}
