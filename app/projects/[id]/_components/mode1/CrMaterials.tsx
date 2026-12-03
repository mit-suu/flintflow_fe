"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { CR_MATERIAL_ACCEPT, type CrMaterialKind } from "@/types/change-request";

/** Một tài liệu bổ sung để hiện — tài liệu trên máy chủ (`CrMaterial`) hoặc tài liệu đang chờ gửi trong form 3.1. */
export interface MaterialItem {
  key: string;
  name: string;
  kind: CrMaterialKind;
  /** Chữ đã tách (máy chủ) / chữ đã dán; file chưa gửi ⇒ không có. */
  text?: string;
  truncated?: boolean;
  /** 0 = đính kèm lúc tạo, n = khi trả lời vòng n. Không có ⇒ chưa gửi. */
  round?: number;
}

const PREVIEW_CHARS = 180;

/** Danh sách tài liệu bổ sung (phase 7): tên, loại, lúc đính kèm, đoạn đầu nội dung; xoá được khi còn sửa được. */
export function MaterialList({ items, onRemove, busy = false }: { items: MaterialItem[]; onRemove?: (key: string) => void; busy?: boolean }) {
  const t = useTranslations("mode1.crMaterials");
  if (items.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1.5" aria-label={t("listAria")}>
      {items.map((m) => (
        <li key={m.key} className="bg-surface-container-low rounded-control px-3 py-2 text-body flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <span className="px-1.5 py-0.5 rounded-full bg-primary-soft text-primary-hover text-caption font-bold">{t(`kind.${m.kind}`)}</span>
            <span className="flex-1 font-semibold text-on-surface truncate" title={m.name}>
              {m.name}
            </span>
            {m.round !== undefined && <span className="text-caption text-on-surface-muted">{m.round === 0 ? t("roundCreate") : t("roundAnswer", { round: m.round })}</span>}
            {onRemove && (
              <button type="button" disabled={busy} onClick={() => onRemove(m.key)} className="text-error font-bold hover:opacity-75 disabled:opacity-50" aria-label={t("removeAria", { name: m.name })}>
                <Icon name="close" size={14} />
              </button>
            )}
          </div>
          {m.text && (
            <p className="text-on-surface-variant whitespace-pre-wrap break-words">
              {m.text.length > PREVIEW_CHARS ? `${m.text.slice(0, PREVIEW_CHARS)}…` : m.text}
            </p>
          )}
          {m.truncated && <p className="text-caption text-accent-gold-text">{t("truncated")}</p>}
        </li>
      ))}
    </ul>
  );
}

interface MaterialAdderProps {
  /** Trả `false` (hoặc Promise `false`) khi không thêm được ⇒ giữ nội dung đang dán. */
  onAddText: (name: string, text: string) => unknown;
  onAddFile: (file: File) => unknown;
  busy?: boolean;
  /** Đã đủ số tài liệu tối đa. */
  full?: boolean;
  /**
   * FLF-519: `links` = hai link nhỏ "Dán văn bản · Đính kèm file" kèm chú thích "làm căn cứ, vẫn cần chọn đáp án" (dưới
   * đáp án của khung làm rõ); mặc định là hai nút như form tạo CR.
   */
  variant?: "buttons" | "links";
}

/**
 * Thêm tài liệu bổ sung (phase 7): dán văn bản nguồn (email, biên bản…) hoặc chọn file .docx/.pdf/.txt/.md/ảnh.
 * AI đọc tài liệu này để lấy dữ kiện khi làm rõ và khi viết nội dung.
 */
export function MaterialAdder({ onAddText, onAddFile, busy = false, full = false, variant = "buttons" }: MaterialAdderProps) {
  const t = useTranslations("mode1.crMaterials");
  const [pasting, setPasting] = useState(false);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  if (full) return <p className="text-body text-on-surface-muted">{t("full")}</p>;

  return (
    <div className="flex flex-col gap-2">
      {pasting && (
        // Dạng link nằm trong khung làm rõ đã có nền ⇒ form dán không thêm một lớp nền nữa
        <div className={`flex flex-col gap-1.5 ${variant === "links" ? "" : "bg-surface-container-low rounded-control p-2.5"}`}>
          <input
            aria-label={t("nameAria")}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("namePlaceholder")}
            className="w-full px-2.5 py-1.5 rounded-control bg-surface-container-high text-body"
          />
          <textarea
            aria-label={t("textAria")}
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            placeholder={t("textPlaceholder")}
            className="w-full px-2.5 py-1.5 rounded-control bg-surface-container-high text-body"
          />
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setPasting(false)} className="px-3 py-1 rounded-control bg-surface-container-high text-body font-semibold">
              {t("cancel")}
            </button>
            <button
              type="button"
              disabled={busy || !name.trim() || !text.trim()}
              onClick={async () => {
                // Gửi lỗi (hook trả `false`) ⇒ giữ nội dung để người dùng sửa / thử lại
                if ((await onAddText(name.trim(), text.trim())) === false) return;
                setName("");
                setText("");
                setPasting(false);
              }}
              className="px-3 py-1 rounded-control bg-on-surface text-on-primary text-body font-bold disabled:opacity-50"
            >
              {t("addText")}
            </button>
          </div>
        </div>
      )}
      <input
        ref={fileInput}
        type="file"
        accept={CR_MATERIAL_ACCEPT}
        aria-label={t("fileAria")}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void onAddFile(file);
        }}
      />
      {variant === "links" ? (
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-caption text-on-surface-muted">
          {!pasting && (
            <>
              <button type="button" disabled={busy} onClick={() => setPasting(true)} className="font-semibold text-primary-hover hover:underline disabled:opacity-50 cursor-pointer">
                {t("pasteLink")}
              </button>
              <span aria-hidden>·</span>
            </>
          )}
          <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className="font-semibold text-primary-hover hover:underline disabled:opacity-50 cursor-pointer">
            {busy ? t("reading") : t("attachLink")}
          </button>
          <span>{t("asEvidence")}</span>
        </p>
      ) : (
      <div className="flex flex-wrap gap-2">
        {!pasting && (
          <button type="button" disabled={busy} onClick={() => setPasting(true)} className="px-3 py-1 rounded-control bg-primary-soft text-body font-bold text-primary-hover disabled:opacity-50">
            {t("paste")}
          </button>
        )}
        <button type="button" disabled={busy} onClick={() => fileInput.current?.click()} className="px-3 py-1 rounded-control bg-primary-soft text-body font-bold text-primary-hover disabled:opacity-50">
          {busy ? t("reading") : t("attach")}
        </button>
        <span className="self-center text-caption text-on-surface-muted">{t("accept")}</span>
      </div>
      )}
    </div>
  );
}

/** Giả định AI đã tự đặt khi viết đề xuất (phase 7) — người duyệt cần xác nhận với người yêu cầu. */
export function AssumptionsNote({ assumptions }: { assumptions: string[] | undefined }) {
  const t = useTranslations("mode1.crMaterials");
  if (!assumptions?.length) return null;
  return (
    <div className="text-body text-accent-gold-text" aria-label={t("assumptionsAria")}>
      <p className="font-bold">{t("assumptionsTitle")}</p>
      <ul className="list-disc pl-5">
        {assumptions.map((a, i) => (
          <li key={i}>{a}</li>
        ))}
      </ul>
    </div>
  );
}
