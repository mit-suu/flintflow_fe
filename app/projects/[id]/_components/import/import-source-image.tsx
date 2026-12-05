"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import Modal from "@/components/ui/Modal";
import Skeleton from "@/components/ui/Skeleton";
import { ApiClientError } from "@/lib/api/client";
import { fetchImportImage, MEDIA_NOT_EMBEDDABLE } from "@/lib/api/document-images";

/** Dự án + lần import của khung tài liệu — để ô ảnh tải đúng ảnh mà không phải truyền qua từng mục. */
export const ImportImageContext = createContext<{ projectId: string; importId: string } | null>(null);

/** Kết quả AI đọc ảnh mà không phải là đã đọc được: không xem / không tải được ảnh gửi cho AI. */
const UNREADABLE = new Set(["unsupported", "unavailable", "failed"]);

type LoadState = { kind: "loading" } | { kind: "ready"; url: string } | { kind: "notEmbedded" } | { kind: "notFound" } | { kind: "failed" };

/** Tải ảnh của file import thành object URL; lỗi phân theo mã BE để câu báo nói đúng lý do. */
function useImportImage(part: string | undefined, attempt: number): LoadState | null {
  const ctx = useContext(ImportImageContext);
  const [state, setState] = useState<{ key: string; value: LoadState } | null>(null);
  const key = ctx && part ? `${ctx.importId}:${part}:${attempt}` : null;
  useEffect(() => {
    if (!ctx || !part || !key) return;
    let cancelled = false;
    let url: string | null = null;
    fetchImportImage(ctx.projectId, ctx.importId, part)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setState({ key, value: { kind: "ready", url } });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const status = err instanceof ApiClientError ? err.status : 0;
        const value: LoadState = status === 415 || (err instanceof ApiClientError && err.code === MEDIA_NOT_EMBEDDABLE) ? { kind: "notEmbedded" } : status === 404 ? { kind: "notFound" } : { kind: "failed" };
        setState({ key, value });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [ctx, part, key]);
  if (!key) return null;
  return state?.key === key ? state.value : { kind: "loading" };
}

interface SourceImageProps {
  /** Part ảnh trong file gốc; thiếu ⇒ không có ảnh để hiện (chỉ còn chỗ giữ + dòng AI đọc). */
  part?: string;
  /** Kết quả AI đọc ảnh (`extraction.sections[].images`); thiếu = chưa tới lượt. */
  readKind?: string;
  /** Mục đang được AI đọc ⇒ ảnh chưa có kết quả hiện "Đang đọc hình". */
  sectionReading: boolean;
}

/**
 * Ảnh trong khung tài liệu của màn đọc file: ảnh thật của file kèm dòng AI đã làm gì với ảnh. Không xem được thì nói rõ vì sao (định
 * dạng không xem trước được / không tìm thấy / lỗi tạm có Thử lại), và tách "không xem được" khỏi "AI không đọc được" - chỉ cái sau
 * làm nội dung trong hình không vào tài liệu.
 */
export default function SourceImage({ part, readKind, sectionReading }: SourceImageProps) {
  const t = useTranslations("workspace.import.progress.image");
  const tk = useTranslations("workspace.import.progress");
  const [attempt, setAttempt] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const load = useImportImage(part, attempt);

  const kindPath = `diagramKinds.${readKind}` as "diagramKinds.erd";
  const readLine = !readKind
    ? sectionReading
      ? { tone: "muted", text: t("reading") }
      : null
    : UNREADABLE.has(readKind)
      ? { tone: "warn", text: t("unreadable") }
      : readKind === "other"
        ? { tone: "muted", text: t("skipped") }
        : { tone: "muted", text: tk.has(kindPath) ? t("read", { kind: tk(kindPath) }) : t("readAny") };

  return (
    <figure className="flex flex-col gap-1.5">
      {load?.kind === "ready" ? (
        <>
          <button type="button" onClick={() => setZoomed(true)} aria-label={t("zoom")} className="w-fit max-w-full cursor-zoom-in rounded-inner focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            {/* eslint-disable-next-line @next/next/no-img-element -- blob URL của ảnh trong file, không qua next/image */}
            <img src={load.url} alt={t("alt")} className="block max-h-[420px] w-auto max-w-full rounded-inner bg-surface-container-low object-contain" />
          </button>
          <Modal open={zoomed} onClose={() => setZoomed(false)} title={t("alt")} size="full">
            {/* eslint-disable-next-line @next/next/no-img-element -- như trên */}
            <img src={load.url} alt={t("alt")} className="mx-auto block h-auto max-w-full" />
          </Modal>
        </>
      ) : load?.kind === "loading" ? (
        <Skeleton className="h-40 w-full max-w-md rounded-inner" />
      ) : (
        <div className="flex min-h-10 w-fit max-w-full flex-wrap items-center gap-x-3 gap-y-1 rounded-inner bg-surface-container px-3 py-2 text-caption text-on-surface-muted">
          <span className="inline-flex items-center gap-1.5">
            <Icon name="image" size={14} />
            {load?.kind === "notEmbedded" ? t("notEmbedded") : load?.kind === "notFound" ? t("notFound") : load?.kind === "failed" ? t("failed") : t("placeholder")}
          </span>
          {load?.kind === "failed" && (
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-inner">
              {t("retry")}
            </button>
          )}
        </div>
      )}
      {readLine && (
        <figcaption className={`flex items-start gap-1.5 text-caption ${readLine.tone === "warn" ? "rounded-inner bg-accent-gold-soft px-2.5 py-1.5 text-accent-gold-text" : "text-on-surface-muted"}`}>
          {readLine.tone === "warn" && <Icon name="warning" size={14} className="mt-0.5 shrink-0" />}
          {readLine.text}
        </figcaption>
      )}
    </figure>
  );
}
