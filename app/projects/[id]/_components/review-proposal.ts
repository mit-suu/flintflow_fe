/**
 * FLF-453: cờ của vòng rà soát (`import_review`, `import_semantic`) mang đề xuất sửa ngay trong câu của cờ:
 * "… Đề xuất: <cách sửa>" hoặc, với nghi sai nghiệp vụ, "… Phương án A: … Phương án B: … [Phương án C/D: …] [Khuyến nghị: …]".
 * Khuyến nghị chỉ có khi AI chắc (luật phương án chung), nên có thể thiếu. Tách ra để nút Chấp nhận / Chọn phương án gửi
 * đúng đoạn đó vào đường sửa qua chat.
 */
export type ReviewOptionKey = "A" | "B" | "C" | "D";

export type ReviewProposal =
  | { kind: "fix"; proposal: string }
  | { kind: "options"; options: { key: ReviewOptionKey; text: string }[]; recommendation: string | null };

const REVIEW_RULES: ReadonlySet<string> = new Set(["import_review", "import_semantic"]);

const FIX = /(?:Đề xuất|Proposal|Suggested fix)\s*:\s*([\s\S]+)$/i;
/** Nhãn một phương án; nhóm 1 = chữ cái. */
const OPTION_LABEL = /(?:Phương án|Option)\s*([A-D])\s*:\s*/gi;
const RECOMMENDATION = /\s*(?:Khuyến nghị|Recommendation)\s*:\s*/i;

const parseOptions = (message: string): Extract<ReviewProposal, { kind: "options" }> | null => {
  const labels = [...message.matchAll(OPTION_LABEL)];
  if (labels.length < 2) return null;
  const last = labels[labels.length - 1];
  const tailStart = last.index + last[0].length;
  const rec = RECOMMENDATION.exec(message.slice(tailStart));
  const end = rec ? tailStart + rec.index : message.length;
  const options = labels.map((m, i) => ({
    key: m[1].toUpperCase() as ReviewOptionKey,
    text: message.slice(m.index + m[0].length, i + 1 < labels.length ? labels[i + 1].index : end).trim(),
  }));
  if (options.some((o) => !o.text)) return null;
  const recommendation = rec ? message.slice(end + rec[0].length).trim() || null : null;
  return { kind: "options", options, recommendation };
};

export const parseReviewProposal = (ruleId: string, message: string): ReviewProposal | null => {
  if (!REVIEW_RULES.has(ruleId)) return null;
  const options = parseOptions(message);
  if (options) return options;
  const fix = FIX.exec(message);
  return fix?.[1]?.trim() ? { kind: "fix", proposal: fix[1].trim() } : null;
};
