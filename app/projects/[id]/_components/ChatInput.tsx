"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import ChatToolbarTip, { CHIP_ICON_ONLY_CLASS, CHIP_LABEL_CLASS } from "./ChatToolbarTip";

/** ~6 dòng chữ 13px — cao hơn nữa thì ô nhập chiếm mất khung chat, nên cuộn trong ô. */
const MAX_INPUT_HEIGHT = 132;

interface ChatInputProps {
  inputMessage: string;
  setInputMessage: (msg: string) => void;
  /** Nhận đúng chữ đang gõ — state của trang có thể trễ vài trăm ms so với ô nhập. */
  onSendMessage: (text: string) => void;
  sending: boolean;
  pendingAttachments: File[];
  onSelectAttachment: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemoveAttachment: (fileName: string) => void;
  placeholder?: string;
  /** Có thẻ câu hỏi ngay trên ⇒ thu ô nhập về một hàng (đính kèm · ô gõ · gửi). */
  compact?: boolean;
  /** Có ⇒ hiện chip "Sửa tài liệu": bật lên thì nội dung gửi đi là lệnh sửa tài liệu, không phải tin chat. */
  onToggleEditMode?: () => void;
  editMode?: boolean;
  /** Lý do khoá chip (vd. step đang chạy) — có ⇒ chip mờ, hover ra lý do. */
  editDisabledReason?: string | null;
  /**
   * Có ⇒ hiện chip "Hỏi kiến thức BA": bật lên thì câu gửi đi là câu hỏi tri thức, trả lời có trích
   * dẫn nguồn. Loại trừ với chip "Sửa tài liệu" — hai chế độ đi hai đường gửi khác nhau.
   */
  onToggleKnowledgeMode?: () => void;
  knowledgeMode?: boolean;
  /** Máy chủ tắt Knowledge RAG (409 KNOWLEDGE_DISABLED) ⇒ không hiện chip nữa. */
  knowledgeHidden?: boolean;
  /** Nút thêm ở thanh công cụ ô nhập (vd. menu cách AI làm việc) — ẩn khi ô nhập thu gọn. */
  toolbarExtra?: ReactNode;
  /** Có ⇒ khi `sending`, nút gửi thành nút dừng và phím Esc dừng lượt AI đang chạy (như Esc của Claude Code). */
  onStop?: () => void;
  /** FLF-519: chip đính kèm (cờ, "Đang trả lời") nằm TRONG khung ô nhập, trên dòng gõ. */
  attachments?: ReactNode;
  /** FLF-519: có chip cờ ⇒ ô gõ trống vẫn gửi được. */
  allowEmptySend?: boolean;
}

