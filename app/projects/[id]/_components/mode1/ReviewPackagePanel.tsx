"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { AiWaitLine } from "@/components/ui/ai-activity";
import { AlertTriangle, Lock } from "lucide-react";
import { ApiClientError } from "@/lib/api/client";
import { getSpine } from "@/lib/api/spine";
import { getReviewPackage, releaseDocument, requestPackageChanges, submitReviewPackage } from "@/lib/api/versions";
import type { ReviewPackage } from "@/types/doc-version";
import PersonName from "@/components/ui/PersonName";
import Skeleton from "@/components/ui/Skeleton";
import InfoTip, { DisabledReasonTip } from "@/components/ui/info-tip";
import type { Flag } from "@/types/spine";
import type { OrgRole } from "@/types/organization";
import { useMode1Labels } from "./i18n";
import { crHref } from "./prefill";
import { KeptConflictsBlock, SuspectedFlagsBlock, useLeadFlagReview } from "../LeadFlagReview";
import { useFlagCrHref } from "./flag-cr-href";
import DisclosureChevron, { SUMMARY_RESET_CLASS } from "@/components/ui/disclosure-chevron";
import { SourceCommentLine } from "../comment-trace";

interface ReviewPackagePanelProps {
  projectId: string;
  /** Vai trò trong org: Lead duyệt / yêu cầu sửa / phát hành; Analyst gửi duyệt; Viewer chỉ xem. */
  role: OrgRole | null;
  /** Sau khi gửi / yêu cầu sửa / phát hành: tải lại Spine, cờ, version. */
  onChanged: () => void;
  /** Đổi giá trị ⇒ tải lại gói (vd CR vừa ghi bản nháp ở khung chat). */
  refreshToken?: number;
  /** Số mục thiếu sau đổi mẫu còn cờ đỏ (cờ `template_section_empty`, sau khi đã đổi mẫu) — chặn gửi duyệt / phát hành, nêu rõ lý do. */
  migrationMissing?: number;
  /** FLF-507: cờ đỏ đang mở (BE tính) — liệt kê trong thẻ "chưa gửi duyệt / phát hành được" kèm lối tạo CR từng cờ. */
  redFlags?: Flag[];
  /** FLF-528: mọi cờ của dự án - Lead thấy mâu thuẫn đã giữ nguyên và xác nhận từng cờ nghi sai nghiệp vụ trước khi duyệt / phát hành. */
  allFlags?: Flag[];
}

/** Chip mã CR / loại thay đổi: không xuống dòng (trước đây "CR-001" gãy thành hai dòng ở panel hẹp). */
const CHIP = "shrink-0 whitespace-nowrap px-2 py-0.5 rounded-inner text-caption font-bold";

/** Một nhóm mục của gói (CR, thay đổi hệ thống): nhãn nhỏ kèm số mục, danh sách bên dưới. */
function PackageGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-caption font-bold text-on-surface-muted">{title}</h4>
      {children}
    </div>
  );
}

/** Một mục của gói: thẻ phẳng, dòng trên chip + tiêu đề (cắt một dòng, đủ chữ ở tooltip), dòng dưới người ghi (tên + email). */
function PackageRow({ chip, title, person, source }: { chip: ReactNode; title: string; person: ReactNode; source?: ReactNode }) {
  return (
    <li className="flex flex-col gap-1 rounded-control bg-surface-container-lowest px-3 py-2.5">
      <div className="flex min-w-0 items-start gap-2">
        {chip}
        <span className="min-w-0 flex-1 line-clamp-2 text-body text-on-surface" title={title}>
          {title}
        </span>
      </div>
      <div className="flex min-w-0 text-caption text-on-surface-variant">{person}</div>
      {source && <div className="flex min-w-0">{source}</div>}
    </li>
  );
}

/** Số cờ đỏ hiện trong thẻ chặn; phần còn lại xem ở danh sách cờ phía trên panel. */
const BLOCKER_FLAGS_SHOWN = 5;

const REASON_MIN = 10;

/**
 * Gói đã tải gần nhất theo dự án: panel Công cụ đóng / mở lại (hoặc đổi panel) thì hiện ngay gói cũ rồi tải lại ngầm, không
 * quay về khung chờ trong lúc BE trả lời.
 */
