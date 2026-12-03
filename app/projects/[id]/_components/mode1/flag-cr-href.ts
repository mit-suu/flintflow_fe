"use client";

import { useTranslations } from "next-intl";
import type { Flag } from "@/types/spine";
import { useMode1Labels } from "./i18n";
import { crPrefillHref } from "./prefill";

const shortText = (s: string, max = 70) => (s.length > max ? `${s.slice(0, max - 1)}…` : s);

/**
 * Link "Tạo CR" của một cờ (FLF-375: CR chỉ tạo bằng chat ⇒ mở khung chat với câu yêu cầu + nguồn gap report điền sẵn).
 * Dùng chung cho danh sách cờ (`Mode1FlagsPanel`) và thẻ "chưa phát hành được" của gói thay đổi (FLF-507) để hai lối vào
 * tạo cùng một CR.
 */
export function useFlagCrHref(projectId: string): (flag: Flag) => string {
  const t = useTranslations("mode1.flagsPanel");
  const L = useMode1Labels();
  return (f) =>
    crPrefillHref(projectId, {
      title: t("prefillTitle", { message: shortText(L.humanizeText(f.message)) }),
      description: [
        L.humanizeText(f.message),
        [L.ruleLabel(f.rule_id), f.section_id && t("prefillSection", { section: L.sectionName(f.section_id) })].filter(Boolean).join(", "),
      ]
        .filter(Boolean)
        .join("\n"),
      source: "gap_report",
      flag_ids: [f.id],
      ref: f.section_id ? L.sectionName(f.section_id) : undefined,
    });
}
