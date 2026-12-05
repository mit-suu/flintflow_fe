"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type TextareaHTMLAttributes } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import Avatar from "@/components/ui/Avatar";
import { COMMENT_MENTION_MAX } from "@/types/comment";

/** Người gợi ý được khi gõ `@`. */
export interface MentionCandidate {
  _id: string;
  name: string;
  email?: string | null;
}

/** Người đã chọn từ gợi ý: id gửi BE, tên là chữ "@Tên" nằm trong text. */
export interface Mention {
  _id: string;
  name: string;
}

/** Đoạn sau "@" dài quá ngần này thì coi như không còn gõ tên (đang viết câu bình thường). */
const QUERY_MAX = 30;
const SUGGESTION_MAX = 8;
const LIST_GAP = 4;
const LIST_MAX_HEIGHT = 240;

/** So khớp không dấu, không phân biệt hoa thường: gõ "lan" khớp "Lân", "dung" khớp "Dũng". */
export const foldText = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();

/**
 * "@" đang gõ dở ngay trước con trỏ: "@" ở đầu chuỗi hoặc sau khoảng trắng (không bắt "email@abc"), đoạn sau "@" không
 * xuống dòng, không kết thúc bằng khoảng trắng (vừa chọn xong "@Lan " thì đóng), không dài quá `QUERY_MAX`.
 */
export const activeMention = (text: string, caret: number): { start: number; query: string } | null => {
  const before = text.slice(0, caret);
  const at = before.lastIndexOf("@");
  if (at < 0) return null;
  if (at > 0 && !/\s/.test(before[at - 1])) return null;
  const query = before.slice(at + 1);
  if (query.length > QUERY_MAX || /[\n@]/.test(query) || /\s$/.test(query)) return null;
  return { start: at, query };
};

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Text còn chữ "@Tên" trọn vẹn: ngay sau tên không phải chữ / số (người tên "Lan" không còn khi text chỉ có "@Lanh"). */
export const hasMention = (text: string, name: string): boolean => new RegExp(`@${escapeRegExp(name)}(?![\\p{L}\\p{N}])`, "u").test(text);

/** Bỏ người không còn chữ "@Tên" trong text (người dùng xoá một phần hoặc cả tên). */
export const pruneMentions = (text: string, mentions: readonly Mention[]): Mention[] => mentions.filter((m) => hasMention(text, m.name));

type TextareaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange" | "role">;

/**
 * Ô soạn comment / trả lời có gợi ý khi gõ `@` (mẫu ARIA combobox + listbox, giống `FilterSelect`): ↑/↓ di chuyển (vòng),
 * Enter / Tab chọn, Esc đóng mà giữ chữ, bấm chuột chọn. Chọn ⇒ chèn "@Tên " vào đúng chỗ, con trỏ đứng sau dấu cách.
 * Text lưu thuần, id người được tag giữ ở `mentions`; chỉ chọn từ gợi ý mới thêm id (dán "@Tên" bằng tay thì không).
 *
 * Gõ tiếng Việt bằng bộ gõ (IME): trong lúc ghép chữ không mở/đóng gợi ý và Enter không chọn. Danh sách vẽ ra `body`
 * (`position: fixed`) để panel cuộn không cắt mất.
 */
