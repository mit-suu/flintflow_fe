"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import type { OpenCrConflict } from "../../hooks/useTemplateMigration";
import { crHref } from "../mode1/prefill";

interface OpenCrNoticeProps {
  projectId: string;
  /** CR đang mở chặn lần đổi mẫu (409 `TEMPLATE_MIGRATION_OPEN_CR`); rỗng ⇒ không hiện. */
  items: readonly OpenCrConflict[];
}

/** Hiện tối đa ngần này CR; còn lại gộp thành "và N CR khác". */
const MAX_ROWS = 8;

/**
 * FLF-527: CR đang mở có vị trí ở mục sắp bị xoá / chuyển ⇒ nêu CR nào, chạm mục nào, kèm link mở CR — thay cho câu chung "dữ liệu vừa thay
 * đổi" khiến BA bấm lại mãi mà không biết vì sao.
 */
export default function OpenCrNotice({ projectId, items }: OpenCrNoticeProps) {
  const t = useTranslations("mode1.templateMigration");
  if (items.length === 0) return null;
  const more = items.length - MAX_ROWS;
  return (
    <div role="alert" className="rounded-card bg-error-container p-3 text-body text-on-error-container flex flex-col gap-1.5">
      <p className="font-bold">{t("openCr")}</p>
      <p className="text-caption">{t("openCrHelp")}</p>
      <ul className="list-disc pl-5 flex flex-col gap-1">
        {items.slice(0, MAX_ROWS).map((cr) => (
          <li key={cr.crId} className="break-words">
            <Link href={crHref(projectId, cr.crId)} scroll={false} className="font-bold underline">
              {cr.crId}
            </Link>
            {cr.title && <span> · {cr.title}</span>}
            {cr.sections.length > 0 && <span className="block text-caption">{t("openCrSections", { sections: cr.sections.join(", ") })}</span>}
          </li>
        ))}
        {more > 0 && <li>{t("openCrMore", { count: more })}</li>}
      </ul>
    </div>
  );
}
