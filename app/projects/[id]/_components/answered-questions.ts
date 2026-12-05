import { parseChatQuestion } from "@/lib/question-options";
import type { DiscoveryQuestion } from "@/types/chat";
import type { AnsweredPair } from "./AnsweredQuestions";

/**
 * P05 (QLHS #3b, luồng C #8) + FLF-529: tin hỏi của AI đã được trả lời thì không còn trông như đang chờ, và hiện thành từng cặp câu
 * hỏi - đáp án (cùng cách hiện với câu làm rõ của change request).
 *
 * Dấu hiệu "đã trả lời" không cần đổi contract: tin AI có `questions` khác rỗng mà ngay sau nó là tin của user cùng bước.
 */
export interface TranscriptLike {
  role: string;
  content: string;
  step?: string | null;
}

/** Tin AI đã được trả lời. `view = null` ⇒ không ghép được từng cặp: hiện danh sách câu hỏi, giữ nguyên tin trả lời. */
export interface AnsweredMessage {
  /** Vị trí tin trả lời của user (ngay sau tin AI). */
  answerIndex: number;
  view: AnsweredView | null;
}

export interface AnsweredView {
  pairs: AnsweredPair[];
  /** Câu mở không ghép được với dòng nào (chat thường: câu mở trả lời bằng chữ gõ thêm) - liệt kê như câu đã hỏi. */
  unpaired: string[];
  /** Chữ gõ thêm không thuộc câu nào - một bong bóng riêng sau các cặp. */
  extra: string | null;
}

export const questionsOf = (content: string): DiscoveryQuestion[] => {
  try {
    const data = JSON.parse(content) as { questions?: unknown };
    if (!Array.isArray(data?.questions)) return [];
    return data.questions.flatMap((q) => {
      const parsed = parseChatQuestion(q);
      return parsed ? [parsed] : [];
    });
  } catch {
    return [];
  }
};

const NUMBERED = /^(\d+)[.)]\s+(.+)$/;

/**
 * Ghép câu trả lời với câu hỏi. Hai nơi ghi câu trả lời cùng một dạng:
 * - thẻ hỏi của chat thường (`formatAnswers`): đánh số theo thứ tự các câu CÓ lựa chọn, chữ gõ ở ô chat nối sau;
 * - thẻ của bước quy trình (BE `recordAnswers` / FE `showCardAnswers`): mỗi đáp án một dòng theo thứ tự câu hỏi, có câu bỏ qua
 *   thì đánh số `n.` theo vị trí câu.
 * Không ghép chắc chắn được (user tự gõ một đoạn trả lời chung) ⇒ `null`, không đoán.
 */
export const pairAnswers = (questions: readonly DiscoveryQuestion[], text: string): AnsweredView | null => {
  const cards = questions.filter((q) => q.options.length > 0);
  // Tin có lựa chọn (chat thường) ⇒ số đếm theo câu có lựa chọn; transcript bước quy trình không lưu lựa chọn ⇒ theo mọi câu
  const target = cards.length > 0 ? cards : [...questions];
  const rest = cards.length > 0 ? questions.filter((q) => q.options.length === 0 && !q.inline) : [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  if (target.length === 0 || lines.length === 0) return null;

  let answers: string[] | null = null;
  let extraLines: string[] = [];
  if (target.length === 1) {
    // Một câu có lựa chọn: dòng đầu là đáp án, phần sau là chữ gõ thêm. Một câu mở: cả đoạn là đáp án
    if (cards.length > 0) {
      answers = [lines[0]];
      extraLines = lines.slice(1);
    } else answers = [text.trim()];
  } else {
    const firstPlain = lines.findIndex((l) => !NUMBERED.test(l));
    const numbered = (firstPlain < 0 ? lines : lines.slice(0, firstPlain)).map((l) => NUMBERED.exec(l)!);
    const inRange = numbered.length > 0 && numbered.every((m) => Number(m[1]) >= 1 && Number(m[1]) <= target.length);
    if (inRange) {
      answers = target.map(() => "");
      for (const m of numbered) answers[Number(m[1]) - 1] = m[2].trim();
      extraLines = firstPlain < 0 ? [] : lines.slice(firstPlain);
    } else if (numbered.length === 0 && lines.length === target.length) {
      answers = lines;
    }
  }
  if (!answers) return null;

  const pairs: AnsweredPair[] = target.map((q, i) => ({ question: q.question, answer: answers![i] ?? "" }));
  const extra = extraLines.length ? extraLines.join("\n") : null;
  // Chat thường có đúng một câu mở và có chữ gõ thêm ⇒ chữ đó là câu trả lời của câu mở
  if (rest.length === 1 && extra) {
    pairs.push({ question: rest[0].question, answer: extra });
    return { pairs, unpaired: [], extra: null };
  }
  return { pairs, unpaired: rest.map((q) => q.question), extra };
};

/** `index tin AI → tin trả lời + cách hiện`. */
export const answeredQuestionMessages = (messages: readonly TranscriptLike[]): Map<number, AnsweredMessage> => {
  const out = new Map<number, AnsweredMessage>();
  messages.forEach((msg, idx) => {
    if (msg.role === "user") return;
    const questions = questionsOf(msg.content);
    if (questions.length === 0) return;
    const next = messages[idx + 1];
    if (!next || next.role !== "user") return;
    if (msg.step && next.step && msg.step !== next.step) return;
    out.set(idx, { answerIndex: idx + 1, view: pairAnswers(questions, next.content) });
  });
  return out;
};
