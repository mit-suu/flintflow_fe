import { describe, expect, it } from "vitest";
import type { Flag } from "@/types/spine";
import { isAiRedFlag, isBlockingFlag, isKeptAiRedFlag, isSuspectedBusinessFlag, issueCounts } from "../flag-rules";
import fixture from "../__fixtures__/flag-blocking-states.json";

interface State {
  name: string;
  flag: { level: "red" | "yellow"; rule_id: string; lens: string | null; resolved_at: string | null; kept_reason: string | null };
  blocking: boolean;
  kept_ai_red: boolean;
  suspected: boolean;
}

const states = fixture.states as State[];

const asFlag = (s: State, i: number): Flag => ({
  id: `F${i}`,
  section_id: "fixed:1",
  target_id: null,
  message: s.name,
  remediation_step: "S-1.1",
  opened_at_version: 1,
  waived_by_user: false,
  waive_reason: null,
  waived_at_version: null,
  ...s.flag,
});

describe("flag-blocking (bảng trạng thái dùng chung với BE)", () => {
  it.each(states.map((s) => [s.name, s] as const))("%s", (_name, s) => {
    expect(isBlockingFlag(s.flag)).toBe(s.blocking);
    expect(isKeptAiRedFlag(s.flag)).toBe(s.kept_ai_red);
    expect(isSuspectedBusinessFlag(s.flag)).toBe(s.suspected);
  });

  it("chỉ cờ đỏ do AI mới là cờ đỏ AI", () => {
    expect(isAiRedFlag({ level: "red", rule_id: "ai_review" })).toBe(true);
    expect(isAiRedFlag({ level: "yellow", rule_id: "ai_review" })).toBe(false);
    expect(isAiRedFlag({ level: "red", rule_id: "dead_reference" })).toBe(false);
  });

  it("cờ đỏ do Code đã waive vẫn chặn", () => {
    expect(isBlockingFlag({ level: "red", rule_id: "dead_reference", resolved_at: null, kept_reason: null })).toBe(true);
  });

  it("issueCounts: cờ đỏ AI đã giữ nguyên không tính là chặn, chuyển sang gợi ý", () => {
    const flags = states.map(asFlag);
    const counts = issueCounts(flags);
    expect(counts.blocking).toBe(states.filter((s) => s.blocking).length);
    expect(counts.suggestions).toBe(states.filter((s) => s.flag.level === "yellow" || s.kept_ai_red).length);
  });
});
