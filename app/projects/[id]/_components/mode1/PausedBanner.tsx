"use client";

import Link from "next/link";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { reportCreditBlockOnce } from "@/lib/credit-block";
import type { Paused } from "@/types/import";
import { useMode1Labels } from "./i18n";
import Icon from "@/components/ui/Icon";

interface PausedBannerProps {
  paused: Paused;
  /** "Tiếp tục" gọi `…/resume` (import hoặc CR). */
  onResume: () => void;
  busy?: boolean;
  /** Chỉ Lead nạp ví; `false` ⇒ bỏ link nạp, nhắc nhờ Lead. Mặc định `true`. */
  canTopUp?: boolean;
  /** Việc đang dừng, vd "Trích field" / "Đề xuất sửa". */
  what: string;
  /**
   * Câu thay cho "AI lỗi, đã thử lại 2 lần" khi việc dừng không phải do AI (`resume_later` của job nền bị lỗi / gián đoạn,
   * vd tạo bản gốc 0.1). Không áp cho hết credit.
   */
  interrupted?: string;
}

/**
 * Flow 4/5 (UC-61, UC-75): bước AI dừng vì hết credit hoặc lỗi AI sau 2 lần thử. Credit đã giữ được hoàn;
 * phần đã xong không chạy lại. Dùng chung cho import (I-4) và change request (C-2/C-4/C-5).
 */
export default function PausedBanner({ paused, onResume, busy = false, canTopUp = true, what, interrupted }: PausedBannerProps) {
  const t = useTranslations("mode1.paused");
  const tc = useTranslations("app.common");
  const L = useMode1Labels();
  const credits = paused.reason === "credits";
  const custom = !credits && interrupted;
  // Hết credit ⇒ hộp hết credit bật một lần cho mỗi lần dừng (theo `at`), phần đã xong giữ nên là Chạy tiếp
  useEffect(() => {
    if (credits) reportCreditBlockOnce(`paused:${what}:${paused.at}`, { cost: null, available: null, resumable: true });
  }, [credits, paused.at, what]);
  return (
    <div
      role="alert"
      className={`flex flex-wrap items-center gap-3 rounded-card px-4 py-3 text-body ${
        credits ? "bg-accent-gold-soft text-accent-gold-text" : "bg-error-container text-on-error-container"
      }`}
    >
      <Icon name={credits ? "savings" : "cloud-off"} size={18} />
      <div className="flex-1 min-w-[220px]">
        <p className="font-bold">
          {t("title", { what, reason: credits ? "credits" : custom ? "interrupted" : "ai" })}
        </p>
        <p className="opacity-90">
          {credits
            ? t("creditsBody")
            : custom || t("aiBody")}{" "}
          <span className="opacity-70">({L.formatDateTime(paused.at)})</span>
        </p>
      </div>
      {credits && !canTopUp && <p className="font-bold">{tc("askLeadTopUp")}</p>}
      {credits && canTopUp && (
        <Link href="/home/billing" className="px-3 py-1.5 rounded-inner underline font-bold hover:opacity-80">
          {t("topUp")}
        </Link>
      )}
      <button
        type="button"
        onClick={onResume}
        disabled={busy}
        className="px-3 py-1.5 rounded-inner btn-gradient-primary text-white font-bold disabled:opacity-50 cursor-pointer"
      >
        {busy ? t("running") : t("resume")}
      </button>
    </div>
  );
}
