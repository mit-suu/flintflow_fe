import { isBlockedKind, partnersOf, slotOverlaps } from "@/lib/constants/content-slots";
import { binOfSection, type SectionBinKey } from "@/lib/section-bins";
import type { HeadingAlternative, HeadingMapEntry, MappingHeadingPatch, StructurePreview, TemplateProfile, TextSection } from "@/types/import";

/**
 * Cây "Your document" của màn đọc khung (business-flow §3.1.2): mọi heading của file theo đúng thứ tự file, mỗi dòng mang trạng thái
 * khớp mục (đoán / không rõ / ổn / ngoài phạm vi) và nhóm ở cột phải. Mục chuẩn file không có chèn đúng chương của nó (`added`).
 * Hàm thuần: dữ liệu chỉ đến từ `GET /import`, không có trạng thái riêng của FE.
 */

/** `guess` = FlintFlow đoán (vàng); `none` = không rõ (đỏ); `ok` = đã ổn; `oos` = ngoài phạm vi. */
export type DocRowState = "guess" | "none" | "ok" | "oos";

export interface DocNode {
  /** `block_id` của heading; mục chuẩn file không có ⇒ `added:<section_id>`. */
  key: string;
  /** Heading của file (khoá `PATCH /import/mapping`); mục thêm ⇒ `null`. */
  blockId: string | null;
  number: string;
  title: string;
  level: number;
  /** Mục của bản đồ mục chứa heading (`custom:*` cho mục riêng / heading lặp). */
  sectionId: string;
  /** Loại nội dung đang khớp (`heading_map[].section_id`, có thể `unmapped`); mục thêm ⇒ chính mục đó. */
  mapped: string;
  /** Nhóm ở cột phải; heading nhóm (`group:*`) ⇒ `null` (không bay, không đếm). */
  bin: SectionBinKey | null;
  state: DocRowState;
  /** Heading có trong file nhưng mục còn trống. */
  empty: boolean;
  /** Có chữ để Bỏ chữ / Giữ chữ (`text_sections`). */
  droppable: boolean;
  dropped: boolean;
  /** Bỏ chữ ở mục không thuộc nhóm nào (giữ nguyên / ngoài phạm vi) ⇒ không có gì để soạn, chỉ còn tiêu đề. */
  headingOnly: boolean;
  /** Mục cùng in một phần dữ liệu với heading khác (mục FPT + phần nhỏ của chính nó) ⇒ nội dung xuất hiện hai lần. */
  overlap: boolean;
  /** Mục chuẩn FlintFlow file không có: FlintFlow soạn sau Start. */
  added: boolean;
  /** Heading nhóm (chỉ bao mục con). */
  group: boolean;
  /** Mục có chữ thật (để vạch đầy ở cột phải). */
  present: boolean;
  excerpt?: string;
  alternatives: HeadingAlternative[];
  /** Mục chuẩn mà tên tiêu đề khớp lúc đọc file (`template_section` bỏ tiền tố `part:`), để gợi ý nhóm khi kéo; không có ⇒ `null`. */
  standard: string | null;
}

const UNMAPPED = "unmapped";
const isGroupId = (id: string) => id.startsWith("group:");
/** Loại thật (không phải "không khớp" / heading nhóm) ⇒ thuộc được một nhóm. */
const isRealKind = (id: string) => id !== UNMAPPED && !isGroupId(id);

type PreviewSection = StructurePreview["sections"][number];

const standardOf = (templateSection: string | null | undefined): string | null => {
  const id = templateSection?.replace(/^part:/, "") ?? "";
  return id && isRealKind(id) ? id : null;
};

/** Tiêu đề lặp: mang một loại mà tiêu đề khác đang giữ ⇒ bị giữ nguyên văn, không đếm vào nhóm. Trả tiêu đề đang giữ. */
export const repeatOwner = (nodes: readonly DocNode[], n: DocNode): DocNode | null => {
  if (n.group || n.added || n.state === "oos" || !isRealKind(n.mapped) || n.sectionId === n.mapped) return null;
  return nodes.find((o) => o.key !== n.key && !o.added && o.sectionId === n.mapped) ?? null;
};

/** Nhóm nên thả tiêu đề vào: nhóm của mục chuẩn khớp tên và của các gợi ý (không tính "giữ nguyên văn"). */
export const suggestedBins = (n: DocNode | undefined): SectionBinKey[] => {
  if (!n) return [];
  const ids = [n.standard, ...n.alternatives.map((a) => a.section_id)].filter((id): id is string => !!id && isRealKind(id));
  return [...new Set(ids.map(binOfSection))].filter((b) => b !== "verbatim");
};

