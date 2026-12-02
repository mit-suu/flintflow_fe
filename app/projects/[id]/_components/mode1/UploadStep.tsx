"use client";

import { useRef, useState, type DragEvent } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { Button } from "@/components/ui";
import GoogleDrivePickButton from "@/components/integrations/GoogleDrivePickButton";
import { GOOGLE_DOC_MIME, type PickedGoogleFile } from "@/lib/google-picker";

/** Giới hạn contract #2 (40 MB, §4.16) — BE vẫn là nơi quyết định (nhận file theo magic bytes, không theo đuôi). */
export const MAX_IMPORT_MB = 40;
export const MAX_IMPORT_BYTES = MAX_IMPORT_MB * 1024 * 1024;

/** Làm tròn lên một chữ số: file vừa quá giới hạn hiện 40.1 MB, không hiện "40 MB lớn hơn 40 MB". */
const toMb = (bytes: number) => Math.ceil((bytes / (1024 * 1024)) * 10) / 10;

interface UploadStepProps {
  onUpload: (file: File) => void;
  busy?: boolean;
  /** Tiêu đề khác cho re-upload. */
  title?: string;
  hint?: string;
  /**
   * Cho chọn Google Doc / .docx trên Google Drive (contract #46) — chỉ truyền ở lần import đầu, không ở tải lại. Bỏ trống ⇒
   * không có nút Google Drive.
   */
  onGoogleImport?: (file: PickedGoogleFile) => void;
}

/** 1.1 Upload .docx (UC-20): kéo thả hoặc chọn file; tuỳ chọn chọn từ Google Drive. */
export default function UploadStep({
  onUpload,
  busy = false,
  title: titleProp,
  hint: hintProp,
  onGoogleImport,
}: UploadStepProps) {
  const t = useTranslations("mode1.uploadStep");
  const title = titleProp ?? t("title");
  const hint = hintProp ?? t("hint", { max: MAX_IMPORT_MB });
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [picked, setPicked] = useState<PickedGoogleFile | null>(null);

  const pick = (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      setLocalError(
        t("tooLarge", { name: file.name, size: toMb(file.size), max: MAX_IMPORT_MB })
      );
      return;
    }
    setLocalError(null);
    onUpload(file);
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (!busy) pick(e.dataTransfer.files[0]);
  };

  return (
    <div className="flex flex-col gap-3">
      <div
        role="button"
        tabIndex={0}
        aria-label={title}
        aria-disabled={busy || undefined}
        onClick={() => !busy && inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && !busy && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={`rounded-dialog border-2 border-dashed px-6 py-10 flex flex-col items-center gap-2 text-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 ${
          dragging ? "border-primary bg-primary-soft" : "border-outline bg-surface-container-lowest hover:border-primary"
        } ${busy ? "opacity-60 cursor-wait" : ""}`}
      >
        <Icon name="upload" size={34} className="text-primary" />
        <p className="font-extrabold text-on-surface text-heading">{busy ? t("uploading") : title}</p>
        <p className="text-body text-on-surface-muted max-w-[420px] leading-relaxed">{hint}</p>
        <input
          ref={inputRef}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          className="hidden"
          data-testid="docx-input"
          onChange={(e) => {
            pick(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {localError && (
        <p role="alert" className="text-body text-error">
          {localError}
        </p>
      )}
      {onGoogleImport &&
        (picked ? (
          <div className="flex flex-wrap items-center gap-3 rounded-control bg-surface-container-low px-3.5 py-3 text-body text-on-surface-medium">
            <span className="min-w-0 flex-1 truncate">
              {t("picked")}{" "}
              <span className="font-bold text-on-surface">{picked.name}</span>{" "}
              <span className="text-on-surface-muted">({picked.mimeType === GOOGLE_DOC_MIME ? t("pickedGoogleDoc") : t("pickedWord")})</span>
            </span>
            <button
              type="button"
              aria-label={t("removePicked")}
              disabled={busy}
              onClick={() => setPicked(null)}
              className="p-1 rounded-full text-on-surface-muted hover:bg-surface-container-high cursor-pointer disabled:cursor-not-allowed"
            >
              <Icon name="close" size={14} />
            </button>
            <Button loading={busy} disabled={busy} onClick={() => onGoogleImport(picked)}>
              {t("continue")}
            </Button>
          </div>
        ) : (
          <GoogleDrivePickButton onPicked={setPicked} disabled={busy} />
        ))}
    </div>
  );
}
