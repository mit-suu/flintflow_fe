import { describe, expect, it, vi } from "vitest";
import type { ConflictItem, Migration } from "@/types/template-migration";
import { emptyGroups, migrationFixture, placeableFixture } from "./migration-fixture.test-helper";
import {
  aiRequests,
  approveFillEdits,
  approveRequests,
  binItems,
  buildCards,
  buildDoc,
  buildFills,
  buildTables,
  dropOf,
  fillsEditable,
  mergeRequests,
  revertRequests,
  runRequests,
  splitNumber,
  tablePreview,
  templateStyleVars,
  type SourceCardModel,
} from "./review-model";

const card = (m: Migration, oldKey: string): SourceCardModel => buildCards(m).find((c) => c.oldKey === oldKey)!;

const tableConflict = (over: Partial<ConflictItem> = {}): ConflictItem => ({
  id: "c:record_of_changes:o0",
  kind: "record_of_changes",
  old_key: "o0",
  new_key: "n0",
  candidate_keys: [],
  old_columns: [["Version", "Date", "Description"]],
  new_columns: [["Version", "Date", "Author", "Change details"]],
  choices: ["map_by_header", "keep_old_table", "ai_resolve"],
  ai_choices: ["ai_resolve"],
  decision_required: true,
  suggested: "map_by_header",
  confidence: "high",
  ...over,
});

/** Mục cũ "Tổng quan" bị tách sang n1 + n2 (pair với n1), có AI chia lại. */
const splitFixture = (): Migration => {
  const base = placeableFixture();
  return {
    ...base,
    undecided: ["c:split_section:o2"],
    pairing: { ...base.pairing, split: [{ old_key: "o2", new_keys: ["n1", "n2"] }] },
    groups: {
      ...base.groups,
      conflict: [
        { id: "c:split_section:o2", kind: "split_section", old_key: "o2", new_key: "n2", candidate_keys: ["n2", "n1"], old_columns: [], new_columns: [], choices: ["to:n2", "to:n1", "distribute", "ai_resolve"], ai_choices: ["ai_resolve"], decision_required: true, suggested: "to:n2", confidence: "guess" },
      ],
    },
  };
};

describe("review-model — thẻ trái", () => {
  it("mỗi mục cũ một thẻ: vàng = dòng trong undecided, đỏ = giữ riêng vì không có chỗ, còn lại ổn; follower đi theo cha", () => {
    const m = migrationFixture();
    const cards = buildCards(m);
    expect(cards.map((c) => [c.oldKey, c.status, c.group])).toEqual([
      ["o0", "ok", "matched"],
      ["o1", "guess", "extra"],
    ]);
    expect(card(m, "o1").place).toEqual({ kind: "heading", key: "n1" });

    const none = migrationFixture({
      undecided: [],
      groups: emptyGroups({ extra: [{ ...m.groups.extra[0], suggested: "keep_custom", suggested_reason: "no_place", confidence: "high" }] }),
      pairing: { ...m.pairing, followers: [{ old_key: "o0", kind: "element", parent_old_key: "o1" }] },
    });
    const cardsNone = buildCards(none);
    expect(cardsNone.map((c) => c.oldKey)).toEqual(["o1"]);
    expect(cardsNone[0]).toMatchObject({ status: "none", place: { kind: "bin", bin: "keep_custom" }, followers: 1 });
    // BA đã chọn giữ riêng ⇒ không còn đỏ
    expect(buildCards({ ...none, decisions: [{ id: "e:o1", choice: "keep_custom" }] })[0].status).toBe("ok");
  });

  it("mục bị tách: đặt vào mọi mục đích khi chia, có hành động AI chia lại; đã chọn AI ⇒ không còn hành động", () => {
    const m = splitFixture();
    expect(card(m, "o2")).toMatchObject({ status: "guess", group: "conflict", place: { kind: "heading", key: "n2" }, ai: { choice: "ai_resolve", kind: "split" } });
    const ai = { ...m, decisions: [{ id: "c:split_section:o2", choice: "ai_resolve" }] };
    expect(card(ai, "o2")).toMatchObject({ place: { kind: "split", keys: ["n2", "n1"] }, ai: null, aiChosen: true });
    const doc = buildDoc(ai, buildCards(ai));
    expect(doc.find((n) => n.key === "n1")!.items.map((i) => [i.card.oldKey, i.note])).toEqual([["o2", "ai"]]);
  });

  it("thẻ thừa có lựa chọn AI: lấy mục BE chấm cao nhất trong ai_choices", () => {
    const base = placeableFixture();
    const m = { ...base, groups: { ...base.groups, extra: [{ ...base.groups.extra[0], ai_choices: ["move_to:n3", "move_to:n2"], targets: [{ new_key: "n2", score: 0.7, why: ["title" as const] }], suggested: "keep_custom" }] } };
    expect(card(m, "o1").ai).toEqual({ choice: "move_to:n2", kind: "move", target: "n2" });
  });

  it("mục trống (data_size 0) không có nút AI chuyển: không có chữ để chuyển", () => {
    const base = placeableFixture();
    const m = { ...base, groups: { ...base.groups, extra: [{ ...base.groups.extra[0], ai_choices: ["move_to:n2"], data_size: 0, suggested: "drop_from_print" }] } };
    expect(card(m, "o1").ai).toBeNull();
  });
});

