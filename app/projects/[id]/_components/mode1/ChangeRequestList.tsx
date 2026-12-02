"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { listCrs } from "@/lib/api/change-requests";
import { listFlags } from "@/lib/api/flags";
import type { Flag } from "@/types/spine";
import { CR_TERMINAL_STATUSES, type Cr } from "@/types/change-request";
import Button from "@/components/ui/Button";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { STICKY_FADE } from "@/components/ui/sticky-styles";
import { useErrorText, useMode1Labels } from "./i18n";
import { crHref, crPrefillHref } from "./prefill";

interface ChangeRequestListProps {
  projectId: string;
  /** Viewer: chỉ xem danh sách. */
  readOnly?: boolean;
}

type Filter = "open" | "closed" | "all";

/** FLF-343: cờ vàng import đặt cho chỗ độ tin thấp tự nhận vào baseline 0.1 ("Cần xem"). */
export const NEEDS_REVIEW_RULE = "import_needs_review";

const shortText = (s: string, max = 70) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

export const statusTone = (status: Cr["status"]): string =>
  status === "written" || status === "released"
    ? "bg-success-soft text-success"
    : status === "rejected" || status === "cancelled"
      ? "bg-surface-container-high text-on-surface-muted"
      : status === "manual_fix" || status === "awaiting_answers" || status === "in_review"
        ? "bg-accent-gold-soft text-accent-gold-text"
        : "bg-primary-soft text-primary-hover";

/**
 * Danh sách change request (UC-48). FLF-375 — CR chỉ tạo bằng chat (BF C-1): không có form tạo CR; lối vào khác (gap
 * report, comment, cờ, re-upload) mở khung chat với câu yêu cầu điền sẵn (`crPrefillHref`).
 */
