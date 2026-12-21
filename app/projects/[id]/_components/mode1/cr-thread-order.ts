import type { Cr, CrSideMessage } from "@/types/change-request";
import { roundAnswered } from "./ClarifyPanel";

type Round = Cr["clarifications"][number];

/**
 * Một mục của luồng làm rõ trong khung chat CR, theo đúng thứ tự người dùng đã thấy:
 * - `rounds`: các vòng đã trả lời liền nhau, hiện thành cặp hỏi-đáp;
 * - `asked` + `reply`: vòng có câu hỏi giữa chừng chen vào trước khi trả lời ⇒ câu hỏi, rồi cặp hỏi giữa chừng, rồi câu trả lời;
 * - `side`: câu người dùng hỏi giữa chừng + câu AI trả lời;
 * - `amend`: lệnh sửa gộp thêm.
 */
export type CrThreadItem =
  | { kind: "rounds"; rounds: Round[] }
  | { kind: "asked"; round: Round }
  | { kind: "reply"; round: Round }
  | { kind: "side"; message: CrSideMessage }
  | { kind: "amend"; text: string };

/**
 * Xếp vòng làm rõ, câu hỏi giữa chừng và lệnh gộp theo vị trí BE ghi (`after_round`, `while_asking`). Câu hỏi giữa chừng không
 * có vị trí (CR cũ), hỏi trong vòng đang chờ, hay hỏi sau vòng cuối ⇒ `trailing` (cuối luồng tin, sau đề xuất - như trước).
 */
export const crThreadItems = (cr: Pick<Cr, "clarifications" | "amendments" | "side_messages">): { items: CrThreadItem[]; trailing: CrSideMessage[] } => {
  const rounds = cr.clarifications;
  const total = rounds.length;
  const items: CrThreadItem[] = [];
  const trailing: CrSideMessage[] = [];
  const during = new Map<number, CrSideMessage[]>();
  const after = new Map<number, CrSideMessage[]>();
  const push = <T,>(map: Map<number, T[]>, k: number, v: T) => map.set(k, [...(map.get(k) ?? []), v]);

  for (const m of cr.side_messages ?? []) {
    const k = m.after_round;
    if (typeof k !== "number" || k < 0 || k > total) trailing.push(m);
    else if (m.while_asking && k > 0 && roundAnswered(rounds[k - 1])) push(during, k, m);
    else if (!m.while_asking && k < total) push(after, k, m);
    else trailing.push(m);
  }
  const amendsAfter = new Map<number, string[]>();
  for (const a of cr.amendments) push(amendsAfter, Math.min(Math.max(a.after_round ?? 0, 0), total), a.text);

  const addRound = (round: Round) => {
    const last = items.at(-1);
    if (last?.kind === "rounds") last.rounds.push(round);
    else items.push({ kind: "rounds", rounds: [round] });
  };
  const tail = (k: number) => {
    for (const text of amendsAfter.get(k) ?? []) items.push({ kind: "amend", text });
    for (const message of after.get(k) ?? []) items.push({ kind: "side", message });
  };

  tail(0);
  rounds.forEach((round, i) => {
    const k = i + 1;
    if (roundAnswered(round)) {
      const mid = during.get(k) ?? [];
      if (mid.length) {
        items.push({ kind: "asked", round });
        for (const message of mid) items.push({ kind: "side", message });
        items.push({ kind: "reply", round });
      } else addRound(round);
    }
    tail(k);
  });
  return { items, trailing };
};
