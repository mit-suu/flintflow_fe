"use client";

import { useId, useState, type MouseEvent, type ReactNode } from "react";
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
  /** Danh sách vị trí đã tìm: nằm trong bước "Tìm vị trí", mặc định thu gọn, mở bằng "Xem chi tiết". */
  locationList?: ReactNode;
}

/**
 * Chữ phụ "N vị trí · Xem chi tiết": danh sách mặc định thu gọn, bấm để mở / thu ngay dưới dòng. Đang mở thì bấm vào vùng nội dung
 * cũng thu lại (danh sách dài khỏi cuộn lên tìm nút) - trừ khi bấm nút / link bên trong hoặc đang bôi đen chữ. Bàn phím dùng nút.
 */
function LocationsDetail({ label, list }: { label: string; list: ReactNode }) {
  const t = useTranslations("mode1.crSteps");
  const [open, setOpen] = useState(false);
  const listId = useId();
  const collapseFromContent = (e: MouseEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("a, button, input, textarea, select, summary")) return;
    if (window.getSelection()?.toString()) return;
    setOpen(false);
  };
  return (
    <div className="flex flex-col gap-1 text-caption leading-[18px] text-on-surface-muted">
      <p>
        {label}
        {" · "}
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen((v) => !v)}
          className="cursor-pointer underline underline-offset-2 hover:text-on-surface rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {open ? t("hideDetails") : t("showDetails")}
        </button>
      </p>
      {open && (
        <div id={listId} onClick={collapseFromContent} className="cursor-pointer">
          {list}
        </div>
      )}
    </div>
  );
}

/**
 * FLF-519: thay dòng "AI đang làm" chung bằng danh sách bước của CR - bước xong có dấu tích, bước đang chạy có spinner +
 * đồng hồ, bước sau mờ. Bước suy từ việc đang chạy (không có tiến độ BE nên không có số "2/4"). Giảm chuyển động ⇒ không quay.
 */
export default function CrStepProgress({
  step,
  answered,
  locations,
  locationList,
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
          // FLF-546: danh sách vị trí nằm trong bước "Tìm vị trí" (thu gọn), không thành một khối dài phía trên các bước
          const withList = s === "impact" && detail && locationList;
          return (
            <ActivityRow
              key={s}
              status={status}
              details={detail && !withList ? [detail] : []}
              extra={withList ? <LocationsDetail label={detail} list={locationList} /> : undefined}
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
