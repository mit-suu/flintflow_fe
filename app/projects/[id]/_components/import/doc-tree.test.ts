import { describe, expect, it } from "vitest";
import { CONTENT_SLOTS } from "@/lib/constants/content-slots";
import { FPT_SECTIONS } from "@/lib/constants/fpt-sections";
import type { HeadingMapEntry, StructurePreview, TemplateProfile } from "@/types/import";
import { buildDocTree, clusterMovePatch, clusterOf, draftCounts, expandClusters, kidsOf, kindsOfBin, undoPatch } from "./doc-tree";

type Heading = NonNullable<StructurePreview["headings"]>[number];
type Section = StructurePreview["sections"][number];

const KINDS = ["unmapped", ...FPT_SECTIONS.filter((s) => !s.group).map((s) => s.id), ...CONTENT_SLOTS.map((s) => s.id)];

const h = (block_id: string, number_label: string, title: string, level: number, section_id: string): Heading => ({ block_id, number_label, title, level, section_id });
const entry = (block_id: string, section_id: string, extra: Partial<HeadingMapEntry> = {}): HeadingMapEntry => ({
  block_id,
  heading_text: block_id,
  section_id,
  confidence: 1,
  detected_by: "style",
  confirmed: true,
  ...extra,
});
const sec = (section_id: string, status: Section["status"], extra: Partial<Section> = {}): Section => ({ section_id, title: section_id, status, order: 0, ...extra });

/** File mẫu đã duyệt với user ngày 03/12: chương 1 Overview, chương 3 có Design Constraints lạ, chương 4 có mục đoán, mục ngoài phạm vi. */
const headings: Heading[] = [
  h("c1", "1", "Product Overview", 1, "fixed:1"),
  h("r1", "1.1", "Goals", 2, "slot:goals"),
  h("r2", "1.2", "Release Scope", 2, "slot:scope"),
  h("r3", "1.3", "What the system does", 2, "slot:functional_requirements"),
  h("r4", "1.4", "High-Level Business Rules", 2, "slot:high_rules"),
  h("r5", "1.5", "External Systems", 2, "custom:CS01"),
  h("c3", "3", "Functional Requirements", 1, "group:3"),
  h("r6", "3.1", "Screens and Functions", 2, "fixed:3.1.2"),
  h("r6a", "3.1.1", "Screen list", 3, "fixed:3.1.1"),
  h("r7", "3.3", "Design Constraints", 2, "custom:CS02"),
  h("c4", "4", "Non-functional Requirements", 1, "group:4"),
  h("r8", "4.2.2", "Reliability", 2, "fixed:4.2.2"),
  h("r9", "4.2.4", "Security", 2, "fixed:4.2.4"),
  h("r10", "4.2.4", "Security (again)", 2, "custom:CS04"),
  h("c6", "6", "Cost estimate", 1, "custom:CS03"),
];
const profile: TemplateProfile = {
  doc_version: "1",
  table_map: [],
  language: "en",
  layout: [],
  heading_map: [
    entry("c1", "fixed:1"),
    entry("r1", "slot:goals"),
    entry("r2", "slot:scope", { auto_confirmed: true, alternatives: [{ section_id: "slot:features", score: 0.6, matched_title: "Product functions overview" }] }),
    entry("r3", "slot:functional_requirements", { auto_confirmed: true, alternatives: [{ section_id: "slot:vision", score: 0.4, matched_title: "Purpose" }, { section_id: "slot:features", score: 0.7, matched_title: "Features" }] }),
    entry("r4", "slot:high_rules"),
    entry("r5", "unmapped", { confirmed: false, alternatives: [{ section_id: "slot:context", score: 0.5, matched_title: "Context" }] }),
    entry("c3", "group:3"),
    entry("r6", "fixed:3.1.2"),
    entry("r6a", "fixed:3.1.1"),
    entry("r7", "unmapped", { confirmed: false }),
    entry("c4", "group:4"),
    entry("r8", "fixed:4.2.2"),
    entry("r9", "fixed:4.2.4", { auto_confirmed: true, alternatives: [{ section_id: "slot:security", score: 0.8, matched_title: "Security" }] }),
    entry("r10", "fixed:4.2.4"),
    entry("c6", "unmapped", { template_section: "x" }),
  ],
};
const preview: StructurePreview = {
  summary: { present: 8, missing: 2, out_of_scope: 1, kind: "written" },
  resolved_mode: 4,
  intent: "free",
  computed_at: "2026-12-03T00:00:00.000Z",
  headings,
  sections: [
    sec("fixed:1", "present", { block_id: "c1", excerpt: "EduTrack lets…" }),
    sec("slot:goals", "present", { block_id: "r1" }),
    sec("slot:scope", "present", { block_id: "r2", uncertain: true }),
    sec("slot:functional_requirements", "present", { block_id: "r3", uncertain: true }),
    sec("slot:high_rules", "present", { block_id: "r4" }),
    sec("custom:CS01", "present", { block_id: "r5" }),
    sec("fixed:3.1.2", "present", { block_id: "r6" }),
    sec("fixed:3.1.1", "missing", { block_id: "r6a" }),
    sec("custom:CS02", "present", { block_id: "r7" }),
    sec("fixed:4.2.2", "present", { block_id: "r8" }),
    sec("fixed:4.2.4", "present", { block_id: "r9", uncertain: true }),
    sec("custom:CS04", "present", { block_id: "r10" }),
    sec("custom:CS03", "out_of_scope", { block_id: "c6" }),
    sec("fixed:3.1.3", "missing", { after_block_id: "r6" }),
    sec("fixed:I", "missing", { after_block_id: null }),
  ],
};
const textSections = [
  { key: "r1", title: "Goals", level: 2, dropped: false },
  { key: "r2", title: "Release Scope", level: 2, dropped: true },
];

