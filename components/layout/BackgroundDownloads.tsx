"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { userErrorMessage } from "@/lib/api/error-messages";
import { useLeaveGuard } from "@/lib/hooks/use-leave-guard";
import {
  dismissDownload,
  getDownloads,
  getServerDownloads,
  retryDownload,
  saveAgain,
  subscribeDownloads,
  type DownloadJob,
} from "@/lib/background-downloads";

/** Thẻ "Đã hoàn tất" tự ẩn sau chừng này (đóng tay được bất cứ lúc nào). */
const DONE_HIDE_MS = 12_000;

function DownloadRow({ job }: { job: DownloadJob }) {
  const t = useTranslations("downloads");

  // Xong ⇒ tự ẩn sau một lúc, như thẻ tải của Canva; đang rê chuột / đang focus trong dòng thì giữ lại (đếm lại khi rời)
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (job.status !== "done" || held) return;
    const timer = window.setTimeout(() => dismissDownload(job.id), DONE_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [job.status, job.id, held]);

  const link = "font-bold text-primary hover:underline cursor-pointer";
  return (
    <li
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setHeld(false);
      }}
      className="flex items-start gap-3 py-2.5 first:pt-0 last:pb-0"
    >
      <Icon
        name={job.status === "error" ? "warning" : job.status === "done" ? "check" : "file"}
        size={18}
        className={`mt-0.5 shrink-0 ${job.status === "error" ? "text-error" : job.status === "done" ? "text-success" : "text-primary"}`}
      />
      <div className="min-w-0 flex-1 flex flex-col gap-1">
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 truncate text-body font-bold text-on-surface" title={job.name}>
            {job.name}
          </span>
          {job.status === "done" && <span className="ml-auto shrink-0 text-caption text-success">{t("done")}</span>}
        </div>
        {job.status === "running" && (
          <>
            <span className="text-caption text-on-surface-muted">{t("preparing")}</span>
            <div role="progressbar" aria-label={t("preparing")} className="h-1 w-full overflow-hidden rounded-full bg-surface-container-high">
              <div className="ff-indeterminate h-full w-2/5 rounded-full bg-primary" />
            </div>
          </>
        )}
        {job.status === "done" && (
          <span className="text-caption text-on-surface-muted">
            {t("notStarted")}{" "}
            <button type="button" onClick={() => saveAgain(job.id)} className={link}>
              {t("clickHere")}
            </button>
          </span>
        )}
        {job.status === "error" && (
          // Câu lỗi + thao tác cùng một vùng báo: trình đọc màn hình đọc lỗi, nút nằm ngay trong đó
          <div role="alert" className="flex flex-col gap-1">
            <span className="text-caption text-error">
              {job.described?.message ?? userErrorMessage(job.error, t("failed"))}
            </span>
            <span className="flex flex-wrap gap-3 text-caption">
              {job.described?.action ? (
                <button
                  type="button"
                  onClick={() => {
                    job.described?.action?.run();
                    dismissDownload(job.id);
                  }}
                  className={link}
                >
                  {job.described.action.label}
                </button>
              ) : (
                <button type="button" onClick={() => retryDownload(job.id)} className={link}>
                  {t("retry")}
                </button>
              )}
            </span>
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={() => dismissDownload(job.id)}
        aria-label={t("close")}
        title={t("close")}
        className="shrink-0 p-1 rounded-control text-on-surface-muted hover:bg-surface-container-high cursor-pointer"
      >
        <Icon name="close" size={14} />
      </button>
    </li>
  );
}

/**
 * Thẻ tải ngầm ở góc dưới phải (kiểu Canva): mỗi file một dòng - đang tạo (thanh chạy), đã hoàn tất (kèm "bấm vào đây" giao lại
 * file), lỗi (Thử lại / thao tác nơi gọi đưa). Gắn ở layout gốc; còn file đang tạo thì tải lại trang sẽ được hỏi trước.
 */
export default function BackgroundDownloads() {
  const t = useTranslations("downloads");
  const jobs = useSyncExternalStore(subscribeDownloads, getDownloads, getServerDownloads);
  useLeaveGuard(jobs.some((j) => j.status === "running"));
  if (jobs.length === 0) return null;
  return (
    <section
      aria-label={t("aria")}
      aria-live="polite"
      className="fixed bottom-4 right-4 z-[60] w-[360px] max-w-[calc(100vw-2rem)] rounded-card bg-surface-container-lowest px-4 py-3 shadow-lg"
    >
      <ul className="flex flex-col divide-y-[0.5px] divide-outline">
        {jobs.map((job) => (
          <DownloadRow key={job.id} job={job} />
        ))}
      </ul>
    </section>
  );
}
