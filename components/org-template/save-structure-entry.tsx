"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import InfoTip from "@/components/ui/info-tip";
import { createTemplateProposal } from "@/lib/api/org-library";
import { userErrorMessage } from "@/lib/api/error-messages";

/**
 * UC-85: Lead lưu cấu trúc dự án làm mẫu tổ chức bất cứ lúc nào (cùng luật đề xuất sau baseline: chỉ khung, AI đổi tên riêng - tốn
 * credit). Thành công ⇒ thẻ đề xuất hiện ở trên ô chat để Lead xem tên đã thay rồi lưu. Không lưu được (không có file nền, cấu trúc
 * đã có trong thư viện, từng bị bỏ…) ⇒ BE trả lý do, hiện nguyên câu đó.
 */
export default function SaveStructureEntry({ projectId, onCreated }: { projectId: string; onCreated: () => void }) {
  const t = useTranslations("app.org.templateProposal");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await createTemplateProposal(projectId);
      onCreated();
    } catch (err) {
      setMessage(userErrorMessage(err, t("createFailed")));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={t("saveStructureTitle")} className="flex flex-col gap-2">
      <div className="flex items-center gap-1">
        <Button size="sm" variant="ghost" icon="layers" className="-ml-2" loading={busy} onClick={() => void create()}>
          {t("saveStructure")}
        </Button>
        <InfoTip text={t("saveStructureBody")} />
      </div>
      {message && (
        <p role="alert" className="text-body text-on-surface-muted">
          {message}
        </p>
      )}
    </section>
  );
}
