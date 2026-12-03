"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import type { Cr } from "@/types/change-request";

interface ClarifyPanelProps {
  cr: Cr;
  /** Câu hỏi đang chờ trả lời (`awaiting_answers`). */
  pendingQuestions: string[];
  /** Câu trả lời theo từng câu; câu bỏ qua là `""` (= chưa biết - phase 7): AI ghi dữ kiện đó là giả định. */
  onAnswer: (answers: string[]) => void;
  busy?: boolean;
  /** Link "Dán văn bản · Đính kèm file" (`MaterialAdder variant="links"`) - người dùng trả lời bằng tài liệu. */
  materials?: ReactNode;
  /** FLF-519: tài liệu vừa đính kèm ở vòng đang hỏi ⇒ dòng "Đã thêm" + đáp án "Lấy theo tài liệu vừa đính kèm". */
  attached?: { key: string; name: string }[];
  onRemoveAttached?: (key: string) => void;
}

/** Một câu trả lời của người dùng - cùng kiểu bong bóng phải của khung chat CR. */
function AnswerBubble({
  children,
  muted = false,
}: {
  children: ReactNode;
  muted?: boolean;
}) {
  return (
    <p
      className={`self-end max-w-[85%] bg-primary-soft rounded-card rounded-br-[4px] px-3 py-2 text-body whitespace-pre-wrap ${muted ? "italic text-on-surface-muted" : "text-on-surface"}`}
    >
      {children}
    </p>
  );
}

interface AskQuestion {
  question: string;
  options: string[];
  /** Câu mâu thuẫn với tài liệu: phải chọn hoặc gõ, không bỏ qua được. */
  required: boolean;
}

const OTHER = -1;
const FROM_FILE = -2;

/**
 * Câu đang hỏi: một khối nền nhạt duy nhất - "AI cần bạn chọn · Câu i/n", câu hỏi đậm, đáp án là hàng chọn (chấm tròn,
 * chọn = nền nhạt), "Khác..." mở ô gõ ngay trong khối; "Bỏ qua" / "Tiếp", câu cuối "Gửi trả lời".
 */