export default function ChatInput({
  inputMessage,
  setInputMessage,
  onSendMessage,
  sending,
  pendingAttachments,
  onSelectAttachment,
  onRemoveAttachment,
  placeholder,
  compact = false,
  onToggleEditMode,
  editMode = false,
  editDisabledReason = null,
  onToggleKnowledgeMode,
  knowledgeMode = false,
  knowledgeHidden = false,
  toolbarExtra,
  onStop,
  attachments,
  allowEmptySend = false,
}: ChatInputProps) {
  const t = useTranslations("workspace.chatInput");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Chữ đang gõ nằm ở state riêng của ô nhập: báo thẳng lên trang mỗi phím thì cả workspace vẽ lại (~30–80ms/phím),
  // giữ phím (lặp ~30 lần/giây) là phím dồn hàng và ô nhập như bị chặn. Trang chỉ nhận bản đã dừng gõ ~150ms.
  const [draft, setDraft] = useState(inputMessage);
  const [lastReported, setLastReported] = useState(inputMessage);
  const [seenProp, setSeenProp] = useState(inputMessage);
  // Trang tự đổi ô nhập (xoá sau khi gửi, điền sẵn lệnh sửa) ⇒ ô nhập theo. Giá trị do chính ô nhập báo lên thì bỏ qua.
  if (inputMessage !== seenProp) {
    setSeenProp(inputMessage);
    if (inputMessage !== lastReported) {
      setDraft(inputMessage);
      setLastReported(inputMessage);
    }
  }
  // Rời ô nhập (vd. bấm "Gửi" trên thẻ hỏi) ⇒ báo ngay, không chờ 150ms — nơi khác đọc chữ này phải thấy đủ.
  const flush = () => {
    if (draft === inputMessage) return;
    setLastReported(draft);
    setInputMessage(draft);
  };
  useEffect(() => {
    if (draft === inputMessage) return;
    const timer = setTimeout(() => {
      setLastReported(draft);
      setInputMessage(draft);
    }, 150);
    return () => clearTimeout(timer);
  }, [draft, inputMessage, setInputMessage]);

  const hasContent = Boolean(draft.trim()) || pendingAttachments.length > 0 || allowEmptySend;
  const send = () => {
    if (!hasContent || sending) return;
    onSendMessage(draft);
    setDraft("");
  };

  // Ô nhập tự cao theo nội dung, tối đa ~6 dòng rồi mới cuộn. Trước đây `rows` cố định: ở dạng gọn chỉ 1 dòng,
  // gõ tới cuối dòng thì chữ xuống dòng 2 bị giấu — trông như không gõ được nữa.
  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, MAX_INPUT_HEIGHT)}px`;
    el.style.overflowY = el.scrollHeight > MAX_INPUT_HEIGHT ? "auto" : "hidden";
  }, [draft, compact]);
  const stoppable = sending && Boolean(onStop);
  // Ô gõ bị khoá khi AI đang làm nên không nhận phím — nghe Esc ở cả cửa sổ, chỉ trong lúc dừng được.
  // Esc đã có chỗ khác xử lý (đóng hộp thoại…) thì nhường.
  useEffect(() => {
    if (!stoppable || !onStop) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onStop();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [stoppable, onStop]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div className="px-4 pb-4 pt-2">
      {/* Pending Attachments List */}
      {pendingAttachments.length > 0 && (
        <div className="mb-2.5 flex flex-wrap gap-2">
          {pendingAttachments.map((file) => (
            <div
              key={file.name}
              className="flex items-center gap-1.5 pl-2.5 pr-1.5 h-7 bg-primary-soft rounded-inner text-body font-semibold text-primary-hover"
            >
              <Icon name="file" size={14} />
              <span className="truncate max-w-[150px]">{file.name}</span>
              <button
                type="button"
                onClick={() => onRemoveAttachment(file.name)}
                className="w-5 h-5 grid place-items-center rounded-full hover:bg-error-container hover:text-error cursor-pointer transition-colors"
                aria-label={t("removeFileNamed", { name: file.name })}
                title={t("removeFile")}
              >
                <Icon name="close" size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Input box */}
      <div className={`rounded-card ${compact ? "px-2 py-1.5 flex items-end gap-1.5" : "p-3 flex flex-col gap-2.5"} bg-surface-container-lowest shadow-[0_1px_2px_rgba(25,24,23,0.04),0_8px_24px_rgba(25,24,23,0.05)] ring-primary/30 focus-within:ring-2 transition-shadow${compact && attachments ? " flex-wrap" : ""}`}>
        {attachments && <div className={compact ? "order-0 basis-full" : ""}>{attachments}</div>}
        <textarea
          ref={textareaRef}
          id="flintflow-chat-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={flush}
          onKeyDown={handleKeyDown}
          placeholder={placeholder ?? t("placeholder")}
          rows={compact ? 1 : 2}
          disabled={sending}
          className={`${compact ? "order-2 flex-1 min-w-0 py-1" : "w-full"} resize-none outline-none text-body text-on-surface placeholder:text-on-surface-subtle bg-transparent leading-relaxed [scrollbar-width:none] [&::-webkit-scrollbar]:hidden`}
        />

        {/* compact: bỏ khung thanh công cụ, nút đính kèm sang trái ô gõ, nút gửi sang phải */}
        <div className={compact ? "contents" : "@container flex items-center justify-between gap-2 pt-1"}>
          <div className={`flex items-center gap-1.5 min-w-0 ${compact ? "order-1" : ""}`}>
            {!compact && toolbarExtra}
            {onToggleEditMode && !compact && (
              <ChatToolbarTip
                label={t("editMode")}
                hint={editDisabledReason && !editMode ? editDisabledReason : editMode ? t("editOff") : t("editHint")}
              >
                {(describedBy) => (
                  <button
                    type="button"
                    onClick={onToggleEditMode}
                    disabled={Boolean(editDisabledReason) && !editMode}
                    aria-pressed={editMode}
                    aria-label={t("editMode")}
                    aria-describedby={describedBy}
                    // Thanh công cụ hẹp ⇒ nút rút về ô vuông chỉ còn icon, nhường chỗ cho nút gửi ở lề phải.
                    // Khoá ⇒ bỏ sự kiện chuột để khung bọc nhận hover và hiện lý do khoá.
                    className={`h-8 pl-2 pr-2.5 shrink-0 ${CHIP_ICON_ONLY_CLASS} rounded-control flex items-center gap-1.5 whitespace-nowrap text-body font-bold transition-colors cursor-pointer disabled:opacity-45 disabled:pointer-events-none ${
                      editMode ? "bg-primary-soft text-primary-hover" : "text-on-surface-muted hover:bg-surface-container-high hover:text-on-surface"
                    }`}
                  >
                    <Icon name="pencil" size={15} weight={editMode ? "bold" : "regular"} />
                    <span data-chip-label className={CHIP_LABEL_CLASS}>{t("editMode")}</span>
                  </button>
                )}
              </ChatToolbarTip>
            )}
            {/* Hiện CẢ khi thu gọn, chỉ bỏ nhãn: thu gọn nghĩa là đang có thẻ hỏi của bước, mà "không
                biết trả lời nên hỏi kiến thức" chính là lúc cần chip này nhất. Ẩn nó đi thì chế độ gửi
                đang bật không còn tín hiệu nào, và câu trả lời bước sẽ bị gửi thành câu hỏi tri thức. */}
            {onToggleKnowledgeMode && !knowledgeHidden && (
              <ChatToolbarTip label={t("knowledgeMode")} hint={knowledgeMode ? t("knowledgeOff") : t("knowledgeHint")}>
                {(describedBy) => (
                  <button
                    type="button"
                    onClick={onToggleKnowledgeMode}
                    aria-pressed={knowledgeMode}
                    aria-label={t("knowledgeMode")}
                    aria-describedby={describedBy}
                    className={`h-8 shrink-0 rounded-control flex items-center gap-1.5 whitespace-nowrap text-body font-bold transition-colors cursor-pointer ${
                      compact ? "w-8 justify-center" : `pl-2 pr-2.5 ${CHIP_ICON_ONLY_CLASS}`
                    } ${
                      knowledgeMode ? "bg-primary-soft text-primary-hover" : "text-on-surface-muted hover:bg-surface-container-high hover:text-on-surface"
                    }`}
                  >
                    <Icon name="book" size={15} weight={knowledgeMode ? "bold" : "regular"} />
                    {!compact && <span data-chip-label className={CHIP_LABEL_CLASS}>{t("knowledgeMode")}</span>}
                  </button>
                )}
              </ChatToolbarTip>
            )}
            {/* Attachment Button */}
            <input
              type="file"
              ref={fileInputRef}
              onChange={onSelectAttachment}
              multiple
              className="hidden"
              accept=".pdf,.docx,.txt,.md"
            />
            {/* Lượt tri thức không nhận đính kèm: gửi khi chỉ có file ⇒ nội dung thành
                "[Đính kèm tài liệu]", một câu hỏi vô nghĩa vẫn tốn credit. */}
            <ChatToolbarTip label={t("attach")} hidden={editMode || knowledgeMode}>
              {() => (
                <button
                  type="button"
                  hidden={editMode || knowledgeMode}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-8 h-8 shrink-0 grid place-items-center rounded-control text-on-surface-muted hover:bg-surface-container-high hover:text-on-surface transition-colors cursor-pointer"
                  aria-label={t("attachLabel")}
                >
                  <Icon name="attach" size={18} />
                </button>
              )}
            </ChatToolbarTip>
          </div>

          {/* Nút gửi không bao giờ bị thu hay bị đẩy: nó là đường đi chính của màn này */}
          <div className={`flex items-center gap-3 shrink-0 ${compact ? "order-3" : ""}`}>
            {stoppable ? (
              <ChatToolbarTip label={t("stop")}>
                {() => (
                  <button
                    type="button"
                    onClick={onStop}
                    aria-label={t("stopLabel")}
                    className="w-8 h-8 rounded-control grid place-items-center bg-primary hover:bg-primary-hover text-on-primary transition-[background-color,transform] duration-150 active:scale-95 cursor-pointer"
                  >
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-current" />
                  </button>
                )}
              </ChatToolbarTip>
            ) : (
              <ChatToolbarTip label={t("send")}>
                {() => (
                  <button
                    type="button"
                    onClick={send}
                    disabled={!hasContent || sending}
                    aria-label={t("sendLabel")}
                    className={`w-8 h-8 rounded-control flex items-center justify-center text-on-primary transition-[background-color,transform] duration-150 active:scale-95 cursor-pointer disabled:pointer-events-none ${
                      hasContent && !sending
                        ? "bg-primary hover:bg-primary-hover"
                        : "bg-surface-container-highest text-on-surface-subtle"
                    }`}
                  >
                    {sending ? (
                      <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent ff-spinner" />
                    ) : (
                      <Icon name="arrow-up" size={16} weight="bold" />
                    )}
                  </button>
                )}
              </ChatToolbarTip>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