describe("review-model — cột phải", () => {
  it("heading theo thứ tự + cấp, số tách khỏi tên; mục cần viết chỉ khi BE báo và chưa có gì đặt vào; heading ví dụ khoá", () => {
    const base = placeableFixture();
    const m = { ...base, pairing: { ...base.pairing, ignored_new: ["n3"] } };
    const doc = buildDoc(m, buildCards(m));
    expect(doc.map((n) => [n.number, n.title, n.level, n.locked, n.needsContent])).toEqual([
      ["1", "Giới thiệu", 1, null, false],
      ["1.1", "Mục đích", 2, null, true],
      ["1.2", "Phạm vi", 2, null, false],
      ["3.4", "Tuân thủ", 1, "example", false],
    ]);
    expect(doc[2].items.map((i) => i.card.oldKey)).toEqual(["o1", "o2"]);
    expect(splitNumber("IV. Phụ lục")).toEqual({ number: "IV", title: "Phụ lục" });
    expect(binItems(buildCards(m), "keep_custom")).toEqual([]);
  });
});

describe("review-model — dropOf", () => {
  it("thẻ thừa: move_to nếu có; mục trống ⇒ ghép cặp; mục đã có chủ không có move_to ⇒ từ chối; thùng ⇒ quyết định", () => {
    const m = migrationFixture();
    const extra = card(m, "o1");
    expect(dropOf(m, extra, "n2")).toEqual({ ok: true, request: { kind: "pair", pair: { old_key: "o1", new_key: "n2" } } });
    expect(dropOf(m, extra, "n0")).toEqual({ ok: false, reason: "taken" });
    expect(dropOf(m, extra, "drop_from_print")).toEqual({ ok: true, request: { kind: "decision", decision: { id: "e:o1", choice: "drop_from_print" } } });
    expect(dropOf(m, extra, "n1")).toEqual({ ok: false, reason: "same" });
    expect(dropOf({ ...m, pairing: { ...m.pairing, ignored_new: ["n2"] } }, extra, "n2")).toEqual({ ok: false, reason: "example" });
    expect(dropOf({ ...m, pairing: { ...m.pairing, children: ["n2"] } }, extra, "n2")).toEqual({ ok: false, reason: "merged" });
  });

  it("thẻ đã khớp: mục trống ⇒ ghép lại; mục có chủ ⇒ bỏ ghép rồi chuyển vào; thùng ⇒ bỏ ghép rồi quyết định", () => {
    const m = placeableFixture();
    const matched = card(m, "o0");
    expect(dropOf(m, matched, "n1")).toEqual({ ok: true, request: { kind: "pair", pair: { old_key: "o0", new_key: "n1" } } });
    expect(dropOf(m, matched, "n2")).toEqual({ ok: true, request: { kind: "unpair_then", oldKey: "o0", choice: "move_to:n2" } });
    expect(dropOf(m, matched, "keep_custom")).toEqual({ ok: true, request: { kind: "unpair_then", oldKey: "o0", choice: "keep_custom" } });
  });

  it("thẻ mục bị tách ⇒ to:k; conflict placement thả về mục ghép ⇒ keep_pair", () => {
    const m = splitFixture();
    expect(dropOf(m, card(m, "o2"), "n1")).toEqual({ ok: true, request: { kind: "decision", decision: { id: "c:split_section:o2", choice: "to:n1" } } });
    const base = placeableFixture();
    const placement = {
      ...base,
      groups: {
        ...base.groups,
        conflict: [{ id: "c:placement:o0", kind: "placement" as const, old_key: "o0", new_key: "n3", candidate_keys: [], old_columns: [], new_columns: [], choices: ["keep_pair", "move_to:n1", "keep_custom"], ai_choices: [], decision_required: true as const, suggested: "move_to:n1" }],
      },
    };
    expect(dropOf(placement, card(placement, "o0"), "n3")).toEqual({ ok: true, request: { kind: "decision", decision: { id: "c:placement:o0", choice: "keep_pair" } } });
  });

  it("nút × / kéo về cột mục cũ: chỉ thẻ đã đổi chỗ (placement_changed) được trả về gợi ý ban đầu", () => {
    const m = migrationFixture({ placement_changed: ["o1"] });
    expect(revertRequests(m, [card(m, "o0"), card(m, "o1")])).toEqual([{ kind: "revert", oldKey: "o1" }]);
    // BE cũ chưa trả placement_changed ⇒ không thẻ nào trả về được
    const old = migrationFixture();
    expect(revertRequests(old, buildCards(old))).toEqual([]);
  });
});

