"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { reportCreditBlockOnce } from "@/lib/credit-block";
import { useLocale, useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import { AiFollowBar } from "@/components/ui/ai-follow-bar";
import { scrollParentOf } from "./use-absorb-scan";
import { useAiFollow } from "@/lib/hooks/use-ai-follow";
import type { CreditEstimate, ExtractionSection, HeadingMapEntry, ImportedDocument, ImportSourceSection, ImportStatus } from "@/types/import";
import Link from "next/link";
import type { Locale } from "@/lib/i18n";
import { FoundTotals, foundSignature, ImportSourcePane, type PaneSection } from "./import-source-pane";
import { ImportImageContext } from "./import-source-image";
import type { FoundGroup } from "@/types/import";
import { importSectionTitle, sortByFileOrder } from "./section-titles";

interface ImportProgressProps {
  projectId: string;
  doc: ImportedDocument;
  /** BE `extraction.found_total`: tổng đã tìm thấy của cả file, đã khử trùng lặp giữa các mục. */
  foundTotal?: FoundGroup[];
  /** Tiến độ đọc nội dung theo mục (BE `extraction.sections`). */
  sections: ExtractionSection[];
  /** Heading của file (`profile.heading_map`) — chỉ để lấy tên mục hiển thị: mã mục đọc nội dung là mã khối heading (`@B1023`). */
  headings?: HeadingMapEntry[];
  busy?: boolean;
  onResume: () => void;
  /** Nút Dừng lúc đang đọc nội dung (`POST /import/pause`). */
  onPause?: () => void;
  pausing?: boolean;
  /**
   * FLF-411 U1-2: chế độ thật (BE `target_structure.resolved_mode`) và loại file (`structure_preview.summary.kind`). Chỉ chế độ 1
   * ghép thành bản gốc 0.1; chế độ 3 / 4 bắt đầu baseline 1.0 sau khi soạn (BF §2). Khung mẫu không có nội dung để trích.
   * FLF-463: `template` = file chưa có mục nào viết (nhãn "Khung mẫu" mà còn mục đã viết thì vẫn đọc mục đó như SRS đã viết).
   */
  resolvedMode?: 1 | 3 | 4 | null;
  fileKind?: "written" | "template" | null;
  /**
   * FLF-411 (U2-8): mã mục của màn đọc khung (`structure_preview.sections[].section_id`). Có ⇒ số mục và danh sách dòng chỉ
   * tính các mục đó, khớp số "x/y mục" của màn đọc khung — heading tính năng (`feature:@B…`) BE vẫn đọc nhưng màn đọc khung
   * coi là heading nhóm, không đếm. Mục đọc lỗi luôn hiện. Không có (import cũ) ⇒ đủ `extraction.sections` như trước.
   */
  previewSectionIds?: readonly string[] | null;
  /** Chữ gốc của file theo mục (GET /import/source, tải một lần). null = chưa có / tải lỗi: khung tài liệu hiện dòng giả như trước. */
  source?: ImportSourceSection[] | null;
  /** FLF-454: `credit_estimate` của `GET /import` — số credit bước kiểm tra AI khi `paused.reason = credit_notice`. */
  creditEstimate?: CreditEstimate | null;
  /** `extraction.needs_review_count` của BE: số chỗ FlintFlow đọc chưa chắc, sẽ thành mục Cần xem trong tài liệu (không dừng hỏi). */
  needsReviewCount?: number;
}

/** Mốc bắt đầu cũ hơn ngần này thì không tin để làm đồng hồ. */
const MAX_CLOCK_AGE_MS = 12 * 60 * 60 * 1000;
const NO_BLOCKS: never[] = [];
const PHASES = ["read", "build", "check"] as const;
type Phase = (typeof PHASES)[number];

/** Pha hiện tại theo trạng thái import do BE trả — FE không tự suy tiến độ. */
const phaseOf = (status: ImportStatus): Phase => (status === "checking" ? "check" : status === "baselining" ? "build" : "read");



/**
 * Tiến độ đọc file trong workspace — cùng ngôn ngữ với màn đọc khung: trái là trang tài liệu, mỗi mục một dòng với trạng thái
 * (đã đọc / đang đọc / chờ / lỗi) theo `extraction.sections` của BE, trang tự cuộn theo mục đang đọc; phải là số mục đã đọc và
 * ba bước Đọc nội dung → Dựng tài liệu → Kiểm tra. Chạy nền trên BE, rời trang được. Dừng ⇒ banner Tiếp tục; AI quá tải ⇒
 * dòng "đang đọc lại".
 */
export default function ImportProgress({ projectId, foundTotal, doc, sections: allSections, headings, busy = false, onResume, onPause, pausing = false, resolvedMode = null, fileKind = null, previewSectionIds = null, source = null, creditEstimate = null, needsReviewCount = 0 }: ImportProgressProps) {
  const t = useTranslations("workspace.import.progress");
  const locale = useLocale() as Locale;
  const template = fileKind === "template";
  const hintKey = (phase: Phase): `phaseHint.${Phase | "buildDraft" | "readTemplate"}` =>
    phase === "read" && template ? "phaseHint.readTemplate" : phase === "build" && (template || (resolvedMode !== null && resolvedMode !== 1)) ? "phaseHint.buildDraft" : `phaseHint.${phase}`;
  const paperRef = useRef<HTMLElement | null>(null);
  // Vùng cuộn cũng cần là state để các thẻ mục quan sát "gần khung nhìn" theo đúng vùng cuộn này
  // Trang tài liệu trải hết chiều dài, khung cuộn của trang (vùng cuộn workspace) là nơi theo dõi AI cuộn
  const [paperEl, setPaperEl] = useState<HTMLElement | null>(null);
  const setPaper = useCallback((el: HTMLDivElement | null) => {
    const scroller = el ? scrollParentOf(el) : null;
    paperRef.current = scroller;
    setPaperEl(scroller);
  }, []);
  // Đồng hồ tính từ lúc bấm Bắt đầu (BE ghi confirmed_latest_at); thiếu hoặc quá cũ (mở lại sau nhiều giờ) thì tính từ lúc mở màn
  const [startedAt] = useState<number | null>(() => {
    const at = doc.confirmed_latest_at ? Date.parse(doc.confirmed_latest_at) : NaN;
    const age = Date.now() - at;
    return Number.isFinite(at) && age >= 0 && age < MAX_CLOCK_AGE_MS ? at : null;
  });
  const current = phaseOf(doc.status);
  const currentIndex = PHASES.indexOf(current);
  // Cùng tập mục với màn đọc khung (U2-8): số "x/y mục" chỉ đếm tập đó; mục lỗi ngoài tập vẫn hiện dòng để người dùng thấy
  const preview = useMemo(() => (previewSectionIds?.length ? new Set(previewSectionIds) : null), [previewSectionIds]);
  const counted = useMemo(() => (preview ? allSections.filter((s) => preview.has(s.section_id)) : allSections), [allSections, preview]);
  const sections = useMemo(() => (preview ? allSections.filter((s) => preview.has(s.section_id) || s.status === "failed") : allSections), [allSections, preview]);
  const done = counted.filter((s) => s.status === "done").length;
  const total = counted.length;
  // Tiêu đề theo mã khối heading và theo mã mục registry (heading đầu tiên khớp)
  const titles = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of headings ?? []) {
      map.set(h.block_id, h.heading_text);
      if (!map.has(h.section_id)) map.set(h.section_id, h.heading_text);
    }
    return map;
  }, [headings]);
  // `feature:@B1023` / `function:@B1023` ⇒ khối B1023; `fixed:2.1` ⇒ mục registry
  const titleOf = useCallback((id: string) => importSectionTitle(id, id.includes("@") ? titles.get(id.slice(id.lastIndexOf("@") + 1)) : titles.get(id), locale), [titles, locale]);
  // Thứ tự theo file (như màn đọc khung), không theo thứ tự BE đọc
  const ordered = useMemo(() => sortByFileOrder(sections, headings), [sections, headings]);
  // Mục đang đọc = mục chờ đầu tiên khi còn ở pha đọc và không dừng (BE đọc lần lượt)
  const stoppedByUser = doc.paused?.reason === "user";
  /** Loại thẻ dừng: người dùng dừng · hết credit · bước chạy nền bị gián đoạn (máy chủ khởi động lại / job lỗi) · AI lỗi. */
  const pauseKind = !doc.paused ? null : stoppedByUser ? "user" : doc.paused.reason === "credit_notice" ? "creditNotice" : doc.paused.reason === "credits" ? "credits" : doc.status === "baselining" ? "interrupted" : "ai";
  // Hết credit khi đọc file ⇒ hộp hết credit một lần cho mỗi lần dừng; phần đã đọc giữ nên là Chạy tiếp
  const creditPausedAt = pauseKind === "credits" ? (doc.paused?.at ?? null) : null;
  useEffect(() => {
    if (creditPausedAt) reportCreditBlockOnce(`import:${projectId}:${creditPausedAt}`, { cost: null, available: null, resumable: true });
  }, [creditPausedAt, projectId]);
  // Dừng có ở bước đọc nội dung và kiểm tra AI (hai bước tốn credit theo lượt), khi đang chạy
  const canStop = !!onPause && (current === "read" || current === "check") && !doc.paused;
  // AI đang đọc: nhiều mục cùng lúc (BE reading), theo thứ tự trong file
  const readingLive = current === "read" && !doc.paused;
  const panes = useMemo<PaneSection[]>(() => {
    const byId = new Map((source ?? []).map((x) => [x.section_id, x.blocks]));
    return ordered.map((s) => {
      const found = s.found ?? [];
      return {
        id: s.section_id,
        title: titleOf(s.section_id),
        state: s.status === "done" ? "done" : s.status === "failed" ? "failed" : readingLive && s.reading ? "reading" : "todo",
        error: s.error,
        found,
        foundSig: foundSignature(found),
        images: Object.fromEntries((s.images ?? []).map((img) => [img.block_id, img.kind])),
        imagesSig: (s.images ?? []).map((img) => `${img.block_id}:${img.kind}`).join(","),
        blocks: source ? (byId.get(s.section_id) ?? NO_BLOCKS) : null,
      };
    });
  }, [ordered, titleOf, readingLive, source]);
  const activeIds = useMemo(() => panes.filter((p) => p.state === "reading").map((p) => p.id), [panes]);
  const follow = useAiFollow({
    containerRef: paperRef,
    activeIds,
    getElement: (id) => paperRef.current?.querySelector<HTMLElement>(`[data-section-id="${CSS.escape(id)}"]`) ?? null,
  });
  // Đọc ra màn hình: chỉ báo mỗi ~1/5 tiến độ, không báo mỗi lần poll
  const announceStep = Math.max(1, Math.ceil(total / 5));
  const announced = done >= total && total > 0 ? total : Math.floor(done / announceStep) * announceStep;

  const imageCtx = useMemo(() => ({ projectId, importId: doc.id }), [projectId, doc.id]);
  return (
    <ImportImageContext.Provider value={imageCtx}>
    <div className="flex flex-col gap-6">
      {/* Header: tên file, tiêu đề, câu dẫn. Nút Dừng nằm ở cột các bước đọc file (ngay dưới bước đang chạy), không ở header */}
      <header className="flex min-w-0 max-w-[720px] flex-col gap-2">
        <p className="flex items-center gap-2 text-body min-w-0">
          <span className="w-7 h-7 shrink-0 rounded-inner bg-primary-soft text-primary flex items-center justify-center">
            <Icon name="file" size={15} />
          </span>
          <span className="truncate font-medium text-on-surface" title={doc.original_name}>
            {doc.original_name}
          </span>
        </p>
        <h2 className="flex items-center gap-2.5 text-title font-bold text-on-surface">
          {!doc.paused && <Icon name="spinner" size={20} className="text-primary animate-spin" />}
          {pauseKind === "user" ? t("stopped.title") : pauseKind ? t("pausedTitle") : t("title")}
        </h2>
        {!doc.paused && <p className="text-body text-on-surface-variant leading-relaxed">{t("canLeave")}</p>}
        <FoundTotals sections={panes} totals={foundTotal} />
      </header>

      {/* Đang dừng (mọi lý do): một thẻ phẳng, câu theo lý do — phần đã xong giữ nguyên, Tiếp tục chạy tiếp từ chỗ dừng */}
      {pauseKind && doc.paused && (
        <div role="status" className={`flex flex-wrap items-center gap-3 rounded-card px-4 py-3 ${pauseKind === "credits" ? "bg-accent-gold-soft" : "bg-surface-container"}`}>
          <span
            className={`w-9 h-9 shrink-0 rounded-control flex items-center justify-center ${pauseKind === "credits" ? "bg-surface-container-lowest text-accent-gold-text" : "bg-surface-container-lowest text-on-surface-variant"}`}
          >
            <Icon name={pauseKind === "user" ? "pause" : pauseKind === "credits" || pauseKind === "creditNotice" ? "savings" : "cloud-off"} size={18} />
          </span>
          <div className="flex-1 min-w-[220px] flex flex-col gap-0.5">
            {pauseKind !== "user" && <p className="text-body font-semibold text-on-surface">{t(`pause.${pauseKind}.title`, { phase: t(`phase.${current}`) })}</p>}
            <p className="text-body text-on-surface-variant">
              {pauseKind === "user"
                ? current === "check"
                  ? t("stopped.bodyCheck")
                  : t("stopped.body", { done, total })
                : pauseKind === "creditNotice"
                  ? creditEstimate
                    ? t("pause.creditNotice.body", { credits: creditEstimate.credits })
                    : t("pause.creditNotice.bodyUnknown")
                  : t(`pause.${pauseKind}.body`)}
            </p>
          </div>
          {pauseKind === "credits" && (
            <Link href="/home/billing" className="text-body font-bold text-primary hover:underline">
              {t("pause.credits.topUp")}
            </Link>
          )}
          <Button onClick={onResume} loading={busy} icon="play">
            {busy ? t("stopped.resuming") : pauseKind === "creditNotice" ? t("pause.creditNotice.confirm") : t("stopped.resume")}
          </Button>
        </div>
      )}

      <p className="sr-only" aria-live="polite">
        {t(`phase.${current}`)}
        {total > 0 && current === "read" ? ` - ${t("announce", { done: announced, total })}` : ""}
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6">
        {/* Trang tài liệu: từng mục và trạng thái đọc, trải hết chiều dài; cả trang cuộn, cột phải dính */}
        <section aria-label={t("documentLabel")} className="flex flex-col gap-2 min-w-0">
          <h3 className="min-h-6 flex items-center text-body font-bold text-on-surface-medium">{t("documentLabel")}</h3>
          <div className="flex flex-col rounded-card bg-surface-container-lowest shadow-[0_1px_2px_rgba(30,25,60,0.06),0_10px_30px_-14px_rgba(30,25,60,0.22)]">
            <div ref={setPaper} className="rounded-card">
              {panes.length === 0 ? (
                <p className="px-8 py-10 text-body text-on-surface-muted">{t("noSections")}</p>
              ) : (
                <>
                  <AiFollowBar follow={follow} since={startedAt} running={!doc.paused} idleLabel={doc.paused ? t("pausedTitle") : t(`phase.${current}`)} className="px-5 sm:px-7" />
                  <div className="px-5 sm:px-7 pb-5">
                    <ImportSourcePane sections={panes} scrollRoot={paperEl} />
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Số mục đã đọc + ba bước */}
        <section aria-label={t("phasesLabel")} className="flex flex-col gap-2 min-w-0 lg:sticky lg:top-4 lg:self-start">
          <h3 className="min-h-6 flex items-center text-body font-bold text-on-surface-medium">{t("phasesLabel")}</h3>
          <div className="flex-1 flex flex-col gap-1.5 rounded-card bg-surface-container p-1.5">
            {total > 0 && (
              <div className="rounded-control bg-surface-container-lowest px-4 py-4 flex flex-col gap-3">
                <p className="flex items-baseline gap-2">
                  <span className="text-metric font-bold text-on-surface tabular-nums">
                    {done}
                    <span className="text-on-surface-muted">/{total}</span>
                  </span>
                  <span className="text-body text-on-surface-variant">{t("readCount")}</span>
                </p>
                {needsReviewCount > 0 && <span className="text-caption text-on-surface-muted">{t("needsReview", { count: needsReviewCount })}</span>}
                <span aria-hidden className="h-1.5 w-full rounded-full bg-surface-container-high overflow-hidden">
                  <span className="block h-full w-full origin-left rounded-full bg-primary transition-transform duration-500 ease-out" style={{ transform: `scaleX(${done / total})` }} />
                </span>
              </div>
            )}
            <ol className="flex flex-col">
              {PHASES.map((phase, i) => {
                const state = i < currentIndex ? "done" : i === currentIndex ? "active" : "todo";
                return (
                  <li key={phase} aria-current={state === "active" ? "step" : undefined} className="relative flex items-start gap-3 px-3 py-3">
                    {/* Đường nối giữa các bước */}
                    {i < PHASES.length - 1 && <span aria-hidden className={`absolute left-[23px] top-9 bottom-[-6px] w-0.5 rounded-full ${state === "done" ? "bg-success" : "bg-surface-container-highest"}`} />}
                    <span
                      className={`relative w-6 h-6 shrink-0 rounded-full flex items-center justify-center ${
                        state === "done" ? "bg-success text-on-primary" : state === "active" ? "bg-primary text-on-primary" : "bg-surface-container-highest text-on-surface-muted"
                      }`}
                    >
                      {state === "done" ? (
                        <Icon name="check" size={13} />
                      ) : state === "active" && !doc.paused ? (
                        <Icon name="spinner" size={13} className="animate-spin" />
                      ) : (
                        <span className="text-caption font-bold tabular-nums">{i + 1}</span>
                      )}
                    </span>
                    <span className="flex-1 min-w-0 flex flex-col">
                      <span className={`text-body font-semibold ${state === "todo" ? "text-on-surface-muted" : "text-on-surface"}`}>{t(`phase.${phase}`)}</span>
                      <span className="text-caption text-on-surface-muted">{t(hintKey(phase))}</span>
                    </span>
                    <span className="sr-only">{t(`state.${state}`)}</span>
                  </li>
                );
              })}
            </ol>
            {doc.reread && (
              <p role="status" aria-live="polite" className="flex items-center gap-2 px-3 pb-2 text-caption text-on-surface-muted">
                <Icon name="refresh" size={14} />
                {t(doc.reread.kind === "images" ? "reread.images" : "reread.text", { done: doc.reread.done, total: doc.reread.total })}
              </p>
            )}
            {canStop && (
              <div className="flex flex-col items-start gap-1.5 px-3 pt-1 pb-3">
                <Button variant="secondary" icon="pause" onClick={onPause} loading={pausing}>
                  {pausing ? t("stop.busy") : t("stop.label")}
                </Button>
                <p className="text-caption text-on-surface-muted">{t("stop.hint")}</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
    </ImportImageContext.Provider>
  );
}
