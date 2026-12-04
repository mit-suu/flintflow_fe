import { describe, expect, it } from "vitest";
import type { Flag } from "@/types/spine";
import { openTemplateEmpty, templateEmptyLabel } from "./missing-flags";

describe("templateEmptyLabel", () => {
  it("lấy heading của mẫu trong câu cờ", () => {
    expect(templateEmptyLabel({ message: 'Mục "4.2.4 …" của mẫu chưa có nội dung' })).toBe("4.2.4 …");
  });

  it("câu cờ không có heading trong ngoặc ⇒ null (để tra theo section_id)", () => {
    expect(templateEmptyLabel({ message: "Mục 2.1 Actors của mẫu chưa có nội dung" })).toBeNull();
    expect(templateEmptyLabel({ message: "" })).toBeNull();
  });
});

const flag = (id: string, over: Partial<Flag> = {}): Flag => ({
  id,
  rule_id: "template_section_empty",
  level: "red",
  section_id: "custom:x",
  message: "m",
  remediation_step: "",
  opened_at_version: 1,
  resolved_at: null,
  waived_by_user: false,
  waive_reason: null,
  waived_at_version: null,
  ...over,
});

describe("openTemplateEmpty", () => {
  it("chỉ cờ đỏ mục của mẫu còn trống đang mở", () => {
    const flags = [flag("f1"), flag("f2", { resolved_at: "2026-12-01T00:00:00.000Z" }), flag("f3", { rule_id: "dead_reference" }), flag("f4", { level: "yellow" })];
    expect(openTemplateEmpty(flags).map((f) => f.id)).toEqual(["f1"]);
  });
});