describe("review-model — hàng loạt", () => {
  it("duyệt N thẻ ⇒ N quyết định theo gợi ý trong một lô; AI chỉ đếm thẻ AI làm được; pairs đứng trước", () => {
    const m = splitFixture();
    const cards = buildCards(m);
    expect(approveRequests(cards)).toEqual([{ kind: "decision", decision: { id: "c:split_section:o2", choice: "to:n2" } }]);
    expect(aiRequests(cards)).toEqual([{ kind: "decision", decision: { id: "c:split_section:o2", choice: "ai_resolve" } }]);
    const merged = mergeRequests([
      { kind: "decision", decision: { id: "a", choice: "x" } },
      { kind: "pair", pair: { old_key: "o1", new_key: "n1" } },
      { kind: "unpair_then", oldKey: "o0", choice: "keep_custom" },
      { kind: "decision", decision: { id: "b", choice: "y" } },
      { kind: "revert", oldKey: "o2" },
    ]);
    expect(merged).toEqual({
      reverts: ["o2"],
      pairs: [
        { old_key: "o1", new_key: "n1" },
        { old_key: "o0", new_key: null },
      ],
      decisions: [
        { id: "a", choice: "x" },
        { id: "b", choice: "y" },
      ],
      followUps: [{ oldKey: "o0", choice: "keep_custom" }],
    });
  });

  it("runRequests: pairs ⇒ decisions gồm cả quyết định trên dòng thừa BE trả sau khi bỏ ghép; pairs lỗi ⇒ dừng", async () => {
    const m = placeableFixture();
    const afterUnpair = migrationFixture({ groups: emptyGroups({ extra: [{ id: "e:o0", old_key: "o0", heading_text: "Yêu cầu khác", section_id: "fixed:5.4", follower_keys: [], choices: ["keep_custom", "drop_from_print"], ai_choices: [], decision_required: true }] }) });
    const editPairs = vi.fn(async () => afterUnpair);
    const decide = vi.fn(async () => afterUnpair);
    const revertPlacements = vi.fn(async () => m);
    await runRequests([{ kind: "unpair_then", oldKey: "o0", choice: "keep_custom" }], { editPairs, decide, revertPlacements }, m);
    expect(revertPlacements).not.toHaveBeenCalled();
    expect(editPairs).toHaveBeenCalledWith([{ old_key: "o0", new_key: null }]);
    expect(decide).toHaveBeenCalledWith({ decisions: [{ id: "e:o0", choice: "keep_custom" }] });

    const failing = vi.fn(async () => null);
    const decide2 = vi.fn();
    expect(await runRequests([{ kind: "pair", pair: { old_key: "o1", new_key: "n1" } }, { kind: "decision", decision: { id: "a", choice: "b" } }], { editPairs: failing, decide: decide2, revertPlacements }, m)).toBeNull();
    expect(decide2).not.toHaveBeenCalled();
  });

  it("runRequests: trả về gửi trước, lỗi ⇒ dừng không gửi ghép / quyết định", async () => {
    const m = placeableFixture();
    const calls: string[] = [];
    const api = { editPairs: vi.fn(async () => (calls.push("pairs"), m)), decide: vi.fn(async () => (calls.push("decide"), m)), revertPlacements: vi.fn(async () => (calls.push("revert"), m)) };
    await runRequests([{ kind: "pair", pair: { old_key: "o1", new_key: "n1" } }, { kind: "revert", oldKey: "o0" }, { kind: "revert", oldKey: "o2" }], api, m);
    expect(calls).toEqual(["revert", "pairs"]);
    expect(api.revertPlacements).toHaveBeenCalledWith(["o0", "o2"]);
    const failing = { ...api, revertPlacements: vi.fn(async () => null), editPairs: vi.fn() };
    expect(await runRequests([{ kind: "revert", oldKey: "o0" }, { kind: "pair", pair: { old_key: "o1", new_key: "n1" } }], failing, m)).toBeNull();
    expect(failing.editPairs).not.toHaveBeenCalled();
  });
});

