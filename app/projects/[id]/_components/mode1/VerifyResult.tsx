"use client";

import { useTranslations } from "next-intl";
import { MAX_REDO_PER_LOCATION, type CrLocation } from "@/types/change-request";
import { useMode1Labels } from "./i18n";

/**
 * Kết quả kiểm một vị trí (C-5, UC-82): code (old text, bất biến Spine, cờ đỏ mới) ⇒ đỏ = trượt; AI soát nhất
 * quán ⇒ chỉ vàng, không chặn. Kèm số lần AI đã làm lại (≤ 2).
 */
export default function VerifyResult({ location }: { location: CrLocation }) {
  const t = useTranslations("mode1.verifyResult");
  const { humanizeText, ruleLabel } = useMode1Labels();
  const v = location.verify;
  if (!v) return null;
  return (
    <div className="flex flex-col gap-1 text-body" aria-label={t("aria", { id: location.location_id })}>
      <div className="flex items-center gap-2">
        <span className={`px-2 py-0.5 rounded-full font-bold text-caption ${v.code_ok ? "bg-success-soft text-success" : "bg-error-container text-error"}`}>
          {v.code_ok ? t("ok") : t("fail")}
        </span>
        {location.redo_count > 0 && (
          <span className="text-caption text-on-surface-muted">{t("redo", { count: location.redo_count, max: MAX_REDO_PER_LOCATION })}</span>
        )}
      </div>
      {/* FLF-375 (U6): không in thông báo luật nội bộ (op_not_allowed, "add/remove"…) — chỉ nói bằng lời */}
      {v.violations.length > 0 && (
        <p className="text-error">{v.violations.some((x) => x.rule === "value_changed") ? t("changedElsewhere") : t("notFixedYet")}</p>
      )}
      {v.ai_flags.map((x, i) => (
        <p key={`a${i}`} className="text-accent-gold-text">
          ● <span title={x.rule}>{humanizeText(x.message)}</span>
          {ruleLabel(x.rule) && <span className="text-caption opacity-70"> ({ruleLabel(x.rule)})</span>}
        </p>
      ))}
    </div>
  );
}
