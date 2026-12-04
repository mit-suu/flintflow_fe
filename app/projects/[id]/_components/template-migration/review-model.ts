/**
 * Mô hình của bước "Xem lại thay đổi" (3 tab) đọc từ `Migration` của BE, và ánh xạ mỗi thao tác của người dùng sang đúng lời gọi API
 * đang có (`PATCH …/pairs`, `…/decisions`, `…/mapping`). Thuần (không React): component chỉ vẽ và gọi. Trạng thái chặn Tiếp tục là
 * `migration.undecided` của BE, FE không tự tính.
 */
import { DROP_FROM_PRINT_CHOICE, type ConflictItem, type ExtraItem, type HeadingAlternative, type HeadingStyle, type MappingEdit, type Migration, type MigrationDecision, type PairEdit } from "@/types/template-migration";

export type Bin = "keep_custom" | "drop_from_print";
export const BINS: readonly Bin[] = ["keep_custom", DROP_FROM_PRINT_CHOICE];
const isBin = (v: string): v is Bin => (BINS as readonly string[]).includes(v);

/** `guess`: gợi ý chưa chắc (dòng trong `undecided`). `none`: chưa có chỗ (đang giữ riêng / không in vì không mục nào hợp). */
export type CardStatus = "guess" | "none" | "ok";

export type CardPlace = { kind: "heading"; key: string } | { kind: "split"; keys: string[] } | { kind: "bin"; bin: Bin } | { kind: "unplaced" };

/** Hành động AI của một thẻ: chia lại mục bị tách, hoặc chuyển chữ vào mục hợp nhất (tính credit lúc áp dụng). */
export interface CardAi {
  choice: string;
  kind: "split" | "move";
  target: string | null;
}

export interface SourceCardModel {
  oldKey: string;
  number: string;
  title: string;
  status: CardStatus;
  group: "matched" | "extra" | "conflict";
  /** Dòng quyết định của BE (thừa / conflict không phải bảng); thẻ đã khớp ⇒ `null`. */
  item: ExtraItem | ConflictItem | null;
  /** Lựa chọn đang hiệu lực: quyết định của BA, không có thì gợi ý của BE. */
  choice: string | null;
  place: CardPlace;
  followers: number;
  /** Hành động AI còn làm được (chưa chọn). */
  ai: CardAi | null;
  /** Đang để AI xử lý. */
  aiChosen: boolean;
}

export interface PlacedItem {
  card: SourceCardModel;
  /** `ai`: AI chia / chuyển lúc áp dụng; `split`: một phần của mục bị tách. */
  note: "ai" | "split" | null;
}

export interface DocNode {
  key: string;
  number: string;
  title: string;
  level: number;
  /** `example`: heading ví dụ của mẫu; `merged`: heading con gộp vào mục cha — đều không nhận thả. */
  locked: "example" | "merged" | null;
  items: PlacedItem[];
  /** Mục còn trống, cần viết sau khi áp dụng (BE `needs_content`). */
  needsContent: boolean;
}

// ─── chữ ──────────────────────────────────────────────────────────

const TYPED_NUMBER = /^\s*((?:(?:\d{1,2}\.)*\d{1,2}|[IVX]{1,4})\.?)\s+(?=\S)/;

/** "2.1 Actors" ⇒ { number: "2.1", title: "Actors" }; không có số ⇒ number rỗng. */
export const splitNumber = (text: string): { number: string; title: string } => {
  const m = TYPED_NUMBER.exec(text);
  if (!m) return { number: "", title: text.trim() };
  return { number: m[1].replace(/\.$/, ""), title: text.slice(m[0].length).trim() };
};

/** Bỏ dấu, chữ thường: tìm gõ không dấu vẫn khớp. */
export const fold = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim();

// ─── tab Ghép mục ─────────────────────────────────────────────────

