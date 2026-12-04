"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import Badge from "@/components/ui/Badge";
import { crPrefillHref } from "../mode1/prefill";

export interface MissingSectionItem {
  id: string;
  label: string;
  /** `section_id` của mục thiếu — làm tham chiếu nguồn của CR để người soạn biết đúng mục đích (không dùng nhãn). */
  sectionId?: string;
  guidance?: string | null;
}

interface MissingSectionsCardProps {
  projectId: string;
  items: readonly MissingSectionItem[];
  /** Viewer không tạo được change request. */
  canWrite: boolean;
  /** Có ⇒ nút "Nhờ AI soạn" điền sẵn lệnh vào chat (như cờ mục trống ở panel cờ); không có ⇒ "Viết" mở form change request. */
  onDraft?: (label: string) => void;
  className?: string;
}

/**
 * Mục của mẫu còn trống (cờ đỏ `template_section_empty` chặn phát hành tới khi viết xong). "Nhờ AI soạn" điền sẵn lệnh vào chat khi nơi
 * gọi có đường đó (dự án theo mẫu cố định), không thì "Viết" mở form change request điền sẵn tên mục — không có ô sửa trực tiếp.
 */
export default function MissingSectionsCard({ projectId, items, canWrite, onDraft, className }: MissingSectionsCardProps) {
  const t = useTranslations("mode1.templateMigration.missing");
  if (items.length === 0) return null;
  return (
    <section aria-label={t("aria")} className={`rounded-card bg-error-container p-3 flex flex-col gap-2 ${className ?? ""}`}>
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-body font-extrabold text-on-error-container">{t("title", { count: items.length })}</h4>
        <Badge tone="danger">{t("blocksRelease")}</Badge>
      </div>
      <ul className="flex flex-col gap-1.5">
        {items.map((item) => (
          <li key={item.id} className="rounded-control bg-surface-container-lowest px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="flex-1 min-w-[180px] flex flex-col">
              <span className="text-body font-semibold text-on-surface break-words">{item.label}</span>
              {item.guidance && <span className="text-caption text-on-surface-muted break-words">{item.guidance}</span>}
            </div>
            {canWrite && onDraft && (
              <button type="button" onClick={() => onDraft(item.label)} className="text-caption font-bold text-primary hover:underline shrink-0 cursor-pointer">
                {t("draft")}
              </button>
            )}
            {canWrite && !onDraft && (
              <Link
                href={crPrefillHref(projectId, {
                  title: t("prefillTitle", { label: item.label }),
                  description: t("prefillDescription", { label: item.label }),
                  source: "gap_report",
                  ref: item.sectionId ?? item.label,
                })}
                scroll={false}
                className="text-caption font-bold text-primary hover:underline shrink-0"
              >
                {t("write")}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
