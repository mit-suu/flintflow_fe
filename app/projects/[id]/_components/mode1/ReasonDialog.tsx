"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";
import { DECISION_REASON_MIN_LENGTH } from "@/types/change-request";

interface ReasonDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: (reason: string) => void;
  onClose: () => void;
  busy?: boolean;
}

/** Hỏi lý do (≥ 10 ký tự như BE) cho huỷ change request. */
export default function ReasonDialog({ open, title, description, confirmLabel, onConfirm, onClose, busy = false }: ReasonDialogProps) {
  const t = useTranslations("mode1.reasonDialog");
  const [reason, setReason] = useState("");
  const tooShort = reason.trim().length < DECISION_REASON_MIN_LENGTH;
  return (
    <Modal open={open} onClose={onClose} title={title} locked={busy}>
      <div className="flex flex-col gap-3 text-body text-on-surface-medium">
        <p>{description}</p>
        <textarea
          aria-label={t("reasonAria")}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          placeholder={t("placeholder", { min: DECISION_REASON_MIN_LENGTH })}
          className="w-full px-3 py-2 rounded-control bg-surface-container-high text-body"
        />
        <div className="flex gap-2 justify-end">
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("back")}
          </Button>
          <Button variant="danger" disabled={tooShort} loading={busy} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
