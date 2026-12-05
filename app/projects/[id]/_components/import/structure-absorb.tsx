"use client";

import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { SECTION_BINS } from "@/lib/section-bins";

/** Số khối mờ trên trang khi chưa có mục. */
const LOADING_BLOCKS = 12;

/**
 * Cùng bố cục màn đọc khung trong lúc file còn đang tải / BE đang đọc khung: trang giấy chưa có mục (khối mờ + đường quét chạy
 * lặp), các ô chờ ở 0. Có kết quả thì cây `DocTreePanel` thay vào và cắt mục ngay — không qua màn chờ khác.
 */
export function StructureAbsorbLoading() {
  const t = useTranslations("workspace.import.absorb");
  const reduceMotion = useReducedMotion();
  const bins = SECTION_BINS.filter((b) => b.key !== "verbatim");
  return (
    <div role="status" aria-label={t("reading")} className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6">
      <section className="flex flex-col gap-2 min-w-0 lg:h-0 lg:min-h-full">
        <div className="flex items-center min-h-6">
          <h3 className="text-body font-bold text-on-surface-medium">{t("documentLabel")}</h3>
        </div>
        <div className="flex-1 min-h-0 flex flex-col">
          <div className="relative flex-1 min-h-0 rounded-card bg-surface-container-lowest shadow-[0_1px_2px_rgba(30,25,60,0.06),0_10px_30px_-14px_rgba(30,25,60,0.22)] overflow-hidden">
            <ol aria-hidden className="flex flex-col px-6 sm:px-8 py-6 gap-1 animate-pulse">
              {Array.from({ length: LOADING_BLOCKS }, (_, i) => {
                const [a, b] = linesOf(`loading-${i}`);
                return (
                  <li key={i} className="flex items-start gap-2.5 px-3 py-2.5">
                    <span className="w-3.5 h-3.5 mt-[3px] shrink-0 flex items-center justify-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-on-surface/15" />
                    </span>
                    <span className="flex-1 flex flex-col gap-1.5">
                      <span className="h-3 mt-1 rounded-full bg-on-surface/[0.12]" style={{ width: `${30 + (a % 25)}%` }} />
                      <span className="h-1.5 rounded-full bg-on-surface/[0.07]" style={{ width: `${a}%` }} />
                      <span className="h-1.5 rounded-full bg-on-surface/[0.07]" style={{ width: `${b}%` }} />
                    </span>
                  </li>
                );
              })}
            </ol>
            {!reduceMotion && (
              <motion.div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 top-0"
                initial={{ y: 0 }}
                animate={{ y: ["0%", "100%"] }}
                style={{ height: "100%" }}
                transition={{ duration: 1.8, ease: "easeInOut", repeat: Infinity, repeatType: "reverse" }}
              >
                <div className="absolute inset-x-0 -top-10 h-10 bg-gradient-to-b from-transparent to-primary/10" />
                <div className="absolute inset-x-0 top-0 h-[2px] bg-primary/70" />
                <span className="absolute left-2 -top-[5px] w-3 h-3 rounded-full bg-primary" />
              </motion.div>
            )}
          </div>
        </div>
      </section>
      <section className="flex flex-col gap-2 min-w-0">
        <div className="flex items-center min-h-6">
          <h3 className="text-body font-bold text-on-surface-medium">{t("storeLabel")}</h3>
        </div>
        <ul aria-hidden className="flex flex-col gap-0.5 rounded-card bg-surface-container p-1.5">
          {bins.map((b) => (
            <li key={b.key} className="min-h-[52px] flex items-center gap-3 rounded-control px-2.5 py-2">
              <span className="w-8 h-8 shrink-0 rounded-inner flex items-center justify-center bg-primary-soft text-primary/60">
                <Icon name={b.icon} size={16} />
              </span>
              <span className="flex-1 min-w-0 flex flex-col">
                <span className="text-body font-semibold text-on-surface truncate">{t(`bins.${b.key}`)}</span>
                <span className="text-caption text-on-surface-muted">{t("readingBin")}</span>
              </span>
              <span className="shrink-0 w-12 flex flex-col items-end gap-1">
                <span className="tabular-nums text-heading font-bold leading-none text-on-surface-muted">0</span>
                <span className="h-1 w-full rounded-full bg-surface-container-highest/70" />
              </span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/** Độ dài các dòng chữ giả của một khối chờ - cố định theo khoá để vẽ lại không nhảy. */
const linesOf = (id: string): number[] => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return [92 - (h % 14), 58 + ((h >> 4) % 30)];
};
