import { CONTENT_SLOTS } from "@/lib/constants/content-slots";
import { plainHeading } from "@/lib/constants/fpt-sections";

/** Loại nội dung "không điền gì" (heading giữ lại, phần nội dung để trống). */
export const NOTHING = "unmapped";

export type FillGroupKey = "overview" | "actors" | "screens" | "quality" | "rules" | "other";

export interface FillKind {
  id: string;
  /** Tên loại, đã bỏ số mục chuẩn (dễ lẫn với số mục của mẫu). */
  label: string;
  /** Loại cha khi đây là phần nhỏ (thụt vào dưới cha). */
  parent: string | null;
}

export interface FillGroup {
  key: FillGroupKey;
  kinds: FillKind[];
}

/** Loại chính của từng nhóm, theo thứ tự hiển thị; phần nhỏ (slot) tự xếp ngay dưới loại cha có trong nhóm. */
const HEADS: Record<Exclude<FillGroupKey, "other">, readonly string[]> = {
  overview: ["fixed:1"],
  actors: ["fixed:2.1", "fixed:2.2.1", "fixed:2.2.2"],
  screens: ["fixed:3.1.1", "fixed:3.1.2", "fixed:3.1.3", "fixed:3.1.4", "fixed:3.1.5"],
  quality: ["fixed:4.1", "fixed:4.2.1", "fixed:4.2.2", "fixed:4.2.3", "fixed:4.2.4", "fixed:5.2"],
  rules: ["fixed:5.1", "fixed:5.3", "fixed:5.4"],
};
const ORDER: readonly FillGroupKey[] = ["overview", "actors", "screens", "quality", "rules", "other"];

/** Slot có nhiều cha (vd. Mô hình phân tích) chỉ hiện một lần, dưới cha đầu tiên có mặt. */
const parentOf = (slotId: string, placed: ReadonlySet<string>): string | null =>
  CONTENT_SLOTS.find((s) => s.id === slotId)?.parents.find((p) => placed.has(p)) ?? null;

/**
 * Gom danh mục loại nội dung (`useSectionOptions()`: `unmapped` + mục chuẩn + slot) vào 6 nhóm của modal. Loại không thuộc nhóm nào
 * (Record of Changes, slot không có cha, heading nhóm…) vào "Khác"; "Không điền gì" luôn ở cuối nhóm Khác.
 */
export const fillGroups = (options: readonly { id: string; label: string }[], nothingLabel: string): FillGroup[] => {
  const labelOf = new Map(options.map((o) => [o.id, o.id === NOTHING ? nothingLabel : plainHeading(o.label)]));
  const heads = new Set(Object.values(HEADS).flat().filter((id) => labelOf.has(id)));
  const used = new Set<string>();
  const kind = (id: string, parent: string | null): FillKind => {
    used.add(id);
    return { id, label: labelOf.get(id) ?? id, parent };
  };
  const children = (head: string) =>
    options.filter((o) => !used.has(o.id) && o.id.startsWith("slot:") && parentOf(o.id, heads) === head).map((o) => kind(o.id, head));

  const groups = new Map<FillGroupKey, FillKind[]>();
  for (const key of ORDER) {
    if (key === "other") continue;
    groups.set(key, HEADS[key].filter((id) => labelOf.has(id)).flatMap((id) => [kind(id, null), ...children(id)]));
  }
  const rest = options.filter((o) => !used.has(o.id) && o.id !== NOTHING).map((o) => kind(o.id, null));
  groups.set("other", labelOf.has(NOTHING) ? [...rest, kind(NOTHING, null)] : rest);
  return ORDER.map((key) => ({ key, kinds: groups.get(key) ?? [] })).filter((g) => g.kinds.length);
};

/** Tên loại cha của một loại (để ghi "một phần của …"), `null` nếu là loại chính. */
export const parentLabel = (groups: readonly FillGroup[], id: string): string | null => {
  const all = groups.flatMap((g) => g.kinds);
  const parent = all.find((k) => k.id === id)?.parent;
  return parent ? (all.find((k) => k.id === parent)?.label ?? null) : null;
};