const stateOf = (section: PreviewSection | undefined, entry: HeadingMapEntry | undefined, own: boolean): DocRowState => {
  if (section?.status === "out_of_scope") return "oos";
  if (entry?.auto_confirmed || (own && section?.uncertain)) return "guess";
  // Người dùng đã tự chọn "Giữ nguyên như trong file" (`confirmed`) ⇒ không còn là mục cần phân loại
  if (entry && entry.section_id === UNMAPPED && !entry.template_section && !entry.confirmed) return "none";
  return "ok";
};

/** Hàm thuần: dựng các dòng của cây (phẳng, theo thứ tự file; cấp ở `level`). */
export const buildDocTree = (profile: TemplateProfile | null, preview: StructurePreview | null, textSections: readonly TextSection[] = []): DocNode[] => {
  if (!preview) return [];
  const entryOf = new Map((profile?.heading_map ?? []).map((h) => [h.block_id, h]));
  const sectionOf = new Map(preview.sections.map((s) => [s.section_id, s]));
  const textOf = new Map(textSections.map((s) => [s.key, s]));
  // Cặp trùng có sẵn trong mapping (dữ liệu cũ): cảnh báo cố định tại cả hai heading
  const overlapIds = new Set(slotOverlaps((profile?.heading_map ?? []).map((h) => h.section_id)).flat());
  // Import cũ chưa có `headings`: cây phẳng theo bản đồ mục (heading đầu tiên của mỗi mục), không có số mục
  const headings =
    preview.headings ??
    preview.sections.filter((s) => s.block_id).map((s) => ({ block_id: s.block_id!, title: s.title, level: 1, number_label: undefined, section_id: s.section_id }));

  const nodes: DocNode[] = headings.map((h) => {
    const entry = entryOf.get(h.block_id);
    const section = sectionOf.get(h.section_id);
    const own = section?.block_id === h.block_id;
    const group = isGroupId(h.section_id) || (!!entry && isGroupId(entry.section_id));
    const text = textOf.get(h.block_id);
    const state = group ? "ok" : stateOf(section, entry, own);
    return {
      key: h.block_id,
      blockId: h.block_id,
      number: h.number_label?.trim() ?? "",
      // Mục không tên (BE trả mã nội bộ làm tên) ⇒ để trống, dòng hiện tên chung
      title: /^(custom|fixed|slot|group|feature|function):/.test(h.title) ? "" : h.title,
      level: h.level,
      sectionId: h.section_id,
      mapped: entry?.section_id ?? h.section_id,
      bin: group ? null : binOfSection(h.section_id),
      state,
      empty: !group && section?.status === "missing",
      droppable: !!text,
      dropped: !!text?.dropped,
      headingOnly: !!text?.dropped && (state === "oos" || !isRealKind(entry?.section_id ?? h.section_id)),
      overlap: !group && !!entry && overlapIds.has(entry.section_id),
      added: false,
      group,
      present: !group && section?.status === "present",
      ...(own && section?.excerpt ? { excerpt: section.excerpt } : {}),
      alternatives: entry?.alternatives ?? [],
      standard: standardOf(entry?.template_section),
    };
  });

  const added = preview.sections.filter((s) => !s.block_id && s.status === "missing");
  for (const s of added) {
    const node: DocNode = {
      key: `added:${s.section_id}`,
      blockId: null,
      number: "",
      title: s.title,
      level: 1,
      sectionId: s.section_id,
      mapped: s.section_id,
      bin: binOfSection(s.section_id),
      state: "ok",
      empty: true,
      droppable: false,
      dropped: false,
      headingOnly: false,
      overlap: false,
      added: true,
      group: false,
      present: false,
      alternatives: [],
      standard: null,
    };
    if (s.after_block_id === null) {
      nodes.splice(0, 0, { ...node, level: nodes[0]?.level ?? 1 });
      continue;
    }
    const at = s.after_block_id ? nodes.findIndex((n) => n.key === s.after_block_id) : -1;
    if (at < 0) {
      nodes.push({ ...node, level: minLevel(nodes) });
      continue;
    }
    // Đứng sau heading neo và cả mục con của nó, cùng cấp với heading neo
    const anchor = nodes[at];
    nodes.splice(at + 1 + kidsOf(nodes, anchor.key).length, 0, { ...node, level: anchor.level });
  }
  return nodes;
};

/** Cấp của chương (cấp nhỏ nhất trong cây). */
export const minLevel = (nodes: readonly DocNode[]): number => (nodes.length ? Math.min(...nodes.map((n) => n.level)) : 1);

