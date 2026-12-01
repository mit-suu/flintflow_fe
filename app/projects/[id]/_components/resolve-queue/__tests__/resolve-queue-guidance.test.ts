import { describe, expect, it } from "vitest";
import type { Flag } from "@/types/flags";
import type { Spine } from "@/types/spine";
import { executeChoice } from "../resolve-queue-actions";
import { buildItemView, type ResolveQueueT } from "../resolve-queue-view";
import { makeHandlers } from "./resolve-queue-harness";

const guidanceFlag: Flag = {
  id: "FL7",
  level: "yellow",
  rule_id: "import_needs_review",
  section_id: "fixed:2.1",
  target_id: "guidance:B0042",
  message: 'Cần xem: đoạn "[Describe the actors]" trong mục "2.1 Actors" có thể là chữ hướng dẫn của mẫu; đang giữ là nội dung',
  remediation_step: "C-1",
  opened_at_version: 3,
  resolved_at: null,
  waived_by_user: false,
  waive_reason: null,
  waived_at_version: null,
} as Flag;

const t: ResolveQueueT = (key) => key;
const ctx = (baselines: unknown[]) => ({
  spine: { baselines, assumptions: [], addendum: [], screens: [] } as unknown as Spine,
  flags: [guidanceFlag],
  locale: "vi" as const,
  t,
  sectionName: () => "2.1 Actors",
  editedGroups: new Set<string>(),
});
const item = { key: "flag_yellow_group:guidance:B0042", kind: "flag_yellow_group" as const, blocking: false, owner_step: "C-1", section_id: "fixed:2.1", entity_path: null, dependents: 0, refs: { flag_ids: ["FL7"] } };

describe("cờ đoạn nghi chữ hướng dẫn của mẫu trong hàng việc chờ quyết", () => {
  it("thẻ có đúng hai lựa chọn Xoá đoạn này / Giữ nguyên, không ô lý do, cả ở chế độ 1", () => {
    for (const mode1 of [false, true]) {
      const view = buildItemView(item, { ...ctx([]), mode1 })!;
      expect(view.choices.map((c) => [c.id, c.input])).toEqual([
        ["removeGuidance", "none"],
        ["keepGuidance", "none"],
      ]);
      expect(view.flagIds).toEqual(["FL7"]);
      expect(view.flagList).toEqual([]);
      expect(view.question).toBe("guidance.question");
      expect(view.detail).toBeNull();
      // Chỉ trích đoạn văn, không lặp câu cờ
      expect(view.quoteLines).toEqual(["[Describe the actors]"]);
    }
  });

  it("đã có bản gốc ⇒ gợi ý của nút Xoá nói là thay đổi hệ thống Lead thấy trong gói duyệt", () => {
    const view = buildItemView(item, ctx([{ id: "BL1" }]))!;
    expect(view.choices.map((c) => c.hint ?? c.id)).toEqual(["removeGuidanceAfterBaseline", "keepGuidance"]);
    expect(view.detail).toBeNull();
  });

  it("bấm Xoá đoạn này / Giữ nguyên gọi đúng handler với id cờ", async () => {
    const h = makeHandlers();
    const target = { kind: "flag_yellow_group" as const, entityId: "FL7", flagIds: ["FL7"], prefill: "" };
    expect(await executeChoice(target, "removeGuidance", "", h)).toEqual({ status: "done" });
    expect(h.removeGuidance).toHaveBeenCalledWith("FL7");
    expect(await executeChoice(target, "keepGuidance", "", h)).toEqual({ status: "done" });
    expect(h.keepGuidance).toHaveBeenCalledWith("FL7");
  });

  it("BE từ chối xoá (vd ô bảng) ⇒ failed kèm lời của BE, thẻ ở lại", async () => {
    const h = makeHandlers();
    h.removeGuidance.mockRejectedValue(new Error("Không xoá được ô bảng"));
    const outcome = await executeChoice({ kind: "flag_yellow_group", entityId: "FL7", flagIds: ["FL7"], prefill: "" }, "removeGuidance", "", h);
    expect(outcome.status).toBe("failed");
  });
});
