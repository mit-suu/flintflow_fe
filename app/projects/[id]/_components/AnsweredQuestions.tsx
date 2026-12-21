"use client";

import type { ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";

/**
 * FLF-529: một cách hiện câu hỏi đã trả lời cho mọi nơi trong khung chat (chat thường, bước quy trình, câu làm rõ của change
 * request): mỗi câu hỏi bên trái, đáp án của đúng câu đó là bong bóng bên phải, câu bỏ qua ghi mờ.
 */
export interface AnsweredPair {
  question: string;
  /** Chữ người dùng trả lời; rỗng ⇒ câu bị bỏ qua. */
  answer: string;
  /** Câu bỏ trống mà nghĩa là "giữ như tài liệu" (câu mâu thuẫn của change request) chứ không phải bỏ qua. */
  blank?: "skipped" | "kept";
  /** `false` ⇒ chỉ hiện câu hỏi, không bong bóng (câu của vòng người dùng trả lời gộp một lần - bong bóng ở câu cuối). */
  bubble?: boolean;
}

/**
 * Câu hỏi của AI thường mở đầu bằng phần tử đang hỏi: `NFR-27 (A nightly scheduled job... / Job định kỳ...) cần chỉ số đo nào...`.
 * Tách phần đó ra làm dòng bối cảnh để câu hỏi thật nổi lên; không khớp mẫu ⇒ cả câu là câu hỏi.
 */
export const splitQuestion = (text: string, locale = "vi"): { subject: string | null; question: string } => {
  const m = /^([A-Z][A-Za-z0-9]*(?:[-.][A-Za-z0-9]+)+)\s*\(([^()]+)\)\s+([\s\S]+)$/.exec(text.trim());
  if (!m) return { subject: null, question: text };
  // Tên phần tử thường kèm hai thứ tiếng "EN... / VI..." ⇒ giữ một thứ tiếng theo giao diện (vi ⇒ phần sau, en ⇒ phần trước)
  const names = m[2].split(" / ").map((s) => s.trim()).filter(Boolean);
  const picked = names.length > 1 ? (locale === "vi" ? names[names.length - 1] : names[0]) : (names[0] ?? "");
  // Tên đã bị AI rút gọn kèm "..." ⇒ bỏ dấu chấm lửng (và dấu phẩy trước nó), không in "..."
  const name = picked.replace(/[\s,;:]*(?:\.{2,}|…)\s*$/u, "");
  // Cắt mất phần đầu ⇒ viết hoa chữ đầu của câu hỏi cho khỏi đọc như câu cụt
  const question = m[3].charAt(0).toLocaleUpperCase(locale) + m[3].slice(1);
  return { subject: name ? `${m[1]} · ${name}` : m[1], question };
};

/** Câu này mở nhóm mới (phần tử khác câu ngay trên) ⇒ in dòng bối cảnh và cách nhóm trên xa hơn. */
export const startsGroup = (text: string, prevText: string | undefined, locale: string): boolean => {
  const { subject } = splitQuestion(text, locale);
  return subject !== null && (prevText === undefined || splitQuestion(prevText, locale).subject !== subject);
};

/** Một câu hỏi của AI: dòng phần tử (đậm, chỉ ở câu đầu nhóm) + câu hỏi chữ thường. Cỡ chữ theo khung chứa. */
export function QuestionText({ text, prevText, className = "" }: { text: string; prevText?: string; className?: string }) {
  const locale = useLocale();
  const { subject, question } = splitQuestion(text, locale);
  return (
    <div className={`flex flex-col gap-0.5 ${className}`}>
      {startsGroup(text, prevText, locale) && <p className="font-bold text-on-surface">{subject}</p>}
      <p className="text-on-surface whitespace-pre-wrap">{question}</p>
    </div>
  );
}

/** Bong bóng chữ của người dùng - cùng một hình cho mọi tin người dùng trong khung chat. Cỡ chữ theo khung chứa. */
export function UserBubble({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <div className={`self-end max-w-[80%] bg-primary-soft px-4 py-2.5 rounded-[20px] whitespace-pre-wrap ${muted ? "italic text-on-surface-muted" : "text-on-surface"}`}>
      {children}
    </div>
  );
}

/**
 * Danh sách cặp hỏi-đáp. `prevQuestion`: câu hỏi đứng ngay trước danh sách (vòng hỏi trước) - để câu cùng phần tử không in lại dòng
 * bối cảnh.
 */
export default function AnsweredQuestions({ pairs, prevQuestion }: { pairs: readonly AnsweredPair[]; prevQuestion?: string }) {
  const t = useTranslations("workspace.answeredQuestions");
  const locale = useLocale();
  return (
    <div className="flex flex-col gap-2" aria-label={t("aria")}>
      {pairs.map((p, i) => {
        const prev = i > 0 ? pairs[i - 1].question : prevQuestion;
        // Câu cùng một phần tử đứng sát nhau; sang phần tử khác thì cách xa hơn để dòng bối cảnh đọc ra là tiêu đề nhóm
        const gap = prev !== undefined && startsGroup(p.question, prev, locale) ? "mt-4" : "";
        const answer = p.answer.trim();
        return (
          <div key={i} className={`flex flex-col gap-2 ${gap}`}>
            <QuestionText text={p.question} prevText={prev} className="self-start max-w-[85%]" />
            {p.bubble === false ? null : answer ? <UserBubble>{answer}</UserBubble> : <UserBubble muted>{p.blank === "kept" ? t("kept") : t("skipped")}</UserBubble>}
          </div>
        );
      })}
    </div>
  );
}