const TABLE_KINDS = new Set(["table_columns", "record_of_changes"]);
const isTableConflict = (c: ConflictItem): boolean => TABLE_KINDS.has(c.kind);
const NO_PLACE_REASONS = new Set(["no_place", "kept_for_data"]);

const decisionOf = (m: Migration, id: string): string | undefined => m.decisions.find((d) => d.id === id)?.choice;
const targetKeyOf = (choice: string | null): string | null => (choice && /^(move_to|to):/.test(choice) ? choice.slice(choice.indexOf(":") + 1) : null);

const aiOf = (item: ExtraItem | ConflictItem, group: "extra" | "conflict", choice: string | null): CardAi | null => {
  if (group === "conflict" && (item as ConflictItem).kind === "split_section") {
    return item.choices.includes("ai_resolve") && choice !== "ai_resolve" ? { choice: "ai_resolve", kind: "split", target: null } : null;
  }
  // Mục trống: không có chữ để AI chuyển (lần đổi mẫu mở từ trước khi BE bỏ lựa chọn AI cho mục trống)
  if (!item.ai_choices.length || item.data_size === 0) return null;
  // Mục hợp nhất BE chấm cao nhất (là lựa chọn AI) đi trước; không có thì lựa chọn AI đầu tiên
  const hinted = (item.targets ?? []).map((t) => `move_to:${t.new_key}`).find((c) => item.ai_choices.includes(c));
  const pick = hinted ?? item.ai_choices[0];
  if (pick === choice) return null;
  return { choice: pick, kind: pick === "ai_resolve" ? "split" : "move", target: targetKeyOf(pick) };
};

const placeOf = (choice: string | null, fallbackKey: string | null, conflict: ConflictItem | null): CardPlace => {
  if (choice && isBin(choice)) return { kind: "bin", bin: choice };
  const key = targetKeyOf(choice);
  if (key) return { kind: "heading", key };
  if (choice === "keep_pair" && conflict?.new_key) return { kind: "heading", key: conflict.new_key };
  if ((choice === "distribute" || choice === "ai_resolve") && conflict?.kind === "split_section") return { kind: "split", keys: conflict.candidate_keys };
  return fallbackKey ? { kind: "heading", key: fallbackKey } : { kind: "unplaced" };
};

/** Thẻ trái: mỗi mục cũ cấp cao nhất một thẻ (phần tử / phần nối đi theo mục cha), theo thứ tự tài liệu cũ. */
export const buildCards = (m: Migration): SourceCardModel[] => {
  const followerKeys = new Set(m.pairing.followers.map((f) => f.old_key));
  const undecided = new Set(m.undecided);
  const out: SourceCardModel[] = [];
  for (const h of m.from.headings) {
    if (followerKeys.has(h.key) || !h.heading_text.trim()) continue;
    const extra = m.groups.extra.find((e) => e.old_key === h.key) ?? null;
    const conflict = m.groups.conflict.find((c) => c.old_key === h.key && !isTableConflict(c)) ?? null;
    const pair = m.pairing.pairs.find((p) => p.old_key === h.key);
    const item = extra ?? conflict;
    if (!item && !pair?.new_key) continue;
    const group = extra ? "extra" : conflict ? "conflict" : "matched";
    const decided = item ? decisionOf(m, item.id) : undefined;
    const choice = item ? (decided ?? item.suggested ?? null) : null;
    const status: CardStatus = item && undecided.has(item.id) ? "guess" : extra && decided === undefined && NO_PLACE_REASONS.has(extra.suggested_reason ?? "") ? "none" : "ok";
    const { number, title } = splitNumber(h.heading_text);
    out.push({
      oldKey: h.key,
      number,
      title,
      status,
      group,
      item,
      choice,
      place: placeOf(choice, pair?.new_key ?? null, conflict),
      followers: m.pairing.followers.filter((f) => f.parent_old_key === h.key).length,
      ai: item ? aiOf(item, group as "extra" | "conflict", choice) : null,
      aiChosen: !!item && !!choice && (choice === "ai_resolve" || item.ai_choices.includes(choice)),
    });
  }
  return out;
};

