"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { useMemo } from "react";
import type { CreditEstimate, MappingHeadingPatch, StructurePreview as Preview, TemplateProfile, TextSection } from "@/types/import";
import { StructureAbsorbLoading } from "./structure-absorb";
import ForeignProjectNotice from "./foreign-project-notice";
import DocTreePanel, { type PatchResult } from "./doc-tree-panel";
import { buildDocTree, draftCounts } from "./doc-tree";

/**
 * Màn đọc khung khi file còn đang tải / BE đang đọc khung — cùng khung với `StructurePreview` (tên file, tiêu đề, trang tài liệu
 * và các ô) để có kết quả là hiệu ứng cắt mục chạy tiếp tại chỗ, không nhảy bố cục.
 */
export function StructureReading({ fileName }: { fileName: string }) {
  const t = useTranslations("workspace.import.absorb");
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2 max-w-[680px]">
        <p className="flex items-center gap-2 text-body min-w-0">
          <span className="w-7 h-7 shrink-0 rounded-inner bg-primary-soft text-primary flex items-center justify-center">
            <Icon name="file" size={15} />
          </span>
          <span className="truncate font-medium text-on-surface" title={fileName}>
            {fileName}
          </span>
        </p>
        <h2 className="flex items-center gap-2.5 text-title font-bold text-on-surface">
          <Icon name="spinner" size={20} className="text-primary animate-spin" />
          {t("readingTitle")}
        </h2>
        <p className="text-body text-on-surface-variant leading-relaxed">{t("readingHint")}</p>
      </header>
      <StructureAbsorbLoading />
    </div>
  );
}

interface StructurePreviewProps {
  fileName: string;
  /** `null`: import trước màn đọc khung (chưa có bản sơ bộ) — chỉ còn dòng credit + Bắt đầu. */
  preview: Preview | null;
  /** Ước tính cả lượt (đọc nội dung + kiểm tra) do BE tính; `null` khi BE chưa có. */
  estimate: CreditEstimate | null;
  /** Số dư header — dùng khi BE không trả `available_credits`. */
  credits: number | null;
  busy?: boolean;
  downloading?: boolean;
  onStart: () => void;
  onDownloadGapReport: () => void;
  onPickAnother: () => void;
  /** Profile của file (heading_map: mục khớp, đoán, gợi ý) để dựng cây. */
  profile?: TemplateProfile | null;
  /** FLF-412: mục có chữ để Giữ / Bỏ chữ (khoá = block_id của heading). */
  textSections?: TextSection[];
  /** FLF-456: ô ngôn ngữ tài liệu (chỉ hiện khi file chỉ còn khung) - cạnh nút Chữ trong file. */
  skeletonLanguage?: React.ReactNode;
  /** FLF-412: đang lưu lựa chọn Bỏ chữ ⇒ chưa cho Bắt đầu (BE phải nhận lựa chọn trước khi viết lại file). */
  startBlocked?: boolean;
  /** Thẻ "Lưu làm mẫu tổ chức" (file giữ khung). */
  footer?: React.ReactNode;
  /** Preflight chưa chắc file là SRS (`document_kind = unknown`) — vẫn cho đi tiếp, nhắc xem kỹ. */
  unsureKind?: boolean;
  /** Khoá "đã xem hiệu ứng hợp nhất" — theo lần import. */
  playKey?: string;
  /** FLF-458: file vừa tải lên lấy từ một project FlintFlow khác (I-1); `undefined` = không. */
  foreignProject?: { project_id: string; name: string | null } | null;
  /** Đổi nhãn cả lô heading (kéo vào nhóm, Move to…, Duyệt, Ngoài phạm vi); không truyền ⇒ cây chỉ xem. */
  onPatch?: (headings: MappingHeadingPatch[]) => Promise<PatchResult>;
  /** FLF-412: cả tập khoá Bỏ chữ; `false` khi lưu lỗi. */
  onDropText?: (keys: string[]) => Promise<boolean>;
  /** Vai trò không sửa được: cây chỉ xem, không có nút Bắt đầu. */
  readOnly?: boolean;
}

/**
 * Màn đọc khung (business-flow §3.1.2) - kết quả Code đọc khung file **trước khi tốn credit**: header (tên file, câu tóm tắt, số mục
 * sẽ soạn, thẻ số liệu, credit + nút Bắt đầu), rồi cây "Your document" theo thứ tự file cạnh các nhóm FlintFlow nắm. Sửa mục khớp,
 * duyệt mục đoán, Bỏ chữ và Ngoài phạm vi làm ngay trên cây; mọi thao tác ghi qua API, không tốn credit tới khi bấm Bắt đầu.
 */
