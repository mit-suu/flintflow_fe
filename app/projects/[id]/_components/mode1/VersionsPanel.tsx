"use client";

import Link from "next/link";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { ApiClientError } from "@/lib/api/client";
import { saveBlob } from "@/lib/api/files";
import { getSpine } from "@/lib/api/spine";
import { downloadVersion, releaseDocument } from "@/lib/api/versions";
import { isReleaseVersion, projectCode, versionFileName, versionLineage, type DocVersion, type DownloadFormat, type DownloadVariant } from "@/types/doc-version";
import type { DocumentLanguage } from "@/types/project";
import type { Flag } from "@/types/spine";
import { useMode1Labels } from "./i18n";
import { crHref } from "./prefill";

interface VersionsPanelProps {
  projectId: string;
  projectName?: string;
  projectCode?: string;
  /** Mới nhất trước. */
  versions: DocVersion[];
  /** Cờ đỏ đang mở — `null` khi chưa tải. */
  redOpen: number | null;
  /** Version đang xem — bỏ trống khi panel chỉ liệt kê (workspace mode 1 v2 xem tài liệu ở DocumentPane). */
  selected?: string | null;
  onSelect?: (version: string) => void;
  /** Sau release: tải lại danh sách, header. */
  onReleased: () => void;
  /** Viewer / Analyst: ẩn mục Release (chỉ Lead release) — vẫn xem và tải các version. */
  readOnly?: boolean;
  /**
   * FLF-334 B: ngôn ngữ tài liệu của dự án — version `other_language_available` có thêm nút tải bằng ngôn ngữ còn lại.
   * `null` / bỏ trống ⇒ không hiện.
   */
  documentLanguage?: DocumentLanguage | null;
  /**
   * Mở hộp dịch sang `locale` khi tải theo ngôn ngữ khác còn mục chưa dịch — `version` là version vừa tải (hộp dịch đếm /
   * dịch đúng snapshot baseline của nó). Bỏ trống (Viewer) ⇒ chỉ báo số mục.
   */
  onTranslate?: (locale: DocumentLanguage, version: string) => void;
}

/**
 * Version & release (Flow 6, UC-57): `0.1` import → `0.x` sau mỗi CR (Track Changes + DRAFT) → `x.0` release
 * (bản sạch). Release bị khoá khi còn cờ đỏ (BR-04, mode 1 không waive) — BE vẫn chặn lần nữa.
 */