/** Cột phải: heading của mẫu mới theo thứ tự + cấp, dưới mỗi heading là các thẻ đang nằm ở đó. */
export const buildDoc = (m: Migration, cards: readonly SourceCardModel[]): DocNode[] => {
  const ignored = new Set(m.pairing.ignored_new);
  const children = new Set(m.pairing.children ?? []);
  return m.to.headings.map((h) => {
    const items: PlacedItem[] = [];
    for (const card of cards) {
      if (card.place.kind === "heading" && card.place.key === h.key) items.push({ card, note: card.aiChosen ? "ai" : null });
      if (card.place.kind === "split" && card.place.keys.includes(h.key)) items.push({ card, note: card.aiChosen ? "ai" : "split" });
    }
    const missing = m.groups.missing.find((x) => x.new_key === h.key);
    const { number, title } = splitNumber(h.heading_text);
    return {
      key: h.key,
      number,
      title,
      level: h.level ?? 1,
      locked: ignored.has(h.key) ? "example" : children.has(h.key) ? "merged" : null,
      items,
      needsContent: !!missing && missing.needs_content && !missing.filled_from_spine && items.length === 0,
    };
  });
};

export const binItems = (cards: readonly SourceCardModel[], bin: Bin): SourceCardModel[] => cards.filter((c) => c.place.kind === "bin" && c.place.bin === bin);

// ─── thao tác ⇒ request ───────────────────────────────────────────

/**
 * Một thao tác của người dùng. `unpair_then`: thẻ đã khớp chưa có lựa chọn này ⇒ bỏ ghép trước (BE biến nó thành dòng thừa), rồi gửi
 * quyết định trên dòng thừa BE trả về (`choice` = null: chỉ bỏ ghép, BE tự chọn chỗ mặc định).
 */
export type ReviewRequest =
  | { kind: "decision"; decision: MigrationDecision }
  | { kind: "pair"; pair: PairEdit }
  | { kind: "unpair_then"; oldKey: string; choice: string | null }
  /** Trả mục cũ về chỗ hệ thống gợi ý ban đầu (× trên chip / kéo về cột mục cũ). */
  | { kind: "revert"; oldKey: string };

export type DropReason = "example" | "merged" | "taken" | "same" | "not_allowed";
export type DropResult = { ok: true; request: ReviewRequest } | { ok: false; reason: DropReason };

/** Mục của mẫu mới đã có chủ (cặp, mục bị tách), heading ví dụ, heading con gộp vào cha — không ghép thêm được. */
const takenKeys = (m: Migration): Set<string> => {
  const taken = new Set([...m.pairing.ignored_new, ...(m.pairing.children ?? []), ...m.pairing.split.flatMap((s) => s.new_keys)]);
  for (const p of m.pairing.pairs) if (p.new_key) taken.add(p.new_key);
  return taken;
};

const isHere = (card: SourceCardModel, target: string): boolean =>
  (card.place.kind === "heading" && card.place.key === target) || (card.place.kind === "bin" && card.place.bin === target);

