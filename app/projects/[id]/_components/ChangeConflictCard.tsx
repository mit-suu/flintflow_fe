"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { diffTokens } from "@/lib/word-diff";
import type { ChangeConflict } from "../hooks/useChanges";
import { VersionHead } from "./version-badge";

interface ChangeConflictCardProps {
  conflict: ChangeConflict;
  /** Tên mục hiển thị (không mã nội bộ). */
  sectionName: (sectionId: string) => string;
  busy?: boolean;
  onRedraft: () => void;
  onDrop: () => void;
}

/**
 * P12 — BF §3.2 "Hai người sửa cùng lúc" cho sửa qua chat trước baseline (chốt câu 8): lúc bấm Áp dụng, người khác đã sửa
 * đúng chữ mà bản xem trước định đổi ⇒ không ghi; so sánh 3 cột (① lúc AI soạn · ② hiện tại (ai, lúc nào) · ③ đề xuất của
 * bạn) + **AI soạn lại trên nội dung hiện tại** / **Bỏ yêu cầu**. Cùng khung `ConflictCard` của CR; không có nút ghi đè.
 */
export default function ChangeConflictCard({ conflict, sectionName, busy = false, onRedraft, onDrop }: ChangeConflictCardProps) {
  const t = useTranslations("mode1.crThread.conflict");
  const locale = useLocale();
  const clock = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : null);

  return (
    <div className="flex flex-col gap-2" role="group" aria-label={t("aria", { title: conflict.items.map((c) => sectionName(c.section_id ?? "")).join(", ") })}>
      {conflict.items.map((c) => {
        const where = [c.section_id ? sectionName(c.section_id) : null, c.label || null].filter(Boolean).join(" - ");
        const when = clock(c.changed_at);
        const since = clock(c.proposed_at);
        // ① so với ② = người khác đã đổi gì; ① so với ③ = mình định đổi gì — tô màu như Track Changes
        const marked = (body: string, ins: string): ReactNode =>
          !body
            ? "-"
            : diffTokens(c.at_proposal, body).map((tk, i) => (
                <span key={i}>
                  {tk.kind === "same" ? (
                    tk.text
                  ) : tk.kind === "del" ? (
                    <del className="text-error">{tk.text}</del>
                  ) : (
                    <ins className={`no-underline rounded-inner px-0.5 ${ins}`}>{tk.text}</ins>
                  )}{" "}
                </span>
              ));
        const col = (n: 1 | 2 | 3, head: string, body: ReactNode, tone: string) => (
          <div className={`rounded-inner px-2 py-1.5 ${tone}`}>
            <p className="text-caption font-bold mb-0.5">
              <VersionHead n={n}>{head}</VersionHead>
            </p>
            <p className="whitespace-pre-wrap break-words">{body}</p>
          </div>
        );
        return (
          <article key={c.path} className="rounded-control bg-accent-gold-soft p-2.5 flex flex-col gap-2 text-body">
            <p className="font-bold text-accent-gold-text flex items-start gap-1.5">
              <Icon name="warning" size={16} className="mt-0.5" />
              <span>{when && since ? t("titleTimed", { title: where, who: c.changed_by, when, since }) : t("title", { title: where, who: c.changed_by })}</span>
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {col(1, since ? `${t("atProposal")} (${since})` : t("atProposal"), c.at_proposal || "-", "bg-surface-container-lowest")}
              {col(2, t("current", { who: when ? `${c.changed_by}, ${when}` : c.changed_by }), marked(c.current, "bg-info-border"), "bg-info-soft")}
              {col(3, t("yours"), marked(c.proposal, "bg-success-border"), "bg-success-soft")}
            </div>
          </article>
        );
      })}
      <p className="text-caption text-on-surface-muted">{t("legend")}</p>
      {conflict.instruction && <p className="text-caption text-on-surface-muted">{t("request", { request: conflict.instruction })}</p>}
      <div className="flex flex-wrap gap-1.5 justify-end">
        <button
          type="button"
          disabled={busy}
          onClick={onDrop}
          className="h-8 px-3 rounded-control text-body font-bold bg-surface-container text-on-surface hover:bg-surface-container-high disabled:opacity-60 cursor-pointer transition-colors"
        >
          {t("drop")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={onRedraft}
          className="h-8 px-3 rounded-control text-body font-bold bg-primary text-on-primary hover:bg-primary-hover disabled:opacity-60 cursor-pointer transition-colors"
        >
          {t("redraft")}
        </button>
      </div>
    </div>
  );
}