export default function ChangeRequestList({ projectId, readOnly = false }: ChangeRequestListProps) {
  const t = useTranslations("mode1.crList");
  const L = useMode1Labels();
  // Hàm ổn định (đọc nhãn qua ref) — đổi ngôn ngữ không tải lại danh sách
  const errorText = useErrorText();
  const [crs, setCrs] = useState<Cr[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>("open");
  const [review, setReview] = useState<Flag[] | null>(null);
  const [reviewError, setReviewError] = useState(false);

  const load = useCallback(
    () =>
      listCrs(projectId)
        .then((res) => setCrs(res.data ?? []))
        .catch((err: unknown) => setError(errorText(err, "loadCrList"))),
    [projectId, errorText]
  );

  useEffect(() => {
    void load();
  }, [load]);

  /**
   * Câu của một cờ Cần xem theo ngôn ngữ giao diện (câu BE chỉ tiếng Việt): đường dẫn field ⇒ nhãn phần tử — trường; block
   * heading / bảng ⇒ mục khớp chưa chắc.
   */
  const reviewText = (f: Flag): string =>
    f.target_id && /^(project\.|[a-z_]+\[)/.test(f.target_id)
      ? t("needsReview.field", { what: L.pathLabel(f.target_id) })
      : t("needsReview.mapping", { section: f.section_id ? L.sectionName(f.section_id) : "-" });

  // "Cần xem" (FLF-343): cờ do BE đặt lúc import — FE chỉ lọc theo luật, không tự suy ra
  useEffect(() => {
    let cancelled = false;
    listFlags(projectId)
      .then((res) => !cancelled && setReview((res.data ?? []).filter((f) => f.rule_id === NEEDS_REVIEW_RULE && !f.resolved_at && !f.waived_by_user)))
      .catch(() => !cancelled && setReviewError(true));
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const shown = (crs ?? []).filter((c) =>
    filter === "all" ? true : filter === "open" ? !CR_TERMINAL_STATUSES.includes(c.status) : CR_TERMINAL_STATUSES.includes(c.status)
  );

  return (
    <div className="flex flex-col gap-4 max-w-[920px] w-full mx-auto">
      <div>
        <h2 className="text-title font-extrabold text-on-surface">{t("title")}</h2>
        <p className="text-body text-on-surface-muted">{t("intro")}</p>
      </div>


      {/* FLF-343: chỗ độ tin thấp đã vào baseline 0.1 — xem lại, sai thì tạo CR */}
      {reviewError && (
        <p role="alert" className="text-body text-error">
          {t("needsReview.loadFailed")}
        </p>
      )}
      {review && review.length > 0 && (
        <section aria-label={t("needsReview.title", { count: review.length })} className="flex flex-col gap-2 bg-accent-gold-soft rounded-card px-4 py-3">
          <h3 className="text-body font-extrabold text-accent-gold-text">{t("needsReview.title", { count: review.length })}</h3>
          <p className="text-caption text-accent-gold-text">{t("needsReview.intro")}</p>
          <ul className="flex flex-col gap-1.5">
            {review.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center gap-2 bg-surface-container-lowest rounded-control px-2.5 py-1.5">
                <span className="flex-1 min-w-[200px] text-body text-on-surface-dark">{reviewText(f)}</span>
                {f.section_id && <span className="text-caption text-on-surface-muted">{L.sectionName(f.section_id)}</span>}
                {!readOnly && (
                  <Link
                    // Không điền nguồn: cờ do import đặt không thuộc nguồn CR nào (gap report, email…) — người dùng tự chọn
                    href={crPrefillHref(projectId, {
                      title: t("needsReview.prefillTitle", { message: shortText(reviewText(f)) }),
                      // FLF-375: câu điền sẵn vào ô chat — không kèm path Spine (`actors[id=A02].kind`) mà người dùng không đọc được
                      description: reviewText(f),
                      ref: f.section_id ? L.sectionName(f.section_id) : undefined,
                    })}
                    scroll={false}
                    className="ml-auto text-caption font-bold text-primary hover:underline shrink-0"
                  >
                    {t("needsReview.createCr")}
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Thanh lọc dính khi cuộn trong popup; bù đúng padding của Modal (p-6 / sm:p-7) để nội dung cuộn qua không lộ ở hai lề */}
      <div className={`sticky top-0 z-10 -mx-6 sm:-mx-7 px-6 sm:px-7 py-2 bg-surface-container-lowest flex gap-1.5 ${STICKY_FADE}`} role="group" aria-label={t("filterAria")}>
        {(["open", "closed", "all"] as const).map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
            className={`px-3 py-1 rounded-full text-body font-bold ${filter === f ? "bg-on-surface text-on-primary" : "bg-surface-container-high text-on-surface-variant"}`}
          >
            {t(`filters.${f}`)}
          </button>
        ))}
      </div>

      {crs === null && error ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 bg-error-container text-on-error-container rounded-control px-4 py-3 text-body">
          <span className="flex-1 min-w-[200px]">{error}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setError(null);
              void load();
            }}
          >
            {t("retry")}
          </Button>
        </div>
      ) : crs === null ? (
        <PageSkeleton variant="list" rows={3} label={t("loading")} />
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 text-body text-on-surface-muted bg-surface-container-low rounded-card px-4 py-8 text-center">
          <p>{t("empty")}</p>
          {!readOnly && (
            <>
              <p className="max-w-[460px]">{t("emptyHint")}</p>
              <Link href={`/projects/${projectId}`} scroll={false} className="font-bold text-primary hover:underline">
                {t("backToChat")}
              </Link>
            </>
          )}
        </div>
      ) : (
        <ul className="flex flex-col gap-2">
          {shown.map((c) => (
            <li key={c.cr_id}>
              <Link
                href={crHref(projectId, c.cr_id)}
                scroll={false}
                className="bg-surface-container-low rounded-card px-4 py-3 flex flex-wrap items-center gap-3 hover:bg-surface-container-high transition-colors"
              >
                <code className="text-body font-bold text-primary">{c.cr_id}</code>
                <span className="flex-1 min-w-[200px] font-bold text-on-surface text-body truncate">{c.title}</span>
                <span className={`px-2.5 py-0.5 rounded-full text-caption font-bold ${statusTone(c.status)}`}>{L.crStatus(c.status)}</span>
                {c.paused && <span className="px-2 py-0.5 rounded-full text-caption font-bold bg-error-container text-error">{t("paused")}</span>}
                <span className="w-full text-body text-on-surface-muted">
                  {L.crSource(c.source.kind)}
                  {L.sourceRefLabel(c.source.ref) ? ` · ${L.sourceRefLabel(c.source.ref)}` : ""} · {c.requester} · {L.formatDateTime(c.created_at)}
                  {c.result_doc_version ? t("writtenTo", { version: c.result_doc_version }) : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