/** Thả thẻ lên `target` (key heading của mẫu mới, hoặc `keep_custom` / `drop_from_print`): request cần gửi, hoặc lý do không nhận. */
export const dropOf = (m: Migration, card: SourceCardModel, target: string): DropResult => {
  if (isHere(card, target)) return { ok: false, reason: "same" };
  if (!isBin(target)) {
    if (m.pairing.ignored_new.includes(target)) return { ok: false, reason: "example" };
    if ((m.pairing.children ?? []).includes(target)) return { ok: false, reason: "merged" };
  }
  const item = card.item;
  const decide = (choice: string): DropResult => ({ ok: true, request: { kind: "decision", decision: { id: item!.id, choice } } });
  const has = (c: string) => !!item?.choices.includes(c);
  if (isBin(target)) {
    if (has(target)) return decide(target);
    return card.group === "extra" ? { ok: false, reason: "not_allowed" } : { ok: true, request: { kind: "unpair_then", oldKey: card.oldKey, choice: target } };
  }
  if (card.group === "extra") {
    if (has(`move_to:${target}`)) return decide(`move_to:${target}`);
    return takenKeys(m).has(target) ? { ok: false, reason: "taken" } : { ok: true, request: { kind: "pair", pair: { old_key: card.oldKey, new_key: target } } };
  }
  const conflict = card.group === "conflict" ? (item as ConflictItem) : null;
  if (conflict?.kind === "placement" && conflict.new_key === target) return decide("keep_pair");
  if (has(`to:${target}`)) return decide(`to:${target}`);
  if (has(`move_to:${target}`)) return decide(`move_to:${target}`);
  // Thẻ đã khớp sang mục còn trống: ghép lại; sang mục đã có chủ: bỏ ghép rồi gộp vào mục đó
  if (card.group === "matched" && !takenKeys(m).has(target)) return { ok: true, request: { kind: "pair", pair: { old_key: card.oldKey, new_key: target } } };
  return { ok: true, request: { kind: "unpair_then", oldKey: card.oldKey, choice: `move_to:${target}` } };
};

/** Mục cũ người dùng đã đổi chỗ so với gợi ý ban đầu (BE `placement_changed`): chỉ các mục này có × / kéo về cột mục cũ được. */
export const changedKeys = (m: Migration): ReadonlySet<string> => new Set(m.placement_changed ?? []);

/** × trên chip / thả về cột mục cũ: các thẻ đã đổi chỗ về lại gợi ý ban đầu; thẻ chưa đổi chỗ bỏ qua. */
export const revertRequests = (m: Migration, cards: readonly SourceCardModel[]): ReviewRequest[] => {
  const changed = changedKeys(m);
  return cards.filter((c) => changed.has(c.oldKey)).map((c) => ({ kind: "revert", oldKey: c.oldKey }));
};

/** Thẻ "Duyệt" làm được: gợi ý chưa chắc có lựa chọn chọn sẵn. */
export const approvable = (cards: readonly SourceCardModel[]): SourceCardModel[] => cards.filter((c) => c.status === "guess" && !!c.item?.suggested);
export const approveRequests = (cards: readonly SourceCardModel[]): ReviewRequest[] =>
  approvable(cards).map((c) => ({ kind: "decision", decision: { id: c.item!.id, choice: c.item!.suggested! } }));

export const aiAble = (cards: readonly SourceCardModel[]): SourceCardModel[] => cards.filter((c) => !!c.ai && !!c.item);
export const aiRequests = (cards: readonly SourceCardModel[]): ReviewRequest[] => aiAble(cards).map((c) => ({ kind: "decision", decision: { id: c.item!.id, choice: c.ai!.choice } }));

export interface MergedRequests {
  /** Mục cũ trả về gợi ý ban đầu — gửi trước mọi thao tác khác. */
  reverts: string[];
  pairs: PairEdit[];
  decisions: MigrationDecision[];
  /** Quyết định gửi sau khi bỏ ghép (dòng thừa mới của BE). */
  followUps: { oldKey: string; choice: string }[];
}

/** Gộp nhiều thao tác: mỗi loại một request, `reverts` ⇒ `pairs` ⇒ `decisions`. */
export const mergeRequests = (requests: readonly ReviewRequest[]): MergedRequests => {
  const out: MergedRequests = { reverts: [], pairs: [], decisions: [], followUps: [] };
  for (const r of requests) {
    if (r.kind === "decision") out.decisions.push(r.decision);
    else if (r.kind === "pair") out.pairs.push(r.pair);
    else if (r.kind === "revert") out.reverts.push(r.oldKey);
    else {
      out.pairs.push({ old_key: r.oldKey, new_key: null });
      if (r.choice) out.followUps.push({ oldKey: r.oldKey, choice: r.choice });
    }
  }
  return out;
};