export default function CommentMentionInput({
  value,
  onChange,
  mentions,
  onMentionsChange,
  candidates,
  onKeyDown,
  ...textarea
}: TextareaProps & {
  value: string;
  onChange: (text: string) => void;
  mentions: Mention[];
  onMentionsChange: (mentions: Mention[]) => void;
  candidates: readonly MentionCandidate[];
}) {
  const t = useTranslations("workspace.comments.mention");
  const listId = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState<number | null>(null);
  const [composing, setComposing] = useState(false);
  const [highlight, setHighlight] = useState(0);
  /** "@" mà người dùng đã bấm Esc: không mở lại gợi ý cho chính "@" đó. */
  const [dismissed, setDismissed] = useState<number | null>(null);
  const [floatStyle, setFloatStyle] = useState<CSSProperties | null>(null);
  /** Vị trí con trỏ cần đặt sau khi React vẽ text mới (sau khi chèn tên). */
  const pendingCaret = useRef<number | null>(null);

  const active = caret !== null && !composing ? activeMention(value, caret) : null;
  const options = active
    ? candidates.filter((c) => foldText(c.name).includes(foldText(active.query)) || (!!c.email && foldText(c.email).includes(foldText(active.query)))).slice(0, SUGGESTION_MAX)
    : [];
  // Đủ COMMENT_MENTION_MAX người (BE từ chối hơn) ⇒ không gợi ý thêm, "@" gõ tiếp là chữ thường
  const full = mentions.length >= COMMENT_MENTION_MAX;
  const open = !!active && options.length > 0 && dismissed !== active.start && !full;
  const current = Math.min(highlight, Math.max(options.length - 1, 0));

  useLayoutEffect(() => {
    if (pendingCaret.current === null || !ref.current) return;
    const pos = pendingCaret.current;
    pendingCaret.current = null;
    ref.current.setSelectionRange(pos, pos);
  });

  // Danh sách nổi: đo theo ô nhập, đo lại khi cuộn / đổi cỡ; thiếu chỗ bên dưới thì lật lên
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;
      const below = window.innerHeight - rect.bottom - LIST_GAP;
      const flipUp = below < LIST_MAX_HEIGHT && rect.top > below;
      setFloatStyle({
        left: rect.left,
        width: Math.min(Math.max(rect.width, 220), 320),
        maxHeight: Math.min(LIST_MAX_HEIGHT, (flipUp ? rect.top : below) - 8),
        ...(flipUp ? { bottom: window.innerHeight - rect.top + LIST_GAP } : { top: rect.bottom + LIST_GAP }),
      });
    };
    measure();
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [open]);

  const syncCaret = () => setCaret(ref.current?.selectionStart ?? null);

  const change = (text: string, nextCaret: number | null) => {
    onChange(text);
    const kept = pruneMentions(text, mentions);
    if (kept.length !== mentions.length) onMentionsChange(kept);
    setCaret(nextCaret);
    setHighlight(0);
  };

  const choose = (candidate: MentionCandidate) => {
    if (!active || caret === null) return;
    const before = value.slice(0, active.start);
    const insert = `@${candidate.name} `;
    const next = before + insert + value.slice(caret);
    const pos = before.length + insert.length;
    pendingCaret.current = pos;
    onChange(next);
    // Cùng một người tag lần hai ⇒ id không trùng; hai người trùng tên ⇒ giữ đúng id người vừa chọn
    const withPick = mentions.some((m) => m._id === candidate._id) ? mentions : [...mentions, { _id: candidate._id, name: candidate.name }];
    onMentionsChange(pruneMentions(next, withPick));
    setCaret(pos);
    setHighlight(0);
  };

  const keyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Đang ghép chữ bằng bộ gõ: Enter / mũi tên thuộc về bộ gõ, không chọn gợi ý, không gửi
    if (composing || e.nativeEvent.isComposing) return;
    if (open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        setHighlight((current + step + options.length) % options.length);
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        choose(options[current]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setDismissed(active?.start ?? null);
        return;
      }
    }
    onKeyDown?.(e);
  };

  return (
    <>
      <textarea
        {...textarea}
        ref={ref}
        value={value}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${current}` : undefined}
        onChange={(e) => change(e.target.value, e.target.selectionStart)}
        onSelect={syncCaret}
        onClick={syncCaret}
        onKeyDown={keyDown}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => {
          setComposing(false);
          syncCaret();
        }}
        onBlur={(e) => {
          setCaret(null);
          textarea.onBlur?.(e);
        }}
      />
      {open &&
        createPortal(
          <ul
            id={listId}
            role="listbox"
            aria-label={t("listAria")}
            style={floatStyle ?? undefined}
            className={`fixed z-[60] overflow-y-auto ${floatStyle ? "" : "invisible"} bg-surface-container-lowest rounded-card shadow-[0_12px_32px_rgba(25,24,23,0.12)] p-1.5 flex flex-col gap-0.5`}
          >
            {options.map((c, index) => (
              <li
                key={c._id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === current}
                onMouseEnter={() => setHighlight(index)}
                // mousedown để chọn trước khi ô nhập mất focus
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(c);
                }}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-inner cursor-pointer transition-colors ${index === current ? "bg-surface-container" : ""}`}
              >
                <Avatar name={c.name} email={c.email ?? undefined} className="w-6! h-6! text-caption!" />
                <span className="min-w-0 flex flex-col leading-tight">
                  <span className="text-body font-semibold text-on-surface truncate">{c.name}</span>
                  {c.email && c.email !== c.name && <span className="text-caption text-on-surface-muted truncate">{c.email}</span>}
                </span>
              </li>
            ))}
          </ul>,
          document.body
        )}
    </>
  );
}
