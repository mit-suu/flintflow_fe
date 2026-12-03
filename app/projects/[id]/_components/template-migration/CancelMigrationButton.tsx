"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Modal from "@/components/ui/Modal";

interface CancelMigrationButtonProps {
  busy: boolean;
  onConfirm: () => void;
}

/** "Huỷ lần đổi mẫu" ở bước xem lại và bước tổng kết: bỏ mọi lựa chọn đã chọn nên hỏi lại trước khi huỷ. */
export default function CancelMigrationButton({ busy, onConfirm }: CancelMigrationButtonProps) {
  const t = useTranslations("mode1.templateMigration");
  const [asking, setAsking] = useState(false);

  return (
    <>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking(true)}>
        {t("cancelMigration")}
      </Button>
      <Modal open={asking} onClose={() => setAsking(false)} title={t("cancelConfirm.title")}>
        <div className="flex flex-col gap-5">
          <p className="text-body text-on-surface-variant leading-relaxed">{t("cancelConfirm.body")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAsking(false)}>
              {t("cancelConfirm.keep")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setAsking(false);
                onConfirm();
              }}
            >
              {t("cancelMigration")}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