const nodes = buildDocTree(profile, preview, textSections);
const byKey = (k: string) => nodes.find((n) => n.key === k)!;

describe("buildDocTree", () => {
  it("giữ thứ tự file, số mục, cấp; chèn mục thêm đúng chương", () => {
    expect(nodes.map((n) => n.key)).toEqual([
      "added:fixed:I",
      "c1", "r1", "r2", "r3", "r4", "r5",
      "c3", "r6", "r6a", "added:fixed:3.1.3", "r7",
      "c4", "r8", "r9", "r10",
      "c6",
    ]);
    // Mục thêm sau 3.1 (và mục con 3.1.1), cùng cấp với 3.1
    expect(byKey("added:fixed:3.1.3")).toMatchObject({ added: true, level: 2, bin: "permissions", blockId: null });
    expect(byKey("added:fixed:I")).toMatchObject({ added: true, level: 1 });
    expect(byKey("r6a")).toMatchObject({ number: "3.1.1", level: 3 });
  });

  it("đủ 4 trạng thái: đoán, không rõ, ổn, ngoài phạm vi; heading nhóm không có nhóm", () => {
    expect(byKey("r2").state).toBe("guess");
    expect(byKey("r5").state).toBe("none");
    expect(byKey("r1").state).toBe("ok");
    expect(byKey("c6").state).toBe("oos");
    // Mục riêng của mẫu (template_section) không phải "không rõ"
    expect(byKey("c3")).toMatchObject({ group: true, bin: null, state: "ok" });
  });

  it("còn trống, có chữ, đã bỏ chữ, trích đoạn chỉ ở heading đầu tiên của mục", () => {
    expect(byKey("r6a").empty).toBe(true);
    expect(byKey("r1")).toMatchObject({ droppable: true, dropped: false });
    expect(byKey("r2")).toMatchObject({ droppable: true, dropped: true });
    expect(byKey("c1").excerpt).toBe("EduTrack lets…");
    // Heading lặp cùng mục 4.2.4 là dòng riêng (mục của bản đồ là custom)
    expect(byKey("r10")).toMatchObject({ mapped: "fixed:4.2.4", state: "ok" });
  });

  it("import cũ không có headings ⇒ cây phẳng theo bản đồ mục, không có số mục", () => {
    const flat = buildDocTree(profile, { ...preview, headings: undefined }, []);
    expect(flat.filter((n) => !n.added).every((n) => n.level === 1 && n.number === "")).toBe(true);
    expect(flat.find((n) => n.key === "c1")).toBeTruthy();
  });

  it("mục người dùng đã chọn Giữ nguyên như trong file (confirmed) ⇒ hết cần phân loại", () => {
    const kept = buildDocTree({ ...profile, heading_map: profile.heading_map.map((e) => (e.block_id === "r5" ? { ...e, confirmed: true } : e)) }, preview, textSections);
    expect(kept.find((n) => n.key === "r5")!.state).toBe("ok");
    expect(byKey("r7").state).toBe("none");
  });

  it("bỏ chữ: mục có nhóm sẽ soạn mới, mục giữ nguyên chỉ còn tiêu đề", () => {
    const dropped = buildDocTree(profile, preview, [...textSections, { key: "r5", title: "External Systems", level: 2, dropped: true }]);
    expect(dropped.find((n) => n.key === "r2")).toMatchObject({ dropped: true, headingOnly: false });
    expect(dropped.find((n) => n.key === "r5")).toMatchObject({ dropped: true, headingOnly: true });
  });

  it("cặp trùng có sẵn (mục FPT + phần nhỏ của chính nó) ⇒ cảnh báo ở cả hai heading", () => {
    // Fixture: c1 nhận fixed:1, r1/r2/r4 nhận phần nhỏ của fixed:1
    expect(["c1", "r1", "r2", "r4"].every((k) => byKey(k).overlap)).toBe(true);
    expect(byKey("r3").overlap).toBe(false);
    const clean = buildDocTree({ ...profile, heading_map: profile.heading_map.map((e) => (e.block_id === "c1" ? { ...e, section_id: "unmapped" } : e)) }, preview, textSections);
    expect(clean.some((n) => n.overlap)).toBe(false);
  });

  it("không có preview ⇒ rỗng", () => {
    expect(buildDocTree(profile, null)).toEqual([]);
  });
});

