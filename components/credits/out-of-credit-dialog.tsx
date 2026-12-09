"use client";

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import { onCreditBlock, type CreditBlock } from "@/lib/credit-block";
import { listChangeTurns } from "@/lib/api/spine";
import { getRunEstimate } from "@/lib/api/pipeline";
import { listCrs } from "@/lib/api/change-requests";
import { requestCreditTopup } from "@/lib/api/billing";
import { creditReturnQuery, NEED_MAX, safeReturnTo } from "./safe-return-to";

export interface OutOfCreditHostProps {
  projectId: string;
  /** Lead nạp được credit; Analyst gửi yêu cầu cho Lead. */
  canTopUp: boolean;
  /** Đã có baseline: "đã làm" là số change request đã ghi từ baseline gần nhất, không ước tính phần còn lại. */
  baselined: boolean;
}

interface Progress {
  done: { turns: number; sections: number } | { crs: number } | null;
  remaining: { credits: number; estimate: boolean } | null;
}

/** Làm tròn lên bội số gần nhất cho dễ đọc (12 ⇒ 12, 137 ⇒ 140, 1234 ⇒ 1300). */
const roundUp = (n: number): number => {
  const step = n < 50 ? 1 : n < 1000 ? 10 : 100;
  return Math.ceil(n / step) * step;
};

/**
 * Hộp hết credit (business-flow mục 2, BR-01, UC-57): bật lên mỗi khi một lời gọi AI bị chặn vì ví không đủ, ở đúng trang đang
 * làm. Nói việc bị chặn, credit cần / còn, đã làm gì, còn gì; Lead sang trang nạp (nạp xong quay lại dự án), Analyst gửi Lead.
 * Chỉ gắn ở workspace dự án, không gắn ở trang quản trị.
 */
export default function OutOfCreditHost({ projectId, canTopUp, baselined }: OutOfCreditHostProps) {
  const t = useTranslations("workspace.outOfCredit");
  const router = useRouter();
  const pathname = usePathname();
  const [block, setBlock] = useState<CreditBlock | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [sent, setSent] = useState<"idle" | "sending" | "sent" | "failed">("idle");

  useEffect(() => onCreditBlock((next) => setBlock((current) => current ?? next)), []);

  // Phần "đã làm / còn lại" tải sau, không chặn nút
  useEffect(() => {
    if (!block) return;
    let live = true;
    const done = baselined
      ? listCrs(projectId, "written").then((res) => ({ crs: res.data?.length ?? 0 }))
      : listChangeTurns(projectId).then((res) => {
          const turns = (res.data?.turns ?? []).filter((turn) => !turn.undone && turn.kind !== "undo");
          return { turns: turns.length, sections: new Set(turns.flatMap((turn) => turn.sections)).size };
        });
    const remaining = baselined
      ? Promise.resolve(null)
      : getRunEstimate(projectId, { scope: "all" }).then((res) => {
          const estimate = res.data;
          if (!estimate || estimate.credits_total <= 0) return null;
          return { credits: roundUp(estimate.credits_total), estimate: estimate.screen_estimate?.basis !== "screens" && estimate.screen_estimate != null };
        });
    void Promise.allSettled([done, remaining]).then(([d, r]) => {
      if (!live) return;
      setProgress({ done: d.status === "fulfilled" ? d.value : null, remaining: r.status === "fulfilled" ? r.value : null });
    });
    return () => {
      live = false;
    };
  }, [block, baselined, projectId]);

  if (!block) return null;

  const close = () => {
    setBlock(null);
    setProgress(null);
    setSent("idle");
  };
  // Số credit cần nạp: phần còn lại để xong (trước baseline) hoặc lượt bị chặn, trừ phần ví còn
  const wanted = Math.max(progress?.remaining?.credits ?? 0, block.cost ?? 0);
  const need = wanted > 0 ? Math.min(NEED_MAX, Math.max(1, Math.ceil(wanted - (block.available ?? 0)))) : null;
  const goTopUp = () => {
    const query = creditReturnQuery(need, safeReturnTo(pathname));
    close();
    router.push(`/home/billing${query ? `?${query}` : ""}`);
  };
  const sendToLead = async () => {
    setSent("sending");
    try {
      await requestCreditTopup({ projectId, ...(need !== null ? { needed: need } : {}) });
      setSent("sent");
    } catch {
      setSent("failed");
    }
  };

  return (
    <Modal open onClose={close} title={t("title")}>
      <div className="flex flex-col gap-3 text-body text-on-surface">
        <p>
          {block.cost !== null && block.available !== null
            ? t("costLine", { cost: block.cost, available: block.available })
            : t("blockedLine")}
        </p>
        {progress === null ? (
          <p className="text-on-surface-subtle italic">{t("loadingProgress")}</p>
        ) : (
          <>
            {progress.done && "turns" in progress.done && (
              <p>{t("doneDraft", { turns: progress.done.turns, sections: progress.done.sections })}</p>
            )}
            {progress.done && "crs" in progress.done && <p>{t("doneCrs", { count: progress.done.crs })}</p>}
            {progress.remaining && (
              <p>
                {t("remaining", { credits: progress.remaining.credits })}
                {progress.remaining.estimate && <span className="text-on-surface-subtle"> {t("remainingEstimate")}</span>}
              </p>
            )}
          </>
        )}
        <p className="text-on-surface-variant">{block.resumable ? t("resumeHint") : t("retryHint")}</p>
        {sent === "sent" && <p className="text-primary font-semibold">{t("sent")}</p>}
        {sent === "failed" && <p className="text-error">{t("sendFailed")}</p>}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <Button variant="ghost" size="sm" onClick={close}>
            {t("close")}
          </Button>
          {canTopUp ? (
            <>
              <Button variant="secondary" size="sm" onClick={() => router.push("/home/billing#plans")}>
                {t("upgrade")}
              </Button>
              <Button size="sm" onClick={goTopUp}>
                {t("topUp")}
              </Button>
            </>
          ) : (
            <Button size="sm" onClick={() => void sendToLead()} loading={sent === "sending"} disabled={sent === "sent"}>
              {t("sendToLead")}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