/** Quyết định cho phần gửi sau: dòng thừa BE vừa tạo cho mục đã bỏ ghép; lựa chọn không có ở dòng đó ⇒ bỏ (BE giữ chỗ mặc định). */
export const followUpDecisions = (m: Migration, followUps: MergedRequests["followUps"]): MigrationDecision[] =>
  followUps.flatMap((f) => {
    const extra = m.groups.extra.find((e) => e.old_key === f.oldKey);
    return extra && extra.choices.includes(f.choice) ? [{ id: extra.id, choice: f.choice }] : [];
  });

export interface ReviewApi {
  editPairs: (pairs: PairEdit[]) => Promise<Migration | null>;
  decide: (change: { decisions: MigrationDecision[] }) => Promise<Migration | null>;
  revertPlacements: (oldKeys: string[]) => Promise<Migration | null>;
}

/** Gửi các thao tác đã gộp theo đúng thứ tự (reverts ⇒ pairs ⇒ decisions + phần gửi sau). Lỗi ở bước nào dừng ở đó (hook đã báo lỗi / 409). */
export const runRequests = async (requests: readonly ReviewRequest[], api: ReviewApi, current: Migration): Promise<Migration | null> => {
  const merged = mergeRequests(requests);
  let latest: Migration | null = current;
  if (merged.reverts.length) {
    latest = await api.revertPlacements(merged.reverts);
    if (!latest) return null;
  }
  if (merged.pairs.length) {
    latest = await api.editPairs(merged.pairs);
    if (!latest) return null;
  }
  const decisions = [...merged.decisions, ...followUpDecisions(latest, merged.followUps)];
  if (decisions.length) latest = await api.decide({ decisions });
  return latest;
};

// ─── tab Bảng đổi cột ─────────────────────────────────────────────

export interface TableRow {
  id: string;
  title: string;
  oldColumns: string[];
  newColumns: string[];
  value: string | null;
  choices: string[];
  aiChoices: string[];
  undecided: boolean;
}

const firstTable = (tables: string[][]): string[] => tables.find((t) => t.length) ?? [];

export const buildTables = (m: Migration): TableRow[] => {
  const undecided = new Set(m.undecided);
  return m.groups.conflict.filter(isTableConflict).map((c) => ({
    id: c.id,
    title: m.from.headings.find((h) => h.key === c.old_key)?.heading_text ?? c.old_key,
    oldColumns: firstTable(c.old_columns),
    newColumns: firstTable(c.new_columns),
    value: decisionOf(m, c.id) ?? c.suggested ?? null,
    choices: c.choices,
    aiChoices: c.ai_choices,
    undecided: undecided.has(c.id),
  }));
};

const columnKey = (c: string): string => fold(c).replace(/\s+/g, " ");

export interface TablePreviewModel {
  mode: "map" | "keep" | "ai" | "other";
  /** `source` = cột cũ chép sang (cách "Xếp theo cột mới"); `null` = cột trống. */
  cells: { header: string; source: string | null }[];
  /** Cột cũ không có trong bảng mới, sẽ không in ra. */
  lost: string[];
}

/** Xem trước đầu bảng theo cách BE dựng file (`fillRows`): cột trùng tên chép sang, cột mới không có nguồn để trống, cột cũ thừa không in. */
export const tablePreview = (row: Pick<TableRow, "oldColumns" | "newColumns">, value: string | null): TablePreviewModel => {
  if (value === "keep_old_table" || value === "keep_custom") return { mode: "keep", cells: row.oldColumns.map((h) => ({ header: h, source: h })), lost: [] };
  if (value === "ai_resolve") return { mode: "ai", cells: row.newColumns.map((h) => ({ header: h, source: null })), lost: [] };
  if (value !== "map_by_header") return { mode: "other", cells: [], lost: [] };
  const used = new Set<number>();
  const cells = row.newColumns.map((h) => {
    const at = row.oldColumns.findIndex((o, i) => !used.has(i) && columnKey(o) === columnKey(h));
    if (at >= 0) used.add(at);
    return { header: h, source: at >= 0 ? row.oldColumns[at] : null };
  });
  return { mode: "map", cells, lost: row.oldColumns.filter((_, i) => !used.has(i)) };
};

