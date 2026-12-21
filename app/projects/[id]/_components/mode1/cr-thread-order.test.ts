import { describe, expect, it } from "vitest";
import type { Cr } from "@/types/change-request";
import { crThreadItems } from "./cr-thread-order";

type Round = Cr["clarifications"][number];
const AT = "2026-12-21T09:00:00.000Z";
const round = (n: number, answers: string[], free_reply?: string): Round => ({
  round: n,
  questions: [`Câu ${n}?`],
  answers,
  suggestions: [],
  ...(free_reply ? { free_reply } : {}),
});
const side = (question: string, after_round?: number, while_asking?: boolean) => ({ question, reply: `Đáp: ${question}`, at: AT, ...(after_round === undefined ? {} : { after_round, while_asking }) });
const kinds = (r: ReturnType<typeof crThreadItems>) => r.items.map((i) => (i.kind === "side" ? `side:${i.message.question}` : i.kind === "amend" ? `amend:${i.text}` : i.kind === "rounds" ? `rounds:${i.rounds.length}` : `${i.kind}:${i.round.round}`));

describe("crThreadItems - thứ tự luồng làm rõ của CR", () => {
  it("vòng đã trả lời liền nhau gộp một khối, vòng đang chờ không hiện (nằm ở thẻ hỏi)", () => {
    const r = crThreadItems({ clarifications: [round(1, ["A"]), round(2, ["B"]), round(3, [])], amendments: [], side_messages: [] });
    expect(kinds(r)).toEqual(["rounds:2"]);
    expect(r.trailing).toEqual([]);
  });

  it("hỏi giữa chừng rồi trả lời tự do (vd lời rút lại) ⇒ câu hỏi của vòng, cặp hỏi giữa chừng, rồi mới tới câu trả lời", () => {
    const r = crThreadItems({
      clarifications: [round(1, [], "Khoá 5 lần"), round(2, [], "thôi không đổi nữa")],
      amendments: [],
      side_messages: [side("tại sao phải hỏi cái này?", 2, true)],
    });
    expect(kinds(r)).toEqual(["rounds:1", "asked:2", "side:tại sao phải hỏi cái này?", "reply:2"]);
  });

  it("hỏi giữa chừng trong vòng còn đang chờ ⇒ cuối luồng (mới nhất), không chen trước câu hỏi", () => {
    const r = crThreadItems({ clarifications: [round(1, ["A"]), round(2, [])], amendments: [], side_messages: [side("vì sao?", 2, true)] });
    expect(kinds(r)).toEqual(["rounds:1"]);
    expect(r.trailing.map((m) => m.question)).toEqual(["vì sao?"]);
  });

  it("lệnh gộp và câu hỏi sau một vòng đứng giữa vòng đó và vòng kế; sau vòng cuối thì câu hỏi xuống cuối luồng", () => {
    const r = crThreadItems({
      clarifications: [round(1, ["A"]), round(2, ["B"])],
      amendments: [{ text: "thêm cả mobile", at: AT, after_round: 1 }],
      side_messages: [side("hỏi sau vòng 1", 1, false), side("hỏi lúc đề xuất", 2, false)],
    });
    expect(kinds(r)).toEqual(["rounds:1", "amend:thêm cả mobile", "side:hỏi sau vòng 1", "rounds:1"]);
    expect(r.trailing.map((m) => m.question)).toEqual(["hỏi lúc đề xuất"]);
  });

  it("CR cũ không có vị trí ⇒ lệnh gộp đầu luồng, câu hỏi giữa chừng cuối luồng (như trước)", () => {
    const r = crThreadItems({ clarifications: [round(1, ["A"])], amendments: [{ text: "lệnh cũ", at: AT }], side_messages: [side("câu cũ")] });
    expect(kinds(r)).toEqual(["amend:lệnh cũ", "rounds:1"]);
    expect(r.trailing.map((m) => m.question)).toEqual(["câu cũ"]);
  });
});