/** Mục con của một dòng = các dòng sau nó có cấp sâu hơn, tới dòng cùng cấp kế tiếp. */
export const kidsOf = (nodes: readonly DocNode[], key: string): DocNode[] => {
  const i = nodes.findIndex((n) => n.key === key);
  if (i < 0) return [];
  const out: DocNode[] = [];
  for (const n of nodes.slice(i + 1)) {
    if (n.level <= nodes[i].level) break;
    out.push(n);
  }
  return out;
};

/** Cụm = dòng + mục con; tích / kéo heading là tích / kéo cả cụm. Mục thêm không tích / kéo được nên không nằm trong cụm. */
export const clusterOf = (nodes: readonly DocNode[], key: string): string[] => {
  const node = nodes.find((n) => n.key === key);
  if (!node) return [];
  return [node, ...kidsOf(nodes, key)].filter((n) => !n.added).map((n) => n.key);
};

/** Mọi khoá của các cụm chứa `keys` (không trùng, giữ thứ tự cây). */
export const expandClusters = (nodes: readonly DocNode[], keys: Iterable<string>): string[] => {
  const want = new Set([...keys].flatMap((k) => clusterOf(nodes, k)));
  return nodes.filter((n) => want.has(n.key)).map((n) => n.key);
};

/** Các loại nội dung thuộc một nhóm, theo thứ tự danh mục (suy ngược từ `binOfSection`). Loại đầu là loại mặc định khi thả lên tên nhóm. */
export const kindsOfBin = (bin: SectionBinKey, kinds: readonly string[]): string[] => {
  const own = kinds.filter((id) => isRealKind(id) && binOfSection(id) === bin);
  // Record of Changes rơi vào nhóm Tổng quan theo luật nhóm, nhưng không phải loại mặc định của nhóm
  return [...own.filter((id) => id !== RECORD_OF_CHANGES), ...own.filter((id) => id === RECORD_OF_CHANGES)];
};
const RECORD_OF_CHANGES = "fixed:I";

/** Đích thả ngoài các nhóm: Ngoài phạm vi, Giữ nguyên không đọc. */
export type SpecialTarget = "oos" | "unmapped";

export interface ClusterMove {
  patch: MappingHeadingPatch[];
  /** Dòng đã đổi nhãn (để Hoàn tác). */
  moved: DocNode[];
  /** Dòng ở lại: không có loại nào hợp trong nhóm. */
  stayed: DocNode[];
  /** Dòng đã ở sẵn trong nhóm đích: không gửi gì (gửi lại dễ đổi loại, sinh tiêu đề lặp). */
  already: DocNode[];
  /** Dòng ở lại vì chỗ hợp đã có tiêu đề khác giữ ⇒ tiêu đề đó. */
  blockedBy: Record<string, string>;
}

/**
 * Thả cả chương / nhiều dòng vào một nhóm. Nhãn gắn với từng heading và một chương có thể chứa nhiều loại nội dung (business-flow
 * §3.1), nên không ép cả cụm về một loại:
 * 1. heading đang cầm (có chữ) nhận đúng loại người dùng thả;
 * 2. dòng đã thuộc nhóm giữ loại, vẫn gửi `section_id` để hết "đoán";
 * 3. dòng có gợi ý trong nhóm lấy gợi ý điểm cao nhất;
 * 4. dòng không có loại nào hợp thì ở lại (gán bừa làm sai gap report và credit);
 * 5. heading nhóm không gửi.
 * Một loại chỉ thuộc một tiêu đề: tiêu đề thứ hai cùng loại thành tiêu đề lặp (giữ nguyên văn, ra khỏi nhóm), nên ở bước 2–3 không lấy loại
 * tiêu đề khác đang giữ. Dòng đã ở sẵn nhóm đích (và không phải "đoán", không bị đổi loại tay) thì để nguyên, báo "đã ở trong nhóm".
 * Thả vào Ngoài phạm vi / Giữ nguyên không đọc thì áp cho mọi dòng.
 */
