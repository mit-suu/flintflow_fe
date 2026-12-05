"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import type { OrgRole } from "@/types/organization";
import type { Migration, TemplateCurrent } from "@/types/template-migration";
import { isOpenMigration } from "@/types/template-migration";
import { useTemplateMigration } from "../../hooks/useTemplateMigration";
import type { MigrationTargetQuery } from "./href";
import ReviewShell from "./review/ReviewShell";
import OpenCrNotice from "./OpenCrNotice";
import SummaryStep from "./SummaryStep";
import TargetPicker from "./TargetPicker";

interface TemplateMigrationScreenProps {
  projectId: string;
  orgRole: OrgRole | null;
  /** Org của dự án — nguồn danh sách mẫu để chọn. */
  /** `undefined` = dự án chưa tải xong, chưa biết org. */
  orgId: string | null | undefined;
  /** Đích điền sẵn (nút "Cập nhật" của thông báo bản mới). */
  preselect?: MigrationTargetQuery | null;
  /** Đổi trạng thái xong: tài liệu, cờ, project cần đọc lại. */
  onChanged?: () => void;
  /** Áp dụng xong: nơi gọi đưa người dùng về workspace (mục thiếu + Hoàn tác nằm ở panel Công cụ, không ở màn này). */
  onApplied?: (migration: Migration) => void;
  /** Mẫu + bản dự án đang theo (`GET /projects/:id` → `template_current`) — bước chọn mẫu không cho chọn lại đúng bản đó. */
  currentTemplate?: TemplateCurrent | null;
  /** Đầu trang (quay lại, tiêu đề): đi cùng cột nội dung — cột giữa vừa đọc ở các bước thường, trải rộng ở bước Xem lại. */
  header?: (compact: boolean) => ReactNode;
}

const STEPS = ["target", "review", "apply"] as const;
type Step = (typeof STEPS)[number];

/** `mapping_review` / `decisions` cùng là bước Xem lại thay đổi; bấm Tiếp tục chỉ chuyển màn (`viewApply`), chốt `ready` lúc Áp dụng. */
const stepOf = (m: Migration | null, viewApply: boolean): Step | "applying" | "failed" => {
  // Chưa có lần đổi mẫu mở (kể cả vừa áp dụng xong) ⇒ chọn mẫu: kết quả lần trước xem ở workspace
  if (!m || !isOpenMigration(m.state)) return "target";
  if (m.state === "mapping_review" || m.state === "decisions") return viewApply ? "apply" : "review";
  if (m.state === "ready") return "apply";
  return m.state === "apply_failed" ? "failed" : "applying";
};

/**
 * Màn đổi mẫu (trang `/projects/:id/template`), 3 bước: chọn mẫu đích → xem lại thay đổi (ghép cặp + quyết định, chọn sẵn phương án miễn phí;
 * đổi ngược: Giữ / Hoàn tác) → áp dụng từ dàn tiêu đề tài liệu sau khi đổi. Mọi bước đọc/ghi qua `useTemplateMigration` (BE là nguồn sự
 * thật); 409 dữ liệu đổi giữa chừng đưa về bước xem lại kèm thông báo.
 */