describe("cụm", () => {
  it("mục con tới heading cùng cấp kế tiếp, chương lồng hai cấp", () => {
    expect(kidsOf(nodes, "c3").map((n) => n.key)).toEqual(["r6", "r6a", "added:fixed:3.1.3", "r7"]);
    expect(kidsOf(nodes, "r6").map((n) => n.key)).toEqual(["r6a"]);
    // Mục thêm không tích / kéo được
    expect(clusterOf(nodes, "c3")).toEqual(["c3", "r6", "r6a", "r7"]);
    expect(expandClusters(nodes, ["r6", "c4"])).toEqual(["r6", "r6a", "c4", "r8", "r9", "r10"]);
  });

  it("đếm câu header: còn trống + bỏ chữ + mục thêm", () => {
    expect(draftCounts(nodes)).toEqual({ empty: 1, dropped: 1, added: 2, total: 4 });
    // Mục giữ nguyên bỏ chữ chỉ còn tiêu đề ⇒ không tính là mục sẽ soạn
    const withHeadingOnly = buildDocTree(profile, preview, [...textSections, { key: "r5", title: "External Systems", level: 2, dropped: true }]);
    expect(draftCounts(withHeadingOnly).dropped).toBe(1);
  });

  it("Bỏ chữ ở tiêu đề không có mục trong cấu trúc đích (Record of Changes) ⇒ không thành mục soạn mới, tổng khớp số mục", () => {
    const rocPreview: StructurePreview = {
      ...preview,
      headings: [h("roc", "I", "Lịch sử thay đổi", 1, "fixed:I"), ...headings],
      sections: preview.sections.filter((s) => s.section_id !== "fixed:I"),
    };
    const rocProfile: TemplateProfile = { ...profile, heading_map: [entry("roc", "fixed:I"), ...profile.heading_map] };
    const roc = buildDocTree(rocProfile, rocPreview, [...textSections, { key: "roc", title: "Lịch sử thay đổi", level: 1, dropped: true }]);
    expect(roc.find((n) => n.key === "roc")).toMatchObject({ dropped: true, empty: false, present: false });
    expect(draftCounts(roc).dropped).toBe(1);
  });
});