export default function VersionsPanel({
  projectId,
  projectName,
  projectCode: propProjectCode,
  versions,
  redOpen,
  selected,
  onSelect,
  onReleased,
  readOnly = false,
  documentLanguage = null,
  onTranslate,
}: VersionsPanelProps) {
  const t = useTranslations("mode1.versions");
  const tLanguage = useTranslations("common.documentLanguage");
  const otherLanguage: DocumentLanguage | null = documentLanguage ? (documentLanguage === "vi" ? "en" : "vi") : null;
  /** 409 `TRANSLATION_INCOMPLETE` của lần tải theo ngôn ngữ khác (FLF-334 B). */
  // `count: null` ⇒ BE không gửi số ⇒ câu chung (`message`), không bao giờ "0"
  const [incomplete, setIncomplete] = useState<{ count: number | null; message: string; locale: DocumentLanguage; version: string } | null>(null);
  const L = useMode1Labels();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blockingFlags, setBlockingFlags] = useState<Flag[]>([]);

  const latest = versions[0] ?? null;
  const alreadyReleased = latest ? isReleaseVersion(latest.version) : false;
  const releaseBlockedReason =
    redOpen === null ? t("checkingFlags") : redOpen > 0 ? t("redFlagsOpen", { count: redOpen }) : !latest ? t("noDocument") : null;

  const download = async (version: string, variant: DownloadVariant, format: DownloadFormat = "docx", lang?: DocumentLanguage) => {
    setBusy(`download:${version}:${variant}:${format}${lang ? `:${lang}` : ""}`);
    setError(null);
    setIncomplete(null);
    try {
      const current = versions.find((item) => item.version === version);
      const { blob, filename } = await downloadVersion(projectId, version, variant, format, lang);
      // Tên dự phòng khi BE không gửi `Content-Disposition` — cùng quy tắc FLF-334 với BE
      const fallback = versionFileName({
        name: projectName ?? "SRS",
        ...versionLineage(versions, version),
        // FLF-466: tên có mã dự án, bản nháp mang số phụ của chính nó
        base: version,
        numbered: true,
        code: current?.project_code ?? propProjectCode ?? projectCode(projectId),
        tracked: variant === "tracked",
        original: variant === "original",
        ext: format,
        language: lang ?? null,
      });
      saveBlob(blob, filename ?? fallback);
    } catch (err) {
      if (lang && err instanceof ApiClientError && err.code === "TRANSLATION_INCOMPLETE") {
        const missing = err.meta?.missing;
        setIncomplete({ count: typeof missing === "number" ? missing : null, message: L.errorText(err, t("downloadFailed")), locale: lang, version });
        return;
      }
      setError(L.errorText(err, t("downloadFailed")));
    } finally {
      setBusy(null);
    }
  };

  const release = async () => {
    setBusy("release");
    setError(null);
    setBlockingFlags([]);
    try {
      const spine = await getSpine(projectId);
      await releaseDocument(projectId, spine.data?.spine_version ?? 0);
      setConfirming(false);
      onReleased();
    } catch (err) {
      setError(L.errorText(err, t("releaseFailed")));
      if (err instanceof ApiClientError && err.code === "RELEASE_RED_FLAGS_OPEN") setBlockingFlags((err.meta?.flags as Flag[] | undefined) ?? []);
      if (err instanceof ApiClientError && err.code === "SPINE_VERSION_CONFLICT") onReleased();
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {!readOnly && (
      <section className="flex flex-col gap-2">
        <h3 className="font-extrabold text-on-surface text-body">{t("releaseTitle")}</h3>
        <p className="text-body text-on-surface-muted leading-relaxed">{t("releaseHint")}</p>
        {confirming ? (
          <div className="flex flex-col gap-2 bg-primary-soft rounded-control p-3 text-body text-primary-hover">
            <p>{t("confirmQuestion", { version: latest?.version ?? "" })}</p>
            {alreadyReleased && <p className="text-accent-gold-text">{t("alreadyReleased")}</p>}
            <div className="flex gap-2 justify-end">
              <button type="button" onClick={() => setConfirming(false)} disabled={busy === "release"} className="px-3 py-1 rounded-control bg-primary-soft font-semibold">
                {t("cancel")}
              </button>
              <button
                type="button"
                onClick={() => void release()}
                disabled={busy === "release"}
                className="px-3 py-1 rounded-control bg-primary text-on-primary font-bold disabled:opacity-50"
              >
                {busy === "release" ? t("releasing") : t("confirmRelease")}
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            disabled={releaseBlockedReason !== null}
            title={releaseBlockedReason ?? undefined}
            className="px-4 py-2 rounded-control bg-primary text-on-primary hover:bg-primary-hover text-body font-bold disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {t("release")}
          </button>
        )}
        {releaseBlockedReason && !confirming && <p className="text-body text-accent-gold-text">{releaseBlockedReason}</p>}
        {error && (
          <div role="alert" className="text-body text-error bg-error-container rounded-control px-3 py-2">
            {error}
            {blockingFlags.length > 0 && (
              <ul className="list-disc pl-4 mt-1">
                {blockingFlags.map((f) => (
                  <li key={f.id}>{L.humanizeText(f.message)}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
      )}

      <section className="flex flex-col gap-2">
        <h3 className="font-extrabold text-on-surface text-body">{t("listTitle")}</h3>
        {/* readOnly ẩn mục Release (nơi hiện lỗi) — lỗi tải vẫn phải thấy */}
        {readOnly && error && (
          <div role="alert" className="text-body text-error bg-error-container rounded-control px-3 py-2">
            {error}
          </div>
        )}
        {incomplete && (
          <div role="alert" className="bg-accent-gold-soft rounded-control p-3 text-body text-accent-gold-text leading-relaxed flex flex-col items-start gap-1.5">
            <span>
              {incomplete.count === null
                ? incomplete.message
                : t("translationIncomplete", { count: incomplete.count, language: tLanguage(incomplete.locale) })}
            </span>
            {onTranslate ? (
              <button
                type="button"
                onClick={() => {
                  // Hộp dịch mở ⇒ cảnh báo cũ không còn đúng sau khi dịch; lần tải sau tự báo lại nếu vẫn thiếu
                  setIncomplete(null);
                  onTranslate(incomplete.locale, incomplete.version);
                }}
                className="font-bold hover:underline cursor-pointer"
              >
                {t("translateRest")}
              </button>
            ) : (
              <span>{t("translateAskEditor")}</span>
            )}
          </div>
        )}
        <ul className="flex flex-col gap-2">
          {versions.map((v, index) => {
            const release = isReleaseVersion(v.version);
            // FLF-484: bản phát hành có Track Changes gộp, so với bản ổn định liền trước (phát hành hoặc bản gốc import), không phải bản nháp cuối
            const trackedBase = release
              ? (versions.slice(index + 1).find((o) => o.kind === "release" || o.kind === "imported")?.version ?? null)
              : v.based_on;
            return (
              <li
                key={v.version}
                className={`rounded-control px-3 py-2.5 flex flex-col gap-1.5 ${selected === v.version ? "bg-primary-soft" : "bg-surface-container-low"}`}
              >
                <div className="flex items-center gap-2">
                  {onSelect ? (
                    <button type="button" onClick={() => onSelect(v.version)} className="font-extrabold text-on-surface text-heading hover:underline" aria-label={t("viewVersion", { version: v.version })}>
                      {v.version}
                    </button>
                  ) : (
                    <span className="font-extrabold text-on-surface text-heading">{v.version}</span>
                  )}
                  <span
                    className={`px-2 py-0.5 rounded-full text-caption font-bold ${
                      release ? "bg-success-soft text-success" : v.kind === "imported" ? "bg-surface-container-high text-on-surface-medium" : "bg-accent-gold-soft text-accent-gold-text"
                    }`}
                  >
                    {/* FLF-318: dự án tạo SRS đã chốt — bản gốc 1.0 là bản Lead ký, không có file upload */}
                    {v.kind === "imported" && release && !v.has_original_file ? L.signedBaseline() : L.versionKind(v.kind)}
                  </span>
                  <span className="ml-auto text-caption text-on-surface-subtle">{L.formatDateTime(v.created_at)}</span>
                </div>
                {v.system_change && <p className="text-caption text-on-surface-variant leading-relaxed">{L.humanizeText(v.system_change.summary)}</p>}
                {v.cr_ids.length > 0 && (
                  <div className="flex flex-wrap gap-1 text-caption">
                    {v.cr_ids.map((id) => (
                      <Link key={id} href={crHref(projectId, id)} scroll={false} className="px-1.5 py-0.5 rounded bg-surface-container-high text-on-surface-medium font-semibold hover:bg-outline">
                        {id}
                      </Link>
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => void download(v.version, "auto")}
                    disabled={busy !== null}
                    className="px-2.5 py-1 rounded-control bg-surface-container-high text-body font-bold text-on-surface hover:bg-surface-container-highest disabled:opacity-50"
                  >
                    {busy === `download:${v.version}:auto:docx`
                      ? t("downloading")
                      : release
                        ? t("downloadClean")
                        : v.kind === "imported"
                          ? v.has_original_file
                            ? t("downloadRendered")
                            : t("downloadOriginalVersion")
                          : t("downloadDraft")}
                  </button>
                  {/* FLF-316: cùng file ở trên, chuyển sang PDF ở BE — bố cục y hệt bản Word */}
                  <button
                    type="button"
                    onClick={() => void download(v.version, "auto", "pdf")}
                    disabled={busy !== null}
                    title={t("downloadPdfTitle")}
                    className="px-2.5 py-1 rounded-control bg-surface-container-high text-body font-semibold text-on-surface-variant hover:bg-surface-container-highest disabled:opacity-50"
                  >
                    {busy === `download:${v.version}:auto:pdf` ? t("creatingPdf") : t("downloadPdf")}
                  </button>
                  {/* FLF-334 B: bản đã chốt (có baseline) của dự án chuyển từ mode 2 — dựng lại bằng ngôn ngữ còn lại */}
                  {otherLanguage && v.other_language_available && (
                    <button
                      type="button"
                      onClick={() => void download(v.version, "auto", "docx", otherLanguage)}
                      disabled={busy !== null}
                      title={t("downloadInLanguageTitle", { language: tLanguage(otherLanguage) })}
                      className="px-2.5 py-1 rounded-control bg-surface-container-high text-body font-semibold text-on-surface-variant hover:bg-surface-container-highest disabled:opacity-50"
                    >
                      {busy === `download:${v.version}:auto:docx:${otherLanguage}` ? t("downloading") : t("downloadInLanguage", { language: tLanguage(otherLanguage) })}
                    </button>
                  )}
                  {v.has_original_file && (
                    <button
                      type="button"
                      onClick={() => void download(v.version, "original")}
                      disabled={busy !== null}
                      title={t("originalFileTitle")}
                      className="px-2.5 py-1 rounded-control bg-surface-container-high text-body font-semibold text-on-surface-variant hover:bg-surface-container-highest disabled:opacity-50"
                    >
                      {busy === `download:${v.version}:original:docx` ? t("downloading") : t("downloadOriginalFile")}
                    </button>
                  )}
                  {/* BPMN 3.14 (mode 1 v3): bản có đánh dấu của CR — Track Changes + comment, tác giả là mã CR */}
                  {!v.has_tracked_file && v.tracked_unavailable_reason && (
                    <span role="note" className="text-caption text-on-surface-muted">
                      {t(`trackedUnavailable.${v.tracked_unavailable_reason}`)}
                    </span>
                  )}
                  {v.has_tracked_file && (
                    <button
                      type="button"
                      onClick={() => void download(v.version, "tracked")}
                      disabled={busy !== null}
                      title={
                        v.cr_ids.length === 0
                          ? t("trackedTitleSystem", { base: trackedBase ?? v.based_on ?? "" })
                          : trackedBase
                          ? t("trackedTitle", { base: trackedBase, authors: v.cr_ids.join(", ") })
                          : t("trackedTitlePrevious", { authors: v.cr_ids.join(", ") })
                      }
                      className="px-2.5 py-1 rounded-control bg-primary-soft text-body font-bold text-primary-hover hover:bg-primary-fixed disabled:opacity-50"
                    >
                      {busy === `download:${v.version}:tracked:docx` ? t("downloading") : t("downloadTracked")}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
