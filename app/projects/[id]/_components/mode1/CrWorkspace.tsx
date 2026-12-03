"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { CR_TERMINAL_STATUSES, type CrLocation } from "@/types/change-request";
import Icon from "@/components/ui/Icon";
import PageSkeleton from "@/components/ui/PageSkeleton";
import { AiWaitLine } from "@/components/ui/ai-activity";
import CrStepProgress, { stepOfBusy } from "./cr-step-progress";
import { useChangeRequest, type CrBusy } from "../../hooks/mode1/useChangeRequest";
import ChangeGroupPanel from "./ChangeGroupPanel";
import ClarifyPanel from "./ClarifyPanel";
import { MaterialList } from "./CrMaterials";
import CrTimeline from "./CrTimeline";
import ImpactList from "./ImpactList";
import { useMode1Labels } from "./i18n";
import ReasonDialog from "./ReasonDialog";
import { personLabel } from "@/lib/person-label";

/** Vị trí AI cần (đề xuất lại): chưa kết luận, hoặc kiểm trượt mà không phải sửa tay — cùng luật `needsProposal` BE. */
export const needsProposal = (l: CrLocation): boolean => !l.manual && (l.conclusion === null || (l.verify !== null && !l.verify.code_ok));


/** Hành động đang chờ AI trả lời (khác ghi quyết định / đóng / huỷ). */
const AI_BUSY: ReadonlySet<CrBusy> = new Set(["clarify", "propose", "verify", "revise", "resume", "answers", "material"]);

interface CrWorkspaceProps {
  projectId: string;
  crId: string;
  /** Sau bước có thể đổi credit / version (header). */
  onChanged?: () => void;
  /** Viewer: chỉ xem CR — ẩn mọi nút hành động (BE cũng chặn ghi với 403). */
  readOnly?: boolean;
  /** BF §3.2 / UC-45 A6: người đang xem — CR của người khác treo ở người tạo (không mở vào chat của mình). */
  myUserId?: string | null;
  /** UC-48 (AC-48.2): Huỷ CR chỉ người tạo hoặc Lead. */
  orgRole?: string | null;
}

/**
 * Workspace một change request (3.1–3.14): mọi nút hành động chọn theo `status` BE trả. Bước AI (làm rõ, đề
 * xuất, kiểm) chạy đồng bộ; hết credit / lỗi AI ⇒ CR `paused` + nút tiếp tục.
 */