export default function StructurePreview({ fileName, preview, estimate, credits, busy = false, downloading = false, onStart, onDownloadGapReport, onPickAnother, footer, profile = null, textSections, skeletonLanguage, startBlocked = false, unsureKind = false, playKey = "preview", foreignProject = null, onPatch, onDropText, readOnly = false }: StructurePreviewProps) {
  const t = useTranslations("workspace.import.preview");
  const tt = useTranslations("workspace.import.tree");
  const nodes = useMemo(() => buildDocTree(profile, preview, textSections ?? []), [profile, preview, textSections]);
  const drafts = draftCounts(nodes);
  const editable = !readOnly && !!onPatch && !!onDropText;
  const summary = preview?.summary ?? null;
  const counted = summary ? summary.present + summary.missing : 0;
  const balance = estimate ? (estimate.available_credits ?? credits) : credits;
  const short = !!estimate && balance !== null && balance < estimate.credits;
  const stats = summary
    ? ([
        { key: "missing", count: summary.missing, className: "bg-accent-gold-soft text-accent-gold-text", icon: "error-circle" },
        { key: "outOfScope", count: summary.out_of_scope, className: "bg-surface-container text-on-surface-muted", icon: "archive" },
      ] as const).filter((s) => s.count > 0)
    : [];

  return (
    <div className="flex flex-col gap-6">
      {/* Header: tên file + tóm tắt bên trái; thẻ số liệu, credit và nút Bắt đầu bên phải (thay thanh credit dính đáy) */}
      <header className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 max-w-[680px] flex-col gap-2">
          <p className="flex min-w-0 items-center gap-2 text-body">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-inner bg-primary-soft text-primary">
              <Icon name="file" size={15} />
            </span>
            <span className="truncate font-medium text-on-surface" title={fileName}>
              {fileName}
            </span>
          </p>
          <h2 className="text-title font-bold text-on-surface">{summary ? t(summary.missing === 0 ? `summary.${summary.kind}Full` : `summary.${summary.kind}`, { present: summary.present, total: counted }) : t("summary.legacy")}</h2>
          {/* FLF-411 U1-1: file chưa có mục nào viết ⇒ không có phần nào để "đọc" - câu riêng, không hứa đọc phần đã có / bản gốc 0.1.
              FLF-463: nhãn "Khung mẫu" chỉ là nhãn tóm tắt - còn mục đã viết thì FlintFlow vẫn đọc mục đó như SRS đã viết */}
          {preview && summary && (
            <p className="text-body leading-relaxed text-on-surface-variant">
              {t(summary.present === 0 && preview.resolved_mode !== 1 ? `next.mode${preview.resolved_mode}Template` : `next.mode${preview.resolved_mode}`, { missing: summary.missing })}
            </p>
          )}
          {preview && drafts.total > 0 && <p className="text-body text-on-surface-variant">{tt("redraft", drafts)}</p>}
        </div>
        <div className="flex flex-col gap-3">
          {preview && summary && (
            <div className="flex flex-col gap-3 rounded-card bg-surface-container p-4">
              <p className="flex min-w-0 items-baseline gap-2">
                <span className="text-metric font-bold tabular-nums text-on-surface">
                  {summary.present}
                  <span className="text-on-surface-muted">/{counted}</span>
                </span>
                <span className="text-body text-on-surface-variant">{t("stats.withContent")}</span>
              </p>
              {/* Thanh chia: có nội dung · còn trống · ngoài phạm vi */}
              <span aria-hidden className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-surface-container-high">
                {summary.present > 0 && <span className="h-full bg-success" style={{ flexGrow: summary.present }} />}
                {summary.missing > 0 && <span className="h-full bg-accent-gold" style={{ flexGrow: summary.missing }} />}
                {summary.out_of_scope > 0 && <span className="h-full bg-on-surface/20" style={{ flexGrow: summary.out_of_scope }} />}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {stats.map((st) => (
                  <span key={st.key} className={`inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-caption font-semibold ${st.className}`}>
                    <Icon name={st.icon} size={12} />
                    {t(`stats.${st.key}`, { count: st.count })}
                  </span>
                ))}
                <Button size="sm" variant="ghost" icon="export" onClick={onDownloadGapReport} loading={downloading} className="ml-auto">
                  {t("gapReport")}
                </Button>
              </div>
            </div>
          )}
          {!readOnly && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button variant="ghost" onClick={onPickAnother} disabled={busy}>
                {t("pickAnother")}
              </Button>
              <Button onClick={onStart} disabled={short || startBlocked} loading={busy} iconRight="arrow-right">
                {busy ? t("starting") : estimate && estimate.ai_calls > 0 ? tt("startWith", { credits: estimate.credits }) : t("start")}
              </Button>
            </div>
          )}
          {!readOnly && (
            <p className="text-right text-caption text-on-surface-muted" role={short ? "alert" : undefined}>
              {estimate ? (estimate.ai_calls === 0 ? t("credit.none") : t.rich("credit.estimate", { credits: estimate.credits, strong: (c) => <strong className="text-on-surface">{c}</strong> })) : t("credit.unknown")}
              {!!estimate?.reference_documents && <> · {t("credit.referenceNote", { count: estimate.reference_documents, credits: estimate.reference_credits ?? 0 })}</>}
              {balance !== null && <> · {t("credit.balance", { balance })}</>}
              {short && (
                <>
                  {" "}
                  <span className="text-accent-gold-text">{t("credit.short")}</span>{" "}
                  <Link href="/home/billing" className="font-bold text-primary underline">
                    {t("credit.topUp")}
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
      </header>

      {foreignProject && <ForeignProjectNotice name={foreignProject.name} />}

      {unsureKind && (
        <p role="status" className="flex items-start gap-2 rounded-card bg-accent-gold-soft px-4 py-3 text-body text-accent-gold-text">
          <Icon name="warning" size={16} className="mt-0.5 shrink-0" />
          {t("unsureKind")}
        </p>
      )}

      {preview && (
        <DocTreePanel
          nodes={nodes}
          playKey={playKey}
          readOnly={!editable}
          busy={busy || startBlocked}
          onPatch={onPatch ?? (async () => ({ ok: false }))}
          onDropText={onDropText ?? (async () => false)}
          skeletonLanguage={skeletonLanguage}
        />
      )}

      {footer}
    </div>
  );
}