describe("review-model — bảng đổi cột", () => {
  it("dòng bảng + xem trước theo từng cách xếp", () => {
    const m = migrationFixture({ undecided: ["c:record_of_changes:o0"], groups: emptyGroups({ conflict: [tableConflict({ old_columns: [["Version", "Date", "Description", "Owner"]] })] }) });
    const [row] = buildTables(m);
    expect(row).toMatchObject({ title: "Giới thiệu", value: "map_by_header", undecided: true, newColumns: ["Version", "Date", "Author", "Change details"] });
    expect(tablePreview(row, "map_by_header")).toEqual({
      mode: "map",
      cells: [
        { header: "Version", source: "Version" },
        { header: "Date", source: "Date" },
        { header: "Author", source: null },
        { header: "Change details", source: null },
      ],
      lost: ["Description", "Owner"],
    });
    expect(tablePreview(row, "keep_old_table").cells.map((c) => c.header)).toEqual(["Version", "Date", "Description", "Owner"]);
    expect(tablePreview(row, "ai_resolve")).toMatchObject({ mode: "ai", lost: [] });
  });
});

describe("review-model — mục điền", () => {
  it("mục chưa chắc kèm gợi ý; duyệt ⇒ gửi lại đúng loại hiện tại; chỉ sửa được ở mẫu riêng đổi xuôi", () => {
    const base = migrationFixture();
    const m = { ...base, to: { ...base.to, visibility: "project" as const, headings: base.to.headings.map((h) => (h.key === "n2" ? { ...h, alternatives: [{ section_id: "fixed:5.4", score: 0.7, matched_title: "Other Requirements" }] } : h)) } };
    const fills = buildFills(m);
    const uncertain = fills.filter((f) => f.uncertain);
    expect(uncertain.map((f) => [f.key, f.alternatives.length])).toEqual([["n2", 1]]);
    expect(approveFillEdits(uncertain)).toEqual([{ key: "n2", section_id: "unmapped" }]);
    expect(fillsEditable(m)).toBe(true);
    expect(fillsEditable(base)).toBe(false);
    expect(fillsEditable({ ...m, direction: "reverse" })).toBe(false);
  });
});

describe("review-model — style mẫu", () => {
  it("theo style của file mẫu; thiếu ⇒ mặc định", () => {
    const vars = templateStyleVars([{ level: 1, font: "Arial", size_pt: 16, color: "C00000", bold: true, italic: false, caps: false, indent_cm: null }]);
    expect(vars).toMatchObject({ "--tpl-font": expect.stringContaining("Arial"), "--tpl-h1-size": "16pt", "--tpl-h1-color": "#C00000", "--tpl-h1-transform": "none", "--tpl-h1-indent": "0cm", "--tpl-h2-size": "13pt", "--tpl-h3-style": "italic" });
    expect(templateStyleVars(undefined)["--tpl-h1-transform"]).toBe("uppercase");
  });
});