export const clusterMovePatch = (
  nodes: readonly DocNode[],
  keys: readonly string[],
  target: { bin: SectionBinKey; kinds: readonly string[] } | SpecialTarget,
  head?: { key: string; kind: string }
): ClusterMove => {
  const rows = nodes.filter((n) => keys.includes(n.key) && n.blockId && !n.group && !n.added);
  /** Phần đã có chủ ⇒ tiêu đề đang giữ (để nói đúng lý do một dòng ở lại). */
  const holder = new Map<string, string>();
  const blockedBy: Record<string, string> = {};
  const patch: MappingHeadingPatch[] = [];
  const moved: DocNode[] = [];
  const stayed: DocNode[] = [];
  const already: DocNode[] = [];
  const isHead = (n: DocNode) => !!head && head.key === n.key && isRealKind(head.kind);
  const stays = (n: DocNode) => typeof target === "object" && n.bin === target.bin && n.state !== "guess" && n.state !== "oos" && (!isHead(n) || head!.kind === n.mapped);
  // Loại đang có chủ: tiêu đề giữ đúng loại của mình (`sectionId === mapped`) ngoài lô, và dòng đã ở sẵn trong nhóm
  const taken = new Set(
    nodes.filter((n) => n.blockId && isRealKind(n.mapped) && n.sectionId === n.mapped && (!keys.includes(n.key) || stays(n))).map((n) => n.mapped)
  );
  for (const n of nodes) if (n.blockId && taken.has(n.mapped) && n.sectionId === n.mapped && (!keys.includes(n.key) || stays(n))) holder.set(n.mapped, n.title || "");
  for (const n of rows) {
    if (stays(n)) {
      already.push(n);
      continue;
    }
    const blockId = n.blockId!;
    if (target === "oos") {
      patch.push({ block_id: blockId, scope: "out_of_scope" });
      moved.push(n);
      continue;
    }
    // Đưa vào nhóm / Giữ nguyên ⇒ dòng đang ngoài phạm vi được kéo về trong phạm vi
    const scope = n.state === "oos" ? { scope: "in_scope" as const } : {};
    if (target === "unmapped") {
      patch.push({ block_id: blockId, section_id: UNMAPPED, ...scope });
      moved.push(n);
      continue;
    }
    const kind = isHead(n) ? head!.kind : autoKindOf(n, target.kinds, taken);
    if (!kind) {
      // Có chỗ hợp mà bị giữ ⇒ nói tên tiêu đề đang giữ; không có chỗ hợp nào ⇒ để trống (câu "không có phần hợp")
      const by = fitKindsOf(n, target.kinds).map((c) => holder.get(c) ?? partnersOf(c).map((p) => holder.get(p)).find(Boolean)).find(Boolean);
      if (by) blockedBy[n.key] = by;
      stayed.push(n);
      continue;
    }
    taken.add(kind);
    holder.set(kind, n.title || "");
    patch.push({ block_id: blockId, section_id: kind, ...scope });
    moved.push(n);
  }
  return { patch, moved, stayed, already, blockedBy };
};

/** Phần trong `kinds` hợp với dòng, theo thứ tự tin cậy: phần đang mang, gợi ý (điểm giảm dần), mục chuẩn khớp tên. */
const fitKindsOf = (n: DocNode, kinds: readonly string[]): string[] =>
  [...new Set([isRealKind(n.mapped) ? n.mapped : null, ...[...n.alternatives].sort((a, b) => b.score - a.score).map((a) => a.section_id), n.standard])].filter(
    (id): id is string => !!id && kinds.includes(id)
  );

/** Phần FlintFlow tự chọn cho dòng trong một nhóm: phần hợp đầu tiên chưa bị giữ / không gây in hai lần; không có ⇒ null (không đoán bừa). */
export const autoKindOf = (n: DocNode, kinds: readonly string[], taken: ReadonlySet<string>): string | null =>
  fitKindsOf(n, kinds).find((id) => !isBlockedKind(taken, id)) ?? null;

/** Lô Hoàn tác: trả loại cũ cho các dòng vừa đổi (không khôi phục được dấu "đoán"). */
export const undoPatch = (moved: readonly DocNode[]): MappingHeadingPatch[] =>
  moved.filter((n) => n.blockId).map((n) => ({ block_id: n.blockId!, section_id: n.mapped, scope: n.state === "oos" ? "out_of_scope" : "auto" }));

/** Đếm cho câu ở header: mục sẽ soạn = còn trống + đã bỏ chữ + mục thêm. */
export const draftCounts = (nodes: readonly DocNode[]) => {
  const empty = nodes.filter((n) => n.empty && !n.added && n.state !== "oos").length;
  // Bỏ chữ ở mục giữ nguyên / ngoài phạm vi chỉ còn tiêu đề, không có gì để soạn. Chỉ mục BE đang tính là có nội dung mới thành
  // "soạn mới": tiêu đề không có mục trong cấu trúc đích (vd Record of Changes - FlintFlow tự dựng) Bỏ chữ cũng không thêm mục nào
  const dropped = nodes.filter((n) => n.dropped && n.present && !n.headingOnly).length;
  const added = nodes.filter((n) => n.added).length;
  return { empty, dropped, added, total: empty + dropped + added };
};
