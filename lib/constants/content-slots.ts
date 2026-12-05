/**
 * Phần nhỏ `slot:*` (FLF-278 trên FLF-335/336) — bản sao danh mục của BE `src/modules/import/content-slots.ts`: heading của
 * mẫu khách nhận **một phần** dữ liệu Spine (mục đích, phạm vi, giả định…) thay vì cả mục FPT. Nhãn ở
 * `messages → common.fptSections.slots.<key>`.
 */
export interface ContentSlot {
  id: `slot:${string}`;
  /** Mục FPT gộp phần này — slot và mục cha không cùng có heading (in hai lần). */
  parents: readonly string[];
}

export const CONTENT_SLOTS: readonly ContentSlot[] = Object.freeze([
  { id: "slot:vision", parents: ["fixed:1"] },
  { id: "slot:goals", parents: ["fixed:1"] },
  { id: "slot:scope", parents: ["fixed:1"] },
  { id: "slot:high_rules", parents: ["fixed:1"] },
  { id: "slot:business_rules", parents: ["fixed:5.1"] },
  { id: "slot:messages", parents: ["fixed:5.3"] },
  { id: "slot:functional_requirements", parents: [] },
  { id: "slot:context", parents: ["fixed:1"] },
  { id: "slot:features", parents: [] },
  { id: "slot:platforms", parents: [] },
  { id: "slot:assumptions", parents: ["fixed:5.4"] },
  { id: "slot:risks", parents: ["fixed:5.4"] },
  { id: "slot:open_questions", parents: ["fixed:5.4"] },
  { id: "slot:security", parents: ["fixed:5.2"] },
  { id: "slot:localization", parents: ["fixed:5.2"] },
  { id: "slot:analysis_models", parents: ["fixed:2.2.1", "fixed:3.1.1", "fixed:3.1.5"] },
  // FLF-365: mục chỉ có ở mẫu IEEE 29148
  { id: "slot:references", parents: [] },
  { id: "slot:apportioning", parents: [] },
  { id: "slot:verification", parents: [] },
  { id: "slot:distribution", parents: [] },
  { id: "slot:constraints", parents: ["fixed:4.2.4"] },
  { id: "slot:standards", parents: ["fixed:5.4"] },
] as const);

/** Ô có dữ liệu riêng: mục cha không in phần này nên cùng có heading vẫn không in hai lần (như BE `OWN_DATA_SLOTS`). */
const OWN_DATA_SLOTS: ReadonlySet<string> = new Set(["slot:constraints"]);

export const isContentSlot = (id: string): boolean => CONTENT_SLOTS.some((s) => s.id === id);
export const slotKey = (id: string): string => id.slice("slot:".length);

/** Cặp (mục cha, slot) cùng được chọn ⇒ nội dung in hai lần (BE từ chối `IMPORT_INVALID_STATE`). */
export const slotOverlaps = (sectionIds: Iterable<string>): [string, string][] => {
  const used = new Set(sectionIds);
  return CONTENT_SLOTS.flatMap((s) => (used.has(s.id) && !OWN_DATA_SLOTS.has(s.id) ? s.parents.filter((p) => used.has(p)).map((p): [string, string] => [p, s.id]) : []));
};

/** Mục in chung dữ liệu với `id` (slot ↔ mục cha), như BE `overlapsOf`; bỏ ô có dữ liệu riêng. */
export const partnersOf = (id: string): string[] => {
  const slot = CONTENT_SLOTS.find((s) => s.id === id);
  if (slot) return OWN_DATA_SLOTS.has(slot.id) ? [] : [...slot.parents];
  return CONTENT_SLOTS.filter((s) => !OWN_DATA_SLOTS.has(s.id) && s.parents.includes(id)).map((s) => s.id);
};

/** `id` không nhận thêm heading được: đã có heading giữ, hoặc mục cha / phần nhỏ của nó đã có (nhận nữa là in hai lần). */
export const isBlockedKind = (taken: ReadonlySet<string>, id: string): boolean => taken.has(id) || partnersOf(id).some((p) => taken.has(p));