export const tableRequests = (ids: readonly string[], choice: string): ReviewRequest[] => ids.map((id) => ({ kind: "decision", decision: { id, choice } }));

// ─── tab Mục điền nội dung gì ─────────────────────────────────────

export interface FillRow {
  key: string;
  number: string;
  title: string;
  sectionId: string;
  uncertain: boolean;
  alternatives: HeadingAlternative[];
}

export const buildFills = (m: Migration): FillRow[] =>
  m.to.headings.map((h) => {
    const { number, title } = splitNumber(h.heading_text);
    return { key: h.key, number, title, sectionId: h.section_id, uncertain: !!h.auto_confirmed, alternatives: h.alternatives ?? [] };
  });

export const fillEdit = (key: string, sectionId: string): MappingEdit => ({ key, section_id: sectionId });
/** Duyệt mục chưa chắc = gửi lại đúng loại nội dung hiện tại (BE bỏ cờ chưa chắc). */
export const approveFillEdits = (rows: readonly FillRow[]): MappingEdit[] => rows.map((r) => fillEdit(r.key, r.sectionId));

/** Sửa được cách điền: chỉ đổi xuôi + file mẫu riêng của dự án (mẫu tổ chức chỉ xem). */
export const fillsEditable = (m: Migration): boolean => m.direction === "forward" && m.to.visibility === "project";

// ─── style heading của mẫu mới ────────────────────────────────────

/** Mặc định khi file mẫu không khai báo / bản ghi cũ: giống bản in Word thường gặp (mockup đã duyệt). */
const DEFAULT_STYLE: Record<1 | 2 | 3, { size: number; color: string; indent: number; italic: boolean; caps: boolean }> = {
  1: { size: 17, color: "1F3864", indent: 0, italic: false, caps: true },
  2: { size: 13, color: "2E74B5", indent: 0.6, italic: false, caps: false },
  3: { size: 12, color: "1F4D78", indent: 1.2, italic: true, caps: false },
};
const DEFAULT_FONT = "'Times New Roman', Times, serif";

/** Biến CSS `--tpl-*` cho cột Mẫu mới: font, cỡ, màu, đậm / nghiêng / in hoa, thụt lề của heading cấp 1-3. */
export const templateStyleVars = (styles: readonly HeadingStyle[] | undefined): Record<string, string> => {
  const byLevel = new Map((styles ?? []).map((s) => [s.level, s]));
  const font = byLevel.get(1)?.font ?? byLevel.get(2)?.font ?? null;
  const vars: Record<string, string> = { "--tpl-font": font ? `'${font}', ${DEFAULT_FONT}` : DEFAULT_FONT };
  for (const level of [1, 2, 3] as const) {
    const s = byLevel.get(level);
    const d = DEFAULT_STYLE[level];
    vars[`--tpl-h${level}-size`] = `${s?.size_pt ?? d.size}pt`;
    vars[`--tpl-h${level}-color`] = `#${s?.color ?? d.color}`;
    vars[`--tpl-h${level}-weight`] = s && !s.bold ? "400" : "700";
    vars[`--tpl-h${level}-style`] = (s ? s.italic : d.italic) ? "italic" : "normal";
    vars[`--tpl-h${level}-transform`] = (s ? s.caps : d.caps) ? "uppercase" : "none";
    vars[`--tpl-h${level}-indent`] = `${s?.indent_cm ?? d.indent}cm`;
  }
  return vars;
};
