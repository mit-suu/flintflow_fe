"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import type { Cr } from "@/types/change-request";
import type { DiscoveryQuestion } from "@/types/chat";
import AnsweredQuestions, { splitQuestion, type AnsweredPair } from "../AnsweredQuestions";
import QuestionStepperInput, { answerLabel } from "../QuestionStepperInput";

/** Giữ đường import cũ (`ClarifyPanel.splitQuestion`) cho nơi khác đang dùng. */
export { splitQuestion };

/**
 * 3.2–3.3 Làm rõ (C-2, UC-49) trong luồng tin: các vòng đã trả lời (và câu vừa gửi, trong lúc BE xử lý) hiện thành từng cặp câu
 * hỏi - đáp án bằng `AnsweredQuestions` - cùng cách hiện với chat thường. Câu đang hỏi không nằm ở đây mà ở thẻ hỏi trên ô chat
 * (`CrAskCard`), như chat thường.
 */
export default function ClarifyPanel({ cr, pendingQuestions, sending }: {
  cr: Cr;
  /** Câu đang chờ trả lời (`awaiting_answers`). */
  pendingQuestions: string[];
  /** Câu trả lời vừa gửi mà BE chưa trả về - hiện ngay thành cặp hỏi-đáp. */
  sending?: readonly string[] | null;
}) {
  const pairs: AnsweredPair[] = [...cr.clarifications.filter(roundAnswered).flatMap(roundPairs), ...sendingPairs(pendingQuestions, sending)];
  if (pairs.length === 0) return null;
  return <AnsweredQuestions pairs={pairs} />;
}

type Round = Cr["clarifications"][number];

/** Một vòng đã trả lời ⇒ các cặp hỏi-đáp. */
export const roundPairs = (round: Round): AnsweredPair[] =>
  round.free_reply?.trim()
    ? // FLF-546: người dùng gõ tự do trong ô chat thay cho trả lời từng câu ⇒ các câu của vòng rồi đúng chữ đã gõ, một lần
      round.questions.map((question, i, all) => (i === all.length - 1 ? { question, answer: round.free_reply! } : { question, answer: "", bubble: false }))
    : // Câu mâu thuẫn bỏ trống: BE hiểu là giữ tài liệu như cũ (NO_ANSWER_KEEP); câu khác bỏ trống: AI giả định
      round.questions.map((question, i) => ({ question, answer: round.answers[i] ?? "", blank: round.kinds?.[i] === "contradiction" ? ("kept" as const) : ("skipped" as const) }));

/** Câu trả lời vừa gửi mà BE chưa trả về ⇒ cặp hỏi-đáp hiện ngay. */
export const sendingPairs = (pendingQuestions: readonly string[], sending?: readonly string[] | null): AnsweredPair[] =>
  sending && pendingQuestions.length > 0 ? pendingQuestions.map((question, i) => ({ question, answer: sending[i] ?? "" })) : [];

/** Chữ người dùng đã trả lời một vòng (gõ tự do, hoặc từng câu có chữ) - một bong bóng khi phải tách khỏi câu hỏi. */
export const roundReplyText = (round: Round): string =>
  round.free_reply?.trim() || round.answers.map((a) => a.trim()).filter(Boolean).join("\n");

/** Vòng hỏi đã được trả lời: từng câu (thẻ hỏi) hoặc gõ tự do trong ô chat (`free_reply`). */
export const roundAnswered = (round: Cr["clarifications"][number]): boolean => round.answers.length > 0 || !!round.free_reply?.trim();

/** Tài liệu người dùng thêm ngay ở vòng đang hỏi (thành lựa chọn "Lấy theo tài liệu vừa đính kèm"). */
export const crAskMaterials = (cr: Cr): Cr["materials"] => cr.materials.filter((m) => m.round === cr.clarifications.length);

/**
 * FLF-551: vòng đang hỏi có gì để bấm chọn không. Không câu nào có lựa chọn ⇒ không dựng thẻ hỏi (thẻ chỉ còn mỗi ô "Khác"): câu hỏi
 * hiện như tin nhắn của AI, trả lời ở ô chat - cùng cách với câu mở của chat thường.
 */
export const crAskHasOptions = (cr: Cr): boolean =>
  (cr.clarifications.at(-1)?.suggestions ?? []).some((options) => options.length > 0) || crAskMaterials(cr).length > 0;

/** Câu đang hỏi của CR ⇒ dạng câu hỏi của thẻ hỏi dùng chung. `fromFile`: đáp án "lấy theo tài liệu vừa đính kèm". */
export const crAskQuestions = (cr: Cr, pendingQuestions: readonly string[], locale: string, fromFile: string | null): DiscoveryQuestion[] => {
  const lastRound = cr.clarifications.at(-1);
  return pendingQuestions.map((text, i) => {
    const { subject } = splitQuestion(text, locale);
    // Chữ lựa chọn giữ nguyên văn: BE so khớp nguyên văn câu trả lời với lựa chọn (vd "Vẫn làm" của câu cảnh báo)
    const options = (lastRound?.suggestions?.[i] ?? []).map((label) => ({ label }));
    return {
      question: text,
      ...(subject ? { header: subject.split(" · ")[0] } : {}),
      options: fromFile ? [...options, { label: fromFile }] : options,
      required: lastRound?.kinds?.[i] === "contradiction",
    };
  });
};

/**
 * Thẻ hỏi của CR đặt trên ô chat (`ChatPane.questionCard`): chính `QuestionStepperInput` của chat thường. Phần riêng của CR đi
 * qua tuỳ chọn của thẻ: link thêm tài liệu + dòng "Đã thêm" (`footer`), đáp án "Lấy theo tài liệu vừa đính kèm" (một lựa chọn).
 */
export function CrAskCard({ questions, onAnswer, busy, materials, attached, onRemoveAttached, cardKey }: {
  questions: DiscoveryQuestion[];
  onAnswer: (answers: string[]) => void;
  busy: boolean;
  materials?: ReactNode;
  attached: { key: string; name: string }[];
  onRemoveAttached?: (key: string) => void;
  /** Đổi vòng hỏi ⇒ thẻ dựng lại (bỏ lựa chọn cũ). */
  cardKey: string;
}) {
  const t = useTranslations("mode1.clarify");
  const footer =
    materials || attached.length > 0 ? (
      <div className="flex flex-col gap-1.5">
        {materials}
        {attached.map((a) => (
          <p key={a.key} className="flex items-center gap-1.5 text-caption text-on-surface-muted">
            <Icon name="attach" size={13} />
            <span>
              {t("attached")} <strong className="text-on-surface">{a.name}</strong>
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
      </div>
    ) : undefined;
  return (
    <QuestionStepperInput
      key={cardKey}
      questions={questions}
      // Câu chưa biết bỏ trống ⇒ AI ghi là giả định (phase 7); câu mâu thuẫn bắt buộc chọn (thẻ tự chặn)
      allowEmpty
      sending={busy}
      footer={footer}
      onSubmit={(values) => onAnswer(values.map((v) => answerLabel(v)))}
    />
  );
}
