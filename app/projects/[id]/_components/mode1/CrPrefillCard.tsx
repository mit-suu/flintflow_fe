"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { NEW_CR_SOURCE_KINDS, type ChangeRequiresCrMeta } from "@/types/change-request";
import { crPrefillHref } from "./prefill";

interface CrPrefillCardProps {
  projectId: string;
  prefill: ChangeRequiresCrMeta["prefill"];
  onDismiss: () => void;
  /**
   * FLF-530: thẻ hiện sau lệnh sửa vừa gõ trong chat ⇒ "Tạo change request" mở bước tạo CR ngay với đúng câu đó (nguồn + `ref`
   * gợi ý), không đặt lại câu vào ô chat bắt bấm Gửi lần nữa. Không truyền ⇒ link điền sẵn như cũ.
   */
  onCreate?: (source: SourceKind, ref: string | undefined) => void;
}

type SourceKind = (typeof NEW_CR_SOURCE_KINDS)[number];

const createClass = "px-3 py-1.5 rounded-control bg-primary text-on-primary font-bold";

/**
 * G9 / BR-03, mode 1 v3 (BPMN 3.1): tài liệu mode 1 đã import nên lệnh sửa trong chat bị BE chặn (`409 CHANGE_REQUIRES_CR`)
 * — BE **không** tự tạo CR. Mời người dùng mở form 3.1 điền sẵn từ lệnh vừa gõ (nguồn gợi ý: yêu cầu miệng, `ref` trỏ về
 * chat); nguồn và người yêu cầu do BA xác nhận.
 */
export default function CrPrefillCard({ projectId, prefill, onDismiss, onCreate }: CrPrefillCardProps) {
  const t = useTranslations("mode1.crPrefill");
  const kind = prefill.source?.kind;
  const source: SourceKind = kind && (NEW_CR_SOURCE_KINDS as readonly string[]).includes(kind) ? (kind as SourceKind) : "verbal";
  const ref = prefill.source?.ref ?? undefined;
  return (
    <div role="status" className="bg-primary-soft rounded-card p-3.5 flex flex-col gap-2 text-body text-primary-hover">
      <p className="font-bold text-on-surface">{t("title")}</p>
      <p>{t("body")}</p>
      <blockquote className="border-l-2 border-outline-purple pl-2 text-on-surface-medium italic">{prefill.description}</blockquote>
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onDismiss} className="px-3 py-1.5 rounded-control bg-primary-soft font-semibold text-on-surface-medium">
          {t("dismiss")}
        </button>
        {onCreate ? (
          <button type="button" onClick={() => onCreate(source, ref)} className={createClass}>
            {t("create")}
          </button>
        ) : (
          <Link href={crPrefillHref(projectId, { title: prefill.title, description: prefill.description, source, ref })} className={createClass}>
            {t("create")}
          </Link>
        )}
      </div>
    </div>
  );
}