describe("clusterMovePatch - 3 ví dụ đã duyệt 03/12", () => {
  it("chương 1 vào Overview: mỗi mục một loại riêng; mục đã ở sẵn không gửi; phần nhỏ của fixed:1 bị chặn vì chương đã giữ fixed:1", () => {
    const kinds = kindsOfBin("overview", KINDS);
    const res = clusterMovePatch(nodes, clusterOf(nodes, "c1"), { bin: "overview", kinds: [...kinds, ...kindsOfBin("rules", KINDS), ...kindsOfBin("functions", KINDS)] }, { key: "c1", kind: "fixed:1" });
    // c1 đã mang fixed:1, r1 đã mang slot:goals trong Overview ⇒ để nguyên, không gửi lại
    expect(res.already.map((n) => n.key)).toEqual(["c1", "r1"]);
    // slot:high_rules / slot:context là phần nhỏ của fixed:1 (c1 giữ) ⇒ nhận nữa là in hai lần ⇒ ở lại, nêu tên tiêu đề đang giữ
    expect(res.stayed.map((n) => n.key)).toEqual(["r4", "r5"]);
    expect(res.blockedBy).toEqual({ r4: "Product Overview", r5: "Product Overview" });
    // r2: slot:scope cũng bị fixed:1 chặn ⇒ lấy gợi ý kế tiếp còn trống
    expect(res.patch).toEqual([
      { block_id: "r2", section_id: "slot:features" },
      { block_id: "r3", section_id: "slot:functional_requirements" },
    ]);
  });

  it("chương 3 vào Functions: Design Constraints ở lại", () => {
    const kinds = [...kindsOfBin("functions", KINDS), ...kindsOfBin("screens", KINDS)];
    const res = clusterMovePatch(nodes, clusterOf(nodes, "c3"), { bin: "functions", kinds });
    expect(res.stayed.map((n) => n.key)).toEqual(["r7"]);
    expect(res.patch).toEqual([
      { block_id: "r6", section_id: "fixed:3.1.2" },
      { block_id: "r6a", section_id: "fixed:3.1.1" },
    ]);
  });

  it("chương 4 vào Non-functional: mục đoán giữ loại (gửi lại để chuyển trắng); tiêu đề lặp không lấy loại tiêu đề khác vừa giữ", () => {
    const res = clusterMovePatch(nodes, clusterOf(nodes, "c4"), { bin: "nfr", kinds: kindsOfBin("nfr", KINDS) });
    expect(res.already.map((n) => n.key)).toEqual(["r8"]);
    // r10 "Security (again)" chỉ hợp fixed:4.2.4 mà r9 vừa nhận ⇒ một loại một tiêu đề ⇒ ở lại
    expect(res.stayed.map((n) => n.key)).toEqual(["r10"]);
    expect(res.blockedBy).toEqual({ r10: "Security" });
    expect(res.patch).toEqual([{ block_id: "r9", section_id: "fixed:4.2.4" }]);
    expect(res.patch.some((p) => p.block_id === "c4")).toBe(false);
  });

  it("Ngoài phạm vi / Giữ nguyên áp cho mọi dòng; dòng ngoài phạm vi kéo về thì vào lại phạm vi", () => {
    expect(clusterMovePatch(nodes, ["r1", "r2"], "oos").patch).toEqual([
      { block_id: "r1", scope: "out_of_scope" },
      { block_id: "r2", scope: "out_of_scope" },
    ]);
    expect(clusterMovePatch(nodes, ["c6"], "unmapped").patch).toEqual([{ block_id: "c6", section_id: "unmapped", scope: "in_scope" }]);
  });

  it("Hoàn tác trả loại cũ", () => {
    const res = clusterMovePatch(nodes, ["r5", "c6"], "oos");
    expect(undoPatch(res.moved)).toEqual([
      { block_id: "r5", section_id: "unmapped", scope: "auto" },
      { block_id: "c6", section_id: "unmapped", scope: "out_of_scope" },
    ]);
  });

  it("kindsOfBin bỏ unmapped và heading nhóm, loại đầu là loại chuẩn", () => {
    expect(kindsOfBin("overview", KINDS)[0]).toBe("fixed:1");
    expect(kindsOfBin("nfr", KINDS)).toContain("slot:constraints");
    expect(kindsOfBin("overview", KINDS)).not.toContain("unmapped");
  });
});