export default function CrWorkspace({ projectId, crId, onChanged, readOnly = false, myUserId = null, orgRole = null }: CrWorkspaceProps) {
  const t = useTranslations("mode1.crWorkspace");
  const tAi = useTranslations("aiActivity.labels");
  const L = useMode1Labels();
  const cr = useChangeRequest(projectId, crId);
  const [cancelOpen, setCancelOpen] = useState(false);

  if (cr.loading) return <PageSkeleton rows={2} label={t("loading")} />;
  if (!cr.detail) {
    return (
      <div role="alert" className="bg-error-container text-on-error-container rounded-control px-4 py-3 text-body">
        {cr.error ?? t("notFound")}
      </div>
    );
  }

  const { change_request: c, locations, groups, pending_questions } = cr.detail;
  const busy = cr.busy !== null;
  const terminal = CR_TERMINAL_STATUSES.includes(c.status);

  /**
   * FLF-375: popup CR chỉ để xem lại / Lead duyệt gói. Mọi bước của CR đang mở (làm rõ, đề xuất, kiểm, xác nhận) làm trong
   * khung chat — một chỗ làm việc, không có bộ nút thứ hai.
   */
  // Không biết mình là ai (props cũ) ⇒ coi như của mình, giữ hành vi cũ; BE vẫn chặn 403 `CR_NOT_REQUESTER`
  const mine = !myUserId || c.created_by === myUserId;
  const canCancel = mine || orgRole === "lead";
  let next: ReactNode = null;
  if (!mine && (c.paused || !terminal)) {
    next = <Step text={t("heldByOther", { who: personLabel(c.created_by_name, c.created_by_email, c.requester) ?? "", status: L.crStatus(c.status) })} />;
  } else if (c.paused || !terminal) {
    next = (
      <Step text={t("inChatText", { status: L.crStatus(c.status) })}>
        <Link href={`/projects/${projectId}?openCr=${encodeURIComponent(c.cr_id)}`} className="px-4 py-2 rounded-control bg-primary text-on-primary hover:bg-primary-hover text-body font-bold">
          {t("openInChat")}
        </Link>
      </Step>
    );
  } else if (c.status === "released") {
    next = (
      <Step
        tone="ok"
        text={c.result_doc_version ? t("releasedText", { version: c.result_doc_version, crId: c.cr_id }) : t("releasedNewText", { crId: c.cr_id })}
      >
        <Link href={`/projects/${projectId}`} className="px-4 py-2 rounded-control bg-success text-on-primary text-body font-bold">
          {t("viewDoc")}
        </Link>
      </Step>
    );
  } else if (c.status === "written") {
    next = (
      <Step
        tone="ok"
        text={c.result_doc_version ? t("writtenText", { version: c.result_doc_version, crId: c.cr_id }) : t("writtenNewText", { crId: c.cr_id })}
      >
        <Link href={`/projects/${projectId}`} className="px-4 py-2 rounded-control bg-success text-on-primary text-body font-bold">
          {t("viewDoc")}
        </Link>
      </Step>
    );
  } else if (c.status === "rejected" || c.status === "cancelled") {
    next = <Step tone="muted" text={c.closed_reason ? t("closedReasonText", { status: L.crStatus(c.status), reason: c.closed_reason }) : t("closedText", { status: L.crStatus(c.status) })} />;
  }

  // Viewer: thay bước tiếp theo (toàn nút hành động) bằng lời nhắc; CR đã kết thúc thì vẫn hiện kết quả như thường
  if (readOnly && !terminal) {
    next = <Step tone="muted" text={t("viewerText")} />;
  }

  return (
    <div className="flex flex-col gap-4 max-w-[980px] w-full mx-auto">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[260px]">
          <h2 className="text-title font-extrabold text-on-surface">{c.title}</h2>
          <p className="text-body text-on-surface-muted">
            {L.crSource(c.source.kind)}
            {L.sourceRefLabel(c.source.ref) ? ` · ${L.sourceRefLabel(c.source.ref)}` : ""}
            {t("meta", { requester: c.requester, created: L.formatDateTime(c.created_at), version: c.base_doc_version })}
          </p>
        </div>
        {!terminal && !readOnly && canCancel && (
          <button type="button" onClick={() => setCancelOpen(true)} disabled={busy} className="px-3 py-1.5 rounded-control bg-error-container text-body font-bold text-error disabled:opacity-50">
            {t("cancelCr")}
          </button>
        )}
      </div>

      <CrTimeline status={c.status} />

      {/* Mã CR đã ở tiêu đề popup, đường về danh sách ở trên; mô tả trùng tiêu đề thì không lặp lại */}
      {c.description.trim() && c.description.trim() !== c.title.trim() && (
        <p className="text-body text-on-surface whitespace-pre-wrap bg-surface-container-low rounded-card p-3.5">{c.description}</p>
      )}

      {c.seed && (
        <p className="text-body text-primary-hover bg-primary-soft rounded-control px-3.5 py-2.5" aria-label={t("seedAria")}>
          {c.seed.targets.length ? t("seedTargets", { count: c.seed.ops.length, targets: c.seed.targets.length }) : t("seed", { count: c.seed.ops.length })}
        </p>
      )}

      {c.materials.length > 0 && (
        <section className="flex flex-col gap-2 bg-surface-container-low rounded-card p-3.5" aria-label={t("materialsAria")}>
          <h3 className="font-bold text-on-surface text-body">{t("materialsTitle", { count: c.materials.length })}</h3>
          <MaterialList
            items={c.materials.map((m) => ({ key: m.material_id, name: m.name, kind: m.kind, text: m.text, truncated: m.truncated, round: m.round }))}
            busy={false}
          />
        </section>
      )}

      {cr.error && (
        <div role="alert" className="flex items-center gap-3 bg-error-container text-on-error-container px-4 py-3 rounded-control text-body">
          <span className="flex-1">{cr.error}</span>
          <button type="button" onClick={cr.clearError} className="hover:opacity-75" aria-label={t("errorClose")}>
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {/* FLF-519: bước của CR ⇒ danh sách bước; việc AI khác (khoá lại, chạy tiếp, đọc tài liệu) giữ dòng chờ chung */}
      {cr.busy && AI_BUSY.has(cr.busy) &&
        (stepOfBusy(cr.busy) ? (
          <CrStepProgress step={stepOfBusy(cr.busy)!} locations={locations.length} />
        ) : (
          <AiWaitLine label={tAi("working")} kind="document" />
        ))}

      {next}

      {(c.clarifications.length > 0 || pending_questions.length > 0) && (
        <ClarifyPanel
          key={`${c.clarifications.length}:${pending_questions.join("|")}`}
          cr={c}
          pendingQuestions={[]}
          busy={false}
          onAnswer={() => undefined}
        />
      )}

      {c.missing_info.length > 0 && !terminal && (
        <div className="bg-accent-gold-soft rounded-control px-3.5 py-2.5 text-body text-accent-gold-text" aria-label={t("missingInfoAria")}>
          <p className="font-bold">{t("missingInfoTitle")}</p>
          <ul className="list-disc pl-5">
            {c.missing_info.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
      )}

      {c.status === "written" || c.status === "released" || c.status === "rejected" ? (
        <ChangeGroupPanel groups={groups} locations={locations} />
      ) : (
        <ImpactList locations={locations} />
      )}

      <ReasonDialog
        key={cancelOpen ? "cancel" : "none"}
        open={cancelOpen}
        title={t("cancelTitle")}
        description={t("cancelDescription")}
        confirmLabel={t("cancelCr")}
        busy={cr.busy === "cancel"}
        onClose={() => setCancelOpen(false)}
        onConfirm={(reason) => {
          void cr.cancel(reason).then((ok) => {
            if (ok) {
              setCancelOpen(false);
              onChanged?.();
            }
          });
        }}
      />
    </div>
  );
}

function Step({ text, tone = "info", children }: { text: string; tone?: "info" | "warn" | "ok" | "muted"; children?: ReactNode }) {
  const t = useTranslations("mode1.crWorkspace");
  const cls = {
    info: "bg-primary-soft text-primary-hover",
    warn: "bg-accent-gold-soft text-accent-gold-text",
    ok: "bg-success-soft text-success",
    muted: "bg-surface-container-high text-on-surface-variant",
  }[tone];
  return (
    <div className={`flex flex-wrap items-center gap-3 rounded-control px-4 py-3 text-body ${cls}`} aria-label={t("stepAria")}>
      <p className="flex-1 min-w-[220px]">{text}</p>
      {children}
    </div>
  );
}