const lastPackage = new Map<string, ReviewPackage | null>();
/** Chỉ cho test: mỗi test bắt đầu như lần mở đầu tiên. */
export const _clearReviewPackageCache = (): void => lastPackage.clear();

/**
 * Gói duyệt (FLF-330, business-flow §3.2 C-7 — CR kiểu GitHub): bản nháp chung = baseline gốc + mọi CR BA đã xác nhận;
 * BA **gửi Lead duyệt cả gói** (cờ đỏ = 0) ⇒ bản nháp khoá; Lead **duyệt cả gói** (= phát hành số chính) hoặc **yêu cầu
 * sửa** kèm lý do ⇒ mở khoá. Lead tự làm thì phát hành thẳng từ đây. Không duyệt từng CR.
 */
export default function ReviewPackagePanel({ projectId, role, onChanged, refreshToken = 0, migrationMissing = 0, redFlags = [], allFlags = [] }: ReviewPackagePanelProps) {
  const t = useTranslations("mode1.reviewPackage");
  const L = useMode1Labels();
  const flagCrHref = useFlagCrHref(projectId);
  const review = useLeadFlagReview(projectId, allFlags, role === "lead");
  const [pkg, setPkg] = useState<ReviewPackage | null>(() => lastPackage.get(projectId) ?? null);
  const [loading, setLoading] = useState(() => !lastPackage.has(projectId));
  const [busy, setBusy] = useState<"submit" | "changes" | "release" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [blockingFlags, setBlockingFlags] = useState<Flag[]>([]);
  const [asking, setAsking] = useState<"changes" | "release" | "submit" | null>(null);
  const [reason, setReason] = useState("");
  // FLF-492: AI viết gọn mô tả dòng CR trong Record of Changes khi phát hành — mặc định tắt
  const [conciseRecord, setConciseRecord] = useState(false);

  const reload = useCallback(
    () =>
      getReviewPackage(projectId)
        .then((res) => {
          lastPackage.set(projectId, res.data ?? null);
          setPkg(res.data ?? null);
          setError(null);
        })
        .catch((err: unknown) => setError(L.errorText(err, t("loadFailed"))))
        .finally(() => setLoading(false)),
    // `L` đổi tham chiếu mỗi render — chỉ tải lại theo project
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [projectId]
  );

  useEffect(() => {
    void reload();
  }, [reload, refreshToken]);

  const run = async (kind: "submit" | "changes" | "release", fn: (baseVersion: number) => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    setBlockingFlags([]);
    try {
      const spine = await getSpine(projectId);
      await fn(spine.data?.spine_version ?? 0);
      setAsking(null);
      setReason("");
      setConciseRecord(false);
      await reload();
      // Phát hành dùng hết xác nhận cờ nghi sai (cờ vẫn mở): hỏi lại để không còn hiện "Đã xác nhận" cho bản vừa phát hành
      if (kind === "release") await review.reloadAcknowledgements();
      onChanged();
    } catch (err) {
      setError(L.errorText(err, t("actionFailed")));
      if (err instanceof ApiClientError && (err.code === "RELEASE_RED_FLAGS_OPEN" || err.code === "SUSPECTED_FLAGS_UNACKNOWLEDGED")) setBlockingFlags((err.meta?.flags as Flag[] | undefined) ?? []);
      if (err instanceof ApiClientError && (err.code === "SPINE_VERSION_CONFLICT" || err.code === "PACKAGE_ALREADY_SUBMITTED")) await reload();
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <div role="status" aria-label={t("loading")} className="flex flex-col gap-2.5">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-6 w-1/2" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    );
  }
  if (!pkg) {
    return error ? (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-body text-error bg-error-container rounded-control px-3 py-2">
        <span className="flex-1 min-w-[160px]">{error}</span>
        <button
          type="button"
          className="px-3 py-1 rounded-control bg-surface-container-lowest text-body font-bold text-error cursor-pointer"
          onClick={() => {
            setLoading(true);
            void reload();
          }}
        >
          {t("retry")}
        </button>
      </div>
    ) : (
      <p className="text-body text-on-surface-muted bg-surface-container-low rounded-control px-3 py-3">{t("empty")}</p>
    );
  }

  const isLead = role === "lead";
  // Chỉ Analyst gửi Lead duyệt; Lead tự duyệt, không qua bước gửi (BF C-7) ⇒ Lead chỉ có "Phát hành thẳng"
  const canSubmit = role === "analyst" && pkg.status !== "pending";
  const systemChanges = pkg.system_changes ?? [];
  // FLF-466: thay đổi hệ thống (đổi mẫu, vẽ lại màn) cũng là nội dung của gói: gói chỉ có mục này vẫn gửi / phát hành được
  const count = pkg.change_requests.length + systemChanges.length;
  const pending = pkg.status === "pending";
  // CR đang soạn ở khung chat chưa nằm trong bản nháp nên không chặn gửi / phát hành (business-flow §3.2 C-7); chỉ cờ đỏ chặn
  const submitBlocked =
    count === 0
      ? t("blockedEmpty")
      : migrationMissing > 0
        ? t("blockedMigrationMissing", { count: migrationMissing })
        : pkg.red_open > 0
          ? t("blockedRed", { count: pkg.red_open })
          : null;
  const migrationBlock = migrationMissing > 0 ? t("blockedMigrationMissing", { count: migrationMissing }) : null;
  // FLF-528: Lead phải xác nhận từng cờ nghi sai nghiệp vụ trước khi duyệt / phát hành (BE cũng chặn bằng SUSPECTED_FLAGS_UNACKNOWLEDGED)
  const ackBlock = isLead && review.pending > 0 ? t("blockedUnacknowledged", { count: review.pending }) : null;
  const releaseBlock = ackBlock ?? migrationBlock;
  // Gói đang chờ duyệt không có `submitBlocked` nhưng vẫn không duyệt được khi còn mục thiếu
  const shownBlock = submitBlocked ?? (pending && isLead ? migrationBlock : null);
  // FLF-507: lý do chặn là thẻ đặt TRÊN nút (trước đây là một dòng chữ nhỏ dưới nút, dễ bỏ qua). Gói rỗng không phải lỗi ⇒ chỉ ghi chú.
  const showBlocker = shownBlock !== null && count > 0 && asking === null && (canSubmit || isLead);
  const blockerFlags = migrationMissing === 0 && pkg.red_open > 0 ? redFlags : [];
  const btn = "px-3 py-1.5 rounded-control text-body font-bold disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer";

  return (
    <section className="flex flex-col gap-3" aria-label={t("aria")}>
      {/* Panel hẹp ⇒ pill trạng thái xuống dòng chứ không bị ép/cắt ở mép phải */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-1 text-heading font-extrabold text-on-surface">
          {t("title")}
          {count === 0 && <InfoTip text={t("empty")} />}
        </h3>
        <span
          className={`shrink-0 whitespace-nowrap px-2 py-0.5 rounded-full text-caption font-bold ${
            pending ? "bg-primary-soft text-primary-hover" : pkg.status === "changes_requested" ? "bg-error-container text-error" : "bg-surface-container-high text-on-surface-medium"
          }`}
        >
          {t(`status.${pkg.status}`)}
        </span>
      </div>
      {/* Bản nháp hiện "1.0 · 3 thay đổi chưa duyệt" — chỉ số chính (business-flow §2) */}
      <p className="-mt-2 text-body font-semibold text-on-surface-medium">{pkg.draft_label}</p>

      {pending && (
        <p role="status" className="text-body text-primary-hover bg-primary-soft rounded-control px-3 py-2 leading-relaxed">
          {t("lockedNote")}
        </p>
      )}
      {pkg.status === "changes_requested" && pkg.submission?.reason && (
        <p role="status" className="text-body text-on-error-container bg-error-container rounded-control px-3 py-2 leading-relaxed">
          {t("changesRequestedNote", { reason: pkg.submission.reason })}
        </p>
      )}
      {/* FLF-480 (B13): lý do các vòng "Yêu cầu sửa" trước lần gửi lại hiện tại — trước đây mất khi gửi lại. */}
      {pkg.rounds.length > 0 && (
        <details className="group text-body text-on-surface-muted">
          <summary className={`${SUMMARY_RESET_CLASS} flex items-center gap-1 cursor-pointer select-none font-semibold text-on-surface-medium`}>
            <DisclosureChevron />
            {t("previousRounds", { count: pkg.rounds.length })}
          </summary>
          <ul className="list-disc pl-4 mt-1 flex flex-col gap-1">
            {pkg.rounds.map((round, i) => (
              <li key={i}>{round.reason ? t("previousRoundReason", { reason: round.reason }) : null}</li>
            ))}
          </ul>
        </details>
      )}

      {count > 0 ? (
        <>
        {pkg.change_requests.length > 0 && (
          <PackageGroup title={t("crGroupTitle", { count: pkg.change_requests.length })}>
            <ul className="flex flex-col gap-1.5" aria-label={t("listAria")}>
              {pkg.change_requests.map((cr) => (
                <PackageRow
                  key={cr.cr_id}
                  chip={
                    <Link href={crHref(projectId, cr.cr_id)} scroll={false} className={`${CHIP} bg-primary-soft text-primary-hover hover:bg-primary-fixed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}>
                      {cr.cr_id}
                    </Link>
                  }
                  title={L.humanizeText(cr.title)}
                  person={<PersonName name={cr.created_by_name} email={cr.created_by_email} fallback={cr.requester} />}
                  source={cr.source_comment ? <SourceCommentLine source={cr.source_comment} projectId={projectId} /> : undefined}
                />
              ))}
            </ul>
          </PackageGroup>
        )}
        {pkg.tracked_unavailable_reason && (
          <p role="note" className="text-caption text-on-surface-muted">
            {t(`trackedUnavailable.${pkg.tracked_unavailable_reason}`)}
          </p>
        )}
        {systemChanges.length > 0 && (
          <PackageGroup title={t("systemChanges.titleCount", { count: systemChanges.length })}>
            <ul className="flex flex-col gap-1.5" aria-label={t("systemChanges.aria")}>
              {systemChanges.map((sc) => (
                <PackageRow
                  key={sc.ref}
                  chip={<span className={`${CHIP} bg-surface-container-high text-on-surface-medium`}>{t(`systemChanges.type.${sc.type}`)}</span>}
                  title={L.humanizeText(sc.summary)}
                  person={<PersonName name={sc.created_by_name} email={sc.created_by_email} />}
                />
              ))}
            </ul>
          </PackageGroup>
        )}
        </>
      ) : null}

      {isLead && <KeptConflictsBlock state={review} renderMessage={L.humanizeText} />}
      {isLead && <SuspectedFlagsBlock state={review} renderMessage={L.humanizeText} />}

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

      {asking === "changes" && (
        <div className="flex flex-col gap-2 bg-accent-gold-soft rounded-control p-3">
          <label htmlFor="pkg-reason" className="text-body font-semibold text-on-surface">
            {t("reasonLabel", { min: REASON_MIN })}
          </label>
          <textarea id="pkg-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} className="w-full px-3 py-2 rounded-control bg-surface-container-high text-body outline-none resize-none" />
          <div className="flex flex-wrap gap-2 justify-end">
            <button type="button" onClick={() => setAsking(null)} disabled={busy !== null} className={`${btn} bg-surface-container-high text-on-surface-medium`}>
              {t("cancel")}
            </button>
            <button
              type="button"
              disabled={busy !== null || reason.trim().length < REASON_MIN}
              onClick={() => void run("changes", (v) => requestPackageChanges(projectId, v, reason.trim()))}
              className={`${btn} bg-error text-on-error`}
            >
              {busy === "changes" ? t("sending") : t("confirmChanges")}
            </button>
          </div>
        </div>
      )}

      {asking === "release" && (
        <div className="flex flex-col gap-2 bg-primary-soft rounded-control p-3 text-body text-primary-hover">
          <p>{t("confirmReleaseQuestion", { version: pkg.next_version ?? "", count })}</p>
          <label className="flex items-start gap-2 text-body text-on-surface-medium cursor-pointer">
            <input type="checkbox" checked={conciseRecord} disabled={busy !== null} onChange={(e) => setConciseRecord(e.target.checked)} className="mt-1 cursor-pointer" />
            <span>
              {t("conciseRecord")}
              <span className="block text-caption text-on-surface-muted">{t("conciseRecordHint", { credits: pkg.concise_record_credits ?? 0 })}</span>
            </span>
          </label>
          {/* Chỉ khi chọn mô tả gọn mới có AI viết */}
          {busy === "release" && conciseRecord && <AiWaitLine label={t("releasingConcise")} kind="document" />}
          <div className="flex flex-wrap gap-2 justify-end">
            <button type="button" onClick={() => { setAsking(null); setConciseRecord(false); }} disabled={busy !== null} className={`${btn} bg-primary-soft text-on-surface-medium`}>
              {t("cancel")}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void run("release", (v) => (conciseRecord ? releaseDocument(projectId, v, { concise_record: true }) : releaseDocument(projectId, v)))}
              className={`${btn} bg-primary text-on-primary`}
            >
              {busy === "release" ? t("releasing") : t("confirmRelease")}
            </button>
          </div>
        </div>
      )}

      {asking === "submit" && (
        <div className="flex flex-col gap-2 bg-primary-soft rounded-control p-3 text-body text-primary-hover">
          <p>{t("confirmSubmitQuestion", { count })}</p>
          <div className="flex flex-wrap gap-2 justify-end">
            <button type="button" onClick={() => setAsking(null)} disabled={busy !== null} className={`${btn} bg-surface-container-lowest text-on-surface-medium`}>
              {t("cancel")}
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void run("submit", (v) => submitReviewPackage(projectId, v))}
              className={`${btn} bg-primary text-on-primary`}
            >
              {busy === "submit" ? t("sending") : t("confirmSubmit")}
            </button>
          </div>
        </div>
      )}

      {showBlocker && (
        <div role="status" className="flex flex-col gap-2 rounded-control bg-error-container p-3">
          <p className="flex items-center gap-1.5 text-body font-bold text-on-error-container">
            <AlertTriangle aria-hidden size={16} className="shrink-0" />
            {t("blockedTitle")}
          </p>
          <p className="text-body text-on-error-container leading-relaxed">{shownBlock}</p>
          {blockerFlags.length > 0 && (
            <ul className="flex flex-col gap-1" aria-label={t("blockedFlagsAria")}>
              {blockerFlags.slice(0, BLOCKER_FLAGS_SHOWN).map((f) => (
                <li key={f.id} className="flex items-start gap-2 rounded-inner bg-surface-container-lowest/70 px-2 py-1.5">
                  <span className="min-w-0 flex-1 text-caption text-on-surface-dark line-clamp-2" title={L.humanizeText(f.message)}>
                    {L.humanizeText(f.message)}
                  </span>
                  <Link href={flagCrHref(f)} className="shrink-0 text-caption font-bold text-primary hover:underline">
                    {t("createCr")}
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {blockerFlags.length > BLOCKER_FLAGS_SHOWN && (
            <p className="text-caption text-on-error-container">{t("blockedFlagsMore", { count: blockerFlags.length - BLOCKER_FLAGS_SHOWN })}</p>
          )}
        </div>
      )}

      {asking === null && (
        // Gói rỗng: lý do nút tắt hiện khi rê chuột, không thêm dòng chữ
        <DisabledReasonTip reason={count === 0 && (canSubmit || isLead) ? shownBlock : null}>
        <div className="flex flex-wrap gap-2">
          {canSubmit && (
            <button
              type="button"
              disabled={busy !== null || submitBlocked !== null}
              title={submitBlocked ?? undefined}
              onClick={() => setAsking("submit")}
              className={`${btn} bg-primary text-on-primary hover:bg-primary-hover`}
            >
              <span className="inline-flex items-center gap-1.5">
                {submitBlocked !== null && <Lock aria-hidden size={14} />}
                {busy === "submit" ? t("sending") : pkg.status === "changes_requested" ? t("resubmit") : t("submit")}
              </span>
            </button>
          )}
          {isLead && pending && (
            <>
              <button
                type="button"
                disabled={busy !== null || releaseBlock !== null}
                title={releaseBlock ?? undefined}
                onClick={() => setAsking("release")}
                className={`${btn} bg-primary text-on-primary`}
              >
                {t("approveAll")}
              </button>
              <button type="button" disabled={busy !== null} onClick={() => setAsking("changes")} className={`${btn} bg-error-container text-error`}>
                {t("requestChanges")}
              </button>
            </>
          )}
          {isLead && !pending && (
            <button
              type="button"
              disabled={busy !== null || submitBlocked !== null || ackBlock !== null}
              title={submitBlocked ?? ackBlock ?? undefined}
              onClick={() => setAsking("release")}
              className={`${btn} bg-primary-soft text-primary-hover`}
            >
              <span className="inline-flex items-center gap-1.5">
                {(submitBlocked !== null || ackBlock !== null) && <Lock aria-hidden size={14} />}
                {t("releaseDirect")}
              </span>
            </button>
          )}
        </div>
        </DisabledReasonTip>
      )}
    </section>
  );
}
