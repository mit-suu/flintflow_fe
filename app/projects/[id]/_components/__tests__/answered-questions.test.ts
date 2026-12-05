import { describe, expect, it } from "vitest";
import { answeredQuestionMessages, pairAnswers } from "../answered-questions";
import type { DiscoveryQuestion } from "@/types/chat";

const ask = (step = "S-5.1@S12") => ({ role: "assistant", step, content: JSON.stringify({ reply: "Hai câu:", questions: [{ question: "Ai nhập điểm?" }] }) });

const q = (question: string, options: string[] = [], inline = false): DiscoveryQuestion => ({ question, options: options.map((label) => ({ label })), ...(inline ? { inline } : {}) });

describe("answeredQuestionMessages", () => {
  it("tin hỏi có tin user cùng bước ngay sau ⇒ đã trả lời, ghép câu hỏi - đáp án", () => {
    const out = answeredQuestionMessages([ask(), { role: "user", step: "S-5.1@S12", content: "Giáo viên bộ môn" }]);
    expect(out.get(0)).toEqual({ answerIndex: 1, view: { pairs: [{ question: "Ai nhập điểm?", answer: "Giáo viên bộ môn" }], unpaired: [], extra: null } });
  });
  it("tin hỏi cuối cùng / tin AI thường / khác bước ⇒ chưa trả lời", () => {
    expect(answeredQuestionMessages([ask()]).size).toBe(0);
    expect(answeredQuestionMessages([{ role: "assistant", content: "xin chào" }, { role: "user", content: "ok" }]).size).toBe(0);
    expect(answeredQuestionMessages([ask("S-5.1@S12"), { role: "user", step: "S-5.2@S12", content: "x" }]).size).toBe(0);
  });
  it("FLF-449: tin hỏi có thẻ phương án đủ ưu / nhược / lý do khuyến nghị vẫn nhận ra là tin hỏi", () => {
    const card = {
      role: "assistant",
      step: "B-0.1",
      content: JSON.stringify({
        reply: "Một câu:",
        questions: [
          {
            question: "Kênh nhắc lịch?",
            recommendation_reason: "Bệnh nhân lớn tuổi",
            options: [{ label: "SMS (Khuyến nghị)", recommended: true, pros: ["Ai cũng nhận"], cons: ["Tốn phí"], risks: [] }, { label: "Zalo" }],
          },
        ],
      }),
    };
    expect(answeredQuestionMessages([card, { role: "user", step: "B-0.1", content: "SMS" }]).get(0)?.view?.pairs).toEqual([{ question: "Kênh nhắc lịch?", answer: "SMS" }]);
  });
});

describe("pairAnswers", () => {
  it("chat thường: đáp án đánh số theo câu có lựa chọn, câu không có dòng ⇒ bỏ qua", () => {
    const view = pairAnswers([q("A?", ["1"]), q("B?", ["2"]), q("C?", ["3"])], "1. Một\n3. Ba");
    expect(view?.pairs).toEqual([
      { question: "A?", answer: "Một" },
      { question: "B?", answer: "" },
      { question: "C?", answer: "Ba" },
    ]);
  });
  it("chữ gõ thêm (không số) ⇒ bong bóng riêng; có đúng một câu mở ⇒ thành đáp án của câu đó", () => {
    expect(pairAnswers([q("A?", ["x"]), q("B?", ["y"])], "1. x\n2. y\nghi chú")?.extra).toBe("ghi chú");
    const view = pairAnswers([q("A?", ["x"]), q("Mô tả thêm?")], "x\nchi tiết");
    expect(view?.pairs).toEqual([
      { question: "A?", answer: "x" },
      { question: "Mô tả thêm?", answer: "chi tiết" },
    ]);
  });
  it("bước quy trình (không lưu lựa chọn): mỗi dòng một câu theo thứ tự; có câu bỏ qua thì đánh số", () => {
    expect(pairAnswers([q("A?"), q("B?")], "Một\nHai")?.pairs.map((p) => p.answer)).toEqual(["Một", "Hai"]);
    expect(pairAnswers([q("A?"), q("B?"), q("C?")], "2. Hai")?.pairs.map((p) => p.answer)).toEqual(["", "Hai", ""]);
  });
  it("một câu mở ⇒ cả đoạn nhiều dòng là đáp án", () => {
    expect(pairAnswers([q("Mô tả?")], "dòng 1\ndòng 2")?.pairs[0].answer).toBe("dòng 1\ndòng 2");
  });
  it("tự gõ một đoạn chung cho nhiều câu (không ghép chắc được) ⇒ null, không đoán", () => {
    expect(pairAnswers([q("A?"), q("B?"), q("C?")], "trả lời chung một đoạn")).toBeNull();
    expect(pairAnswers([q("A?"), q("B?")], "1. a\n5. lạ")).toBeNull();
  });
});