export default function TemplateMigrationScreen({ projectId, orgId, orgRole, preselect = null, onChanged, onApplied, currentTemplate = null, header }: TemplateMigrationScreenProps) {
  const t = useTranslations("mode1.templateMigration");
  const m = useTemplateMigration(projectId, { detail: true, fallbackError: t("actionFailed") });
  const [viewApply, setViewApply] = useState(false);
  const isLead = orgRole === "lead";

  const current = m.current;
  // 409 STALE đưa lần đổi mẫu về bước xem lại: không giữ màn Áp dụng
  const base = stepOf(current, viewApply && !m.stale);
  const step = base;
  const stepIndex = STEPS.indexOf(step as Step);

  const column = "mx-auto flex w-full max-w-[880px] flex-col gap-5";
  if (m.loading)
    return (
      <div className={column}>
        {header?.(false)}
        <p className="text-body text-on-surface-muted">{t("loading")}</p>
      </div>
    );

  /** Mọi thay đổi trạng thái đều báo ra ngoài để thẻ công cụ và project đọc lại (hai nơi giữ trạng thái riêng). */
  const afterChange = async (run: () => Promise<Migration | null>) => {
    const done = await run();
    if (done) {
      setViewApply(false);
      onChanged?.();
      if (done.state === "applied") onApplied?.(done);
    }
  };

  return (
    <div className={step === "review" && current ? "flex flex-col gap-5" : column}>
      {/* Bước Xem lại: header dính đã có tiêu đề "Đổi sang mẫu …" ⇒ đầu trang chỉ còn nút quay lại */}
      {header?.(step === "review" && current !== null)}
      {/* Bước Xem lại có header dính riêng (kèm 3 bước) */}
      {stepIndex >= 0 && step !== "review" && (
        // Thanh bước: số trong vòng tròn nối bằng đường kẻ; bước đã qua có dấu tích, bước hiện tại tô màu chính
        <ol aria-label={t("stepsLabel")} className="flex items-center gap-2">
          {STEPS.map((s, i) => {
            const now = i === stepIndex;
            const done = i < stepIndex;
            return (
              <li key={s} aria-current={now ? "step" : undefined} className="flex min-w-0 items-center gap-2">
                {i > 0 && <span aria-hidden className={`h-0.5 w-6 shrink-0 rounded-full sm:w-10 ${done || now ? "bg-primary/60" : "bg-surface-container-highest"}`} />}
                <span
                  aria-hidden
                  className={`grid size-6 shrink-0 place-items-center rounded-full text-caption font-bold tabular-nums ${now ? "bg-primary text-on-primary shadow-[0_2px_8px_rgba(106,98,196,0.35)]" : done ? "bg-primary-soft text-primary" : "bg-surface-container-high text-on-surface-muted"}`}
                >
                  {done ? <Icon name="check" size={12} /> : i + 1}
                </span>
                {/* Màn hẹp chỉ hiện nhãn bước hiện tại (nhãn khác thành số), tránh cắt chữ */}
                <span className={`whitespace-nowrap text-body ${now ? "font-bold text-on-surface" : done ? "sr-only sm:not-sr-only font-semibold text-on-surface-variant" : "sr-only sm:not-sr-only text-on-surface-muted"}`}>
                  <span className="sr-only">{i + 1}. </span>
                  {t(`steps.${s}`)}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {m.stale && (
        <p role="alert" className="rounded-card bg-accent-gold-soft p-3 text-body text-accent-gold-text">
          {t("stale")}
        </p>
      )}
      {m.error && !m.stale && (
        <p role="alert" className="rounded-card bg-error-container p-3 text-body text-on-error-container">
          {m.error}
        </p>
      )}
      <OpenCrNotice projectId={projectId} items={m.openCrs} />

      {step === "target" && (
        <TargetPicker
          orgId={orgId}
          canPublish={isLead}
          busy={m.busy === "start"}
          preselect={preselect}
          previous={m.latestApplied?.previous_template ?? null}
          previousStandard={m.latestApplied?.previous_standard === true}
          current={currentTemplate}
          onStart={(input) => void afterChange(() => m.start(input))}
        />
      )}

      {step === "review" && current && (
        <ReviewShell
          migration={current}
          busy={m.busy !== null}
          // Mọi thao tác ở bước xem lại giữ người dùng ở bước này (kể cả sau khi 409 STALE đưa về đây)
          onDecide={(change) => {
            setViewApply(false);
            return m.decide(change);
          }}
          onEditPairs={(edits) => {
            setViewApply(false);
            return m.editPairs(edits);
          }}
          onRevertPlacements={(oldKeys) => {
            setViewApply(false);
            return m.revertPlacements(oldKeys);
          }}
          onEditMapping={(edits) => {
            setViewApply(false);
            return m.editMapping(edits);
          }}
          onContinue={() => {
            m.clearNotices();
            setViewApply(true);
          }}
          onCancel={() => void afterChange(m.cancel)}
        />
      )}

      {step === "apply" && current && (
        <SummaryStep
          migration={current}
          applying={m.busy === "apply"}
          busy={m.busy !== null}
          brokenLinks={m.brokenLinks}
          rejectedItems={m.rejectedItems}
          onApply={() => void afterChange(m.readyAndApply)}
          onBack={current.state === "ready" ? undefined : () => setViewApply(false)}
          onCancel={() => void afterChange(m.cancel)}
        />
      )}

      {step === "applying" && (
        <div className="flex flex-col items-start gap-3">
          <p role="status" className="text-body text-on-surface-variant">
            {t(current?.state === "reverting" ? "revertingElsewhere" : "applyingElsewhere")}
          </p>
          <Button variant="secondary" size="sm" onClick={() => void m.reload()}>
            {t("refresh")}
          </Button>
        </div>
      )}

      {step === "failed" && current && (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="rounded-card bg-error-container p-3 text-body text-on-error-container">
            {t("applyFailed")}
          </p>
          <Button loading={m.busy === "restore"} disabled={m.busy !== null} onClick={() => void afterChange(m.restore)}>
            {t("restore")}
          </Button>
        </div>
      )}

    </div>
  );
}