function AskBlock({
  questions,
  onSubmit,
  busy,
  materials,
  attached,
  onRemoveAttached,
}: {
  questions: AskQuestion[];
  onSubmit: (answers: string[]) => void;
  busy: boolean;
  materials?: ReactNode;
  attached: { key: string; name: string }[];
  onRemoveAttached?: (key: string) => void;
}) {
  const t = useTranslations("mode1.clarify");
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<(number | null)[]>(() =>
    questions.map(() => null),
  );
  const [other, setOther] = useState<string[]>(() => questions.map(() => ""));
  const q = questions[idx];
  const last = idx === questions.length - 1;
  const fromFile =
    attached.length > 0
      ? t("fromAttached", { name: attached.map((a) => a.name).join(", ") })
      : null;
  // Gỡ tài liệu đang được chọn làm đáp án ⇒ coi như chưa chọn
  const pick = picked[idx] === FROM_FILE && !fromFile ? null : picked[idx];
  const valueOf = (i: number): string => {
    const p = picked[i];
    if (p === null) return "";
    if (p === OTHER) return other[i].trim();
    if (p === FROM_FILE) return fromFile ?? "";
    return questions[i].options[p] ?? "";
  };
  const answered = valueOf(idx).length > 0;
  const go = (skip: boolean) => {
    const nextPicked = skip
      ? picked.map((p, i) => (i === idx ? null : p))
      : picked;
    if (skip) setPicked(nextPicked);
    if (!last) {
      setIdx(idx + 1);
      return;
    }
    // Câu bắt buộc phía trước mất đáp án (vd gỡ tài liệu đang làm đáp án) ⇒ quay lại câu đó, không gửi trống thành "giữ như cũ"
    const missing = questions.findIndex((qq, i) => qq.required && i !== idx && valueOf(i).length === 0);
    if (missing >= 0) {
      setIdx(missing);
      return;
    }
    onSubmit(questions.map((_, i) => (skip && i === idx ? "" : valueOf(i))));
  };
  const setPick = (value: number) =>
    setPicked((prev) => prev.map((p, i) => (i === idx ? value : p)));
  const options: { value: number; label: string }[] = [
    ...q.options.map((label, i) => ({ value: i, label })),
    ...(fromFile ? [{ value: FROM_FILE, label: t("fromAttachedOption") }] : []),
    { value: OTHER, label: t("other") },
  ];

  return (
    <section
      className="rounded-card bg-primary-soft/50 p-4 flex flex-col gap-3"
      aria-label={t("aria")}
    >
      <div className="flex items-center justify-between gap-3">
        <p className="text-body font-bold text-on-surface">{t("needChoose")}</p>
        <p className="flex items-center gap-1.5 text-caption text-on-surface-muted">
          {t("questionOf", { i: idx + 1, n: questions.length })}
          {questions.length > 1 &&
            questions.map((_, i) => (
              <span
                key={i}
                aria-hidden
                className={`h-1 w-4 rounded-full ${i <= idx ? "bg-primary" : "bg-outline-variant"}`}
              />
            ))}
        </p>
      </div>
      <p className="text-body font-bold text-on-surface whitespace-pre-wrap">
        {q.question}
      </p>
      <div
        className="flex flex-col gap-1"
        role="radiogroup"
        aria-label={t("optionsAria")}
      >
        {options.map((o) => {
          const on = pick === o.value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={busy}
              onClick={() => setPick(o.value)}
              className={`flex items-center gap-2.5 min-h-10 px-3 py-2 rounded-control text-left text-body transition-colors cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                on
                  ? "bg-primary-soft font-bold text-on-surface"
                  : "text-on-surface hover:bg-primary-soft/70"
              }`}
            >
              <span
                aria-hidden
                className={`shrink-0 w-4 h-4 rounded-full bg-surface-container-lowest ${on ? "border-[5px] border-primary" : "border-2 border-outline"}`}
              />
              <span className="min-w-0">
                {o.value === FROM_FILE ? fromFile : o.label}
              </span>
            </button>
          );
        })}
        {pick === OTHER && (
          <textarea
            autoFocus
            rows={2}
            value={other[idx]}
            onChange={(e) =>
              setOther((prev) =>
                prev.map((v, i) => (i === idx ? e.target.value : v)),
              )
            }
            aria-label={t("otherAria")}
            placeholder={t("otherPlaceholder")}
            className="ml-9 px-2.5 py-1.5 rounded-control bg-surface-container-lowest text-body outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          />
        )}
      </div>
      {materials}
      {attached.map((a) => (
        <p
          key={a.key}
          className="flex items-center gap-1.5 text-caption text-on-surface-muted"
        >
          <Icon name="attach" size={13} />
          <span>
            {t("attached")}{" "}
            <strong className="text-on-surface">{a.name}</strong>
          </span>
          {onRemoveAttached && (
            <button
              type="button"
              disabled={busy}
              onClick={() => onRemoveAttached(a.key)}
              aria-label={t("removeAttached", { name: a.name })}
              className="w-6 h-6 grid place-items-center rounded-full hover:bg-surface-container-high cursor-pointer disabled:opacity-50"
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </p>
      ))}
      <div className="flex items-center justify-end gap-2">
        {!q.required && (
          <button
            type="button"
            disabled={busy}
            onClick={() => go(true)}
            className="px-3 py-1.5 rounded-control text-body font-semibold text-on-surface-muted hover:bg-surface-container-high cursor-pointer disabled:opacity-50"
          >
            {t("skip")}
          </button>
        )}
        <button
          type="button"
          disabled={busy || (q.required && !answered)}
          onClick={() => go(false)}
          className="px-4 py-1.5 rounded-control text-body font-bold bg-primary text-on-primary hover:bg-primary-hover cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
        >
          {last ? t("submit") : t("next")}
        </button>
      </div>
    </section>
  );
}

/**
 * 3.2–3.3 Làm rõ (C-2, UC-49): AI hỏi khi CR mơ hồ, thiếu dữ kiện để viết nội dung, hoặc CR lệch tài liệu. FLF-519: vòng đã
 * trả lời hiện như chat thường (câu AI bên trái không khung, câu trả lời là bong bóng phải); câu đang hỏi là một khối phẳng.
 */
export default function ClarifyPanel({
  cr,
  pendingQuestions,
  onAnswer,
  busy = false,
  materials,
  attached = [],
  onRemoveAttached,
}: ClarifyPanelProps) {
  const t = useTranslations("mode1.clarify");
  const answered = cr.clarifications.filter((c) => c.answers.length > 0);
  const lastRound = cr.clarifications.at(-1);
  const suggestions = lastRound?.suggestions ?? [];

  return (
    <div className="flex flex-col gap-3">
      {answered.map((round) =>
        round.questions.map((q, i) => {
          const a = round.answers[i]?.trim();
          // Câu mâu thuẫn bỏ trống: BE hiểu là giữ tài liệu như cũ (NO_ANSWER_KEEP); câu khác bỏ trống: AI giả định
          const keep = round.kinds?.[i] === "contradiction";
          return (
            <div key={`${round.round}:${i}`} className="flex flex-col gap-2">
              <p className="self-start max-w-[85%] text-body text-on-surface whitespace-pre-wrap">
                {q}
              </p>
              {a ? (
                <AnswerBubble>{a}</AnswerBubble>
              ) : (
                <AnswerBubble muted>
                  {keep ? t("keptBlank") : t("skipped")}
                </AnswerBubble>
              )}
            </div>
          );
        }),
      )}

      {pendingQuestions.length > 0 && (
        <>
          <AskBlock
            key={`${cr.cr_id}:${cr.clarifications.length}`}
            questions={pendingQuestions.map((question, i) => ({
              question,
              options: suggestions[i] ?? [],
              required: lastRound?.kinds?.[i] === "contradiction",
            }))}
            onSubmit={onAnswer}
            busy={busy}
            materials={materials}
            attached={attached}
            onRemoveAttached={onRemoveAttached}
          />
          <p className="text-caption text-on-surface-muted">{t("afterNote")}</p>
        </>
      )}
    </div>
  );
}
