"use client";

import { useTranslations } from "next-intl";
import {
  ActivityRow,
  ElapsedTimer,
  type ActivityRowStatus,
} from "@/components/ui/ai-activity";

/** Các bước một CR đi qua khi AI chạy (`advance()` của `useCrChat`: clarify → impact → propose → verify), rồi chờ duyệt. */
export const CR_STEPS = [
  "clarify",
  "impact",
  "propose",
  "verify",
  "review",
] as const;
export type CrStep = (typeof CR_STEPS)[number];

/** Việc đang chạy ⇒ bước của danh sách. Việc không thuộc bước nào (huỷ, lưu lựa chọn…) ⇒ `null` (giữ dòng chờ chữ). */
export const stepOfBusy = (busy: string | null): CrStep | null => {
  switch (busy) {
    case "create":
    // Gộp lệnh sửa vào CR = đọc lại yêu cầu rồi làm rõ tiếp
    case "amend":
    case "clarify":
    case "answers":
      return "clarify";
    case "impact":
      return "impact";
    case "propose":
    case "redraft":
      return "propose";
    case "verify":
      return "verify";
    default:
      return null;
  }
};

interface CrStepProgressProps {
  /** Bước đang chạy (`stepOfBusy`). */
  step: CrStep;
  /** Số câu làm rõ đã trả lời - chữ phụ của bước "Làm rõ" khi đã xong. */
  answered?: number;
  /** Số vị trí đã tìm - chữ phụ của bước "Tìm vị trí" khi đã xong. */
  locations?: number;
}

/**
 * FLF-519: thay dòng "AI đang làm" chung bằng danh sách bước của CR - bước xong có dấu tích, bước đang chạy có spinner +
 * đồng hồ, bước sau mờ. Bước suy từ việc đang chạy (không có tiến độ BE nên không có số "2/4"). Giảm chuyển động ⇒ không quay.
 */
export default function CrStepProgress({
  step,
  answered,
  locations,
}: CrStepProgressProps) {
  const t = useTranslations("mode1.crSteps");
  const current = CR_STEPS.indexOf(step);
  const meta = (s: CrStep): string | undefined => {
    if (s === "clarify" && answered) return t("answered", { count: answered });
    if (s === "impact" && locations)
      return t("locations", { count: locations });
    return undefined;
  };
  return (
    <div role="status" aria-label={t("aria")} className="self-start w-full">
      <ol className="flex flex-col">
        {CR_STEPS.map((s, i) => {
          const status: ActivityRowStatus =
            i < current ? "done" : i === current ? "running" : "todo";
          const detail = status === "done" ? meta(s) : undefined;
          return (
            <ActivityRow
              key={s}
              status={status}
              details={detail ? [detail] : []}
              trailing={
                status === "running" ? (
                  <ElapsedTimer
                    key={s}
                    className="ml-1 text-caption text-on-surface-muted"
                  />
                ) : undefined
              }
            >
              {t(s)}
            </ActivityRow>
          );
        })}
      </ol>
    </div>
  );
}
