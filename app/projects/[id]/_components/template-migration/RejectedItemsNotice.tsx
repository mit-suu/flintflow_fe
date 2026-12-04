"use client";

import { useTranslations } from "next-intl";
import type { RejectedItem } from "../../hooks/useTemplateMigration";
import { useMode1Labels } from "../mode1/i18n";

interface RejectedItemsNoticeProps {
  /** Phần tử không ghi được khi áp dụng (409 `TEMPLATE_MIGRATION_SPINE_REJECTED`); rỗng ⇒ không hiện. */
  items: readonly RejectedItem[];
}

/** Hiện tối đa ngần này dòng; còn lại gộp thành "và N mục khác". */
const MAX_ROWS = 8;

/**
 * FLF-526: áp dụng bị từ chối vì nội dung sau khi đổi mẫu không ghi được vào tài liệu ⇒ nêu phần tử theo tên ("Thực thể dữ liệu E04 (Course) —
 * Động từ quan hệ") thay cho câu chung chung, để BA biết sửa ở đâu. Field chưa có nhãn thì bỏ phần field, không hiện mã máy.
 */
export default function RejectedItemsNotice({ items }: RejectedItemsNoticeProps) {
  const t = useTranslations("mode1.templateMigration.apply");
  const { entityLabel, fieldLabel } = useMode1Labels();
  if (items.length === 0) return null;
  const line = (item: RejectedItem): string => {
    if (!item.group) return t("rejectedUnknown");
    const element = [entityLabel(item.group), item.elementId, item.elementName && `(${item.elementName})`].filter(Boolean).join(" ");
    const field = item.field ? fieldLabel(item.field) : null;
    return field && field !== item.field ? `${element} — ${field}` : element;
  };
  const shown = [...new Set(items.map(line))];
  const more = shown.length - MAX_ROWS;
  return (
    <div role="alert" className="rounded-card bg-error-container p-3 text-body text-on-error-container flex flex-col gap-1.5">
      <p className="font-bold">{t("rejected")}</p>
      <p className="text-caption">{t("rejectedHelp")}</p>
      <ul className="list-disc pl-5">
        {shown.slice(0, MAX_ROWS).map((text) => (
          <li key={text} className="break-words">
            {text}
          </li>
        ))}
        {more > 0 && <li>{t("droppedMore", { count: more })}</li>}
      </ul>
    </div>
  );
}
