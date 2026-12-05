"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import SearchInput from "@/components/ui/SearchInput";
import { STICKY_FADE } from "@/components/ui/sticky-styles";
import { useSectionOptions } from "@/components/org-template/mapping-review";
import { CONTENT_SLOTS, isBlockedKind } from "@/lib/constants/content-slots";
import { plainHeading } from "@/lib/constants/fpt-sections";
import { binOfSection, SECTION_BINS, type SectionBinKey } from "@/lib/section-bins";
import type { MappingHeadingPatch } from "@/types/import";
import { PickBox, SelAction, SelectionBar, Switch } from "../template-migration/review/controls";
import MoveToPicker, { type PickerOption } from "../template-migration/review/MoveToPicker";
import { fold } from "../template-migration/review-model";
import DocRow, { MARK_TONE } from "./doc-row";
import { attachDragGhost, DRAG_MIME } from "./doc-drag";
import { autoKindOf, clusterMovePatch, clusterOf, expandClusters, kidsOf, kindsOfBin, minLevel, repeatOwner, suggestedBins, undoPatch, type DocNode } from "./doc-tree";
import UnderstandColumn, { type BinTotals, type DragInfo, type DropTarget, type KindOption } from "./understand-column";
import { EASE_OUT, FLIGHT_S, useAbsorbScan } from "./use-absorb-scan";

export type PatchResult = { ok: true } | { ok: false; overlaps?: { section_id: string; slot_id: string }[] };

interface DocTreePanelProps {
  nodes: DocNode[];
  /** Khoá "đã xem hiệu ứng" (theo lần import). */
  playKey: string;
  /** Chỉ xem: ẩn ô tích, tay nắm, thanh tối, Move to…, Giữ / Bỏ chữ. */
  readOnly?: boolean;
  /** Đang ghi: khoá thao tác trên cây. */
  busy?: boolean;
  /** Đổi nhãn cả lô heading (một lệnh `PATCH /import/mapping`). */
  onPatch: (headings: MappingHeadingPatch[]) => Promise<PatchResult>;
  /** Cả tập khoá Bỏ chữ (API FLF-412); `false` khi lưu lỗi. */
  onDropText: (keys: string[]) => Promise<boolean>;
  /** Ô ngôn ngữ khung EN / VI (chỉ hiện khi mọi mục đã bỏ chữ). */
  skeletonLanguage?: React.ReactNode;
}

type SelKind = "approve" | "move" | "drop" | "keep" | "oos";
interface DragState extends DragInfo {
  keys: string[];
  /** Heading đang cầm (kéo chương chưa chọn) nhận đúng loại thả vào. */
  head: string | null;
  /** Mở bảng loại con khi rê vào nhóm. */
  kinds: boolean;
}
interface Toast {
  /** Dòng đậm phía trên (báo trùng). */
  title?: string;
  text: React.ReactNode;
  /** Báo trùng: heading của hai bên ⇒ nút "Xem mục trùng"; toast không tự tắt. */
  reveal?: string[];
  undo?: MappingHeadingPatch[];
  /** Lưu lỗi ⇒ nút Thử lại gửi lại đúng lệnh đó. */
  retry?: { patch: MappingHeadingPatch[]; after?: AfterMove } | { keys: string[] };
}
interface AfterMove {
  text: React.ReactNode;
  undo?: MappingHeadingPatch[];
}

const UNMAPPED = "unmapped";
/** Đích "cả nhóm" trong Chuyển tới… của lô tự chọn (khác mã loại nội dung). */
const BIN_TARGET = "bin:";
const TOAST_MS = 6000;

/**
 * Màn đọc khung dạng cây (business-flow §3.1.2): trái là cây heading của file theo đúng thứ tự file (vệt vàng = đoán, đỏ = không rõ),
 * phải là các nhóm FlintFlow nắm. Đổi mục khớp bằng kéo dòng thả vào nhóm (rê vào nhóm mở loại con) hoặc Move to… trên thanh tối
 * (bàn phím, nhiều mục). Kéo / tích chương là cả chương; tự thả là coi như đã duyệt. Mọi thao tác ghi qua API rồi tải lại; hiệu ứng
 * cắt / bay giữ nguyên bản cũ (`useAbsorbScan`).
 */
export default function DocTreePanel({ nodes, playKey, readOnly = false, busy = false, onPatch, onDropText, skeletonLanguage }: DocTreePanelProps) {
  const t = useTranslations("workspace.import.tree");
  const ta = useTranslations("workspace.import.absorb");
  const options = useSectionOptions();
  const wrapRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const cutLineRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const chipRefs = useRef(new Map<SectionBinKey, HTMLElement>());

  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  /** `null` = chưa bấm: mặc định bật khi còn mục cần xem. */
  const [onlyPref, setOnly] = useState<boolean | null>(null);
  const [query, setQuery] = useState("");
  const [legend, setLegend] = useState(true);
  const [move, setMove] = useState<{ keys: string[]; anchor: HTMLElement } | null>(null);
  const [spot, setSpot] = useState<SelKind | null>(null);
  const [liftChapter, setLiftChapter] = useState<string | null>(null);
  /** Mục cấp dưới có mục con đang được rê: cả cụm nổi. */
  const [liftGroup, setLiftGroup] = useState<string | null>(null);
  const [hintBin, setHintBin] = useState<SectionBinKey | null>(null);
  const [focusBin, setFocusBin] = useState<SectionBinKey | null>(null);
  const [pinnedBin, setPinnedBin] = useState<SectionBinKey | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [over, setOver] = useState<{ target: DropTarget; kind: string | null } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  // Thông báo dịch sẵn lúc tạo: đổi ngôn ngữ thì đóng, kẻo chữ cũ nằm cạnh nút theo ngôn ngữ mới
  const locale = useLocale();
  const [toastLocale, setToastLocale] = useState(locale);
  if (toastLocale !== locale) {
    setToastLocale(locale);
    if (toast) setToast(null);
  }

  // Hiệu ứng cắt / bay: mọi dòng của file (mục FlintFlow thêm không có trong file nên không bay)
  const flyRows = useMemo(() => nodes.filter((n) => !n.added), [nodes]);
  const binOfRow = useCallback((n: DocNode) => n.bin, []);
  const scan = useAbsorbScan({ rows: flyRows, binOf: binOfRow, wrapRef, paperRef, cutLineRef, rowRefs, chipRefs, playKey });
  const { raw } = scan;
  const locked = readOnly || busy || raw;
  const activeBin = raw ? null : (pinnedBin ?? focusBin);

  // ─── Danh mục loại nội dung ────────────────────────────────────
  const kindIds = useMemo(() => options.map((o) => o.id), [options]);
  const labelOf = useMemo(() => {
    const m = new Map(options.map((o) => [o.id, plainHeading(o.label)]));
    return (id: string) => m.get(id) ?? id;
  }, [options]);
  const kindsOf = useCallback(
    (bin: SectionBinKey): KindOption[] => {
      const ids = kindsOfBin(bin, kindIds);
      return ids.map((id) => ({ id, label: labelOf(id), sub: !!CONTENT_SLOTS.find((s) => s.id === id)?.parents.some((p) => ids.includes(p)) }));
    },
    [kindIds, labelOf]
  );

  // ─── Đếm ở cột phải ────────────────────────────────────────────
  const totals = useMemo(() => {
    const out: Partial<Record<SectionBinKey, BinTotals>> = {};
    for (const n of nodes) {
      if (!n.bin) continue;
      const b = (out[n.bin] ??= { total: 0, present: 0 });
      b.total += 1;
      if (n.present) b.present += 1;
    }
    return out;
  }, [nodes]);
  const countIn = (bin: SectionBinKey) => (raw ? (scan.arrived[bin] ?? 0) : (totals[bin]?.total ?? 0));

  // ─── Mục cần xem / chỗ của từng dòng ───────────────────────────
  /** Cần xem: FlintFlow tự xếp (chờ duyệt) hoặc chưa xếp được. Trùng phần là gộp có chủ đích (nội dung vẫn dùng) ⇒ không tính. */
  const needsLook = useCallback((n: DocNode) => n.state === "guess" || n.state === "none", []);
  const needCount = useMemo(() => nodes.filter(needsLook).length, [nodes, needsLook]);
  // Mặc định chỉ hiện mục cần xem; không còn mục nào thì hiện tất cả
  const only = (onlyPref ?? true) && needCount > 0;
  /** Dòng chữ xám cuối dòng: mục đang nằm ở đâu bên phải (nhóm · phần), hoặc trùng với tiêu đề nào. */
  const whereOf = (n: DocNode): { text: string; warn: boolean } | null => {
    if (raw || n.added || n.group || n.state === "oos") return null;
    // Trùng phần: backend gộp nội dung vào phần của tiêu đề đứng tên, tiêu đề này giữ nguyên văn - không phải lỗi ⇒ chữ xám
    const owner = repeatOwner(nodes, n);
    if (owner) return { text: t("where.repeat", { title: [owner.number, owner.title || t("untitled")].filter(Boolean).join(" ") }), warn: false };
    if (n.mapped === UNMAPPED || n.mapped.startsWith("group:") || n.bin === "verbatim") {
      // Đang giữ nguyên mà FlintFlow có gợi ý (dòng vàng / đỏ) ⇒ hiện gợi ý để thấy trước khi Duyệt
      const best = [...n.alternatives].sort((a, b) => b.score - a.score)[0];
      if (best && (n.state === "guess" || n.state === "none")) return { text: t("where.suggest", { place: placeOf(best.section_id) }), warn: false };
      return n.state === "none" ? null : { text: t("where.verbatim"), warn: false };
    }
    return { text: placeOf(n.mapped), warn: false };
  };
  /** "Nhóm · phần"; mục dạng danh sách (mỗi tiêu đề một chức năng) hay loại không có tên trong danh mục ⇒ chỉ tên nhóm, không lộ mã nội bộ. */
  const placeOf = (kind: string) => {
    const binName = ta(`bins.${binOfSection(kind)}`);
    const label = labelOf(kind);
    return /^(feature|function):/.test(kind) || label === kind || label.includes(":") ? binName : `${binName} · ${label}`;
  };

  const liftGroupKeys = useMemo(() => (liftGroup && !raw && !locked ? new Set(clusterOf(nodes, liftGroup)) : null), [liftGroup, nodes, raw, locked]);

  // ─── Dòng đang hiện ────────────────────────────────────────────
  const top = minLevel(nodes);
  const shown = useMemo(
    () =>
      nodes.filter((n) => {
        if (raw) return !n.added;
        if (pinnedBin && n.bin !== pinnedBin) return false;
        if (only && !needsLook(n)) return false;
        if (query.trim() && !fold(`${n.number} ${n.title}`).includes(fold(query))) return false;
        return true;
      }),
    [nodes, raw, pinnedBin, only, needsLook, query]
  );
  /** Gom theo chương của file (dòng cấp nhỏ nhất đứng trước), giữ thứ tự. */
  const chapters = useMemo(() => {
    const out: { head: DocNode | null; rows: DocNode[] }[] = [];
    let current: DocNode | null = null;
    const chapterOf = new Map<string, DocNode | null>();
    for (const n of nodes) {
      if (n.level <= top) current = n;
      chapterOf.set(n.key, current);
    }
    for (const n of shown) {
      const head = chapterOf.get(n.key) ?? null;
      const last = out.at(-1);
      if (last && last.head === head) last.rows.push(n);
      else out.push({ head, rows: [n] });
    }
    return out;
  }, [nodes, shown, top]);
  const selectable = shown.filter((n) => !n.added);
  const pickedShown = selectable.filter((n) => picked.has(n.key)).length;

  // ─── Thông báo nhanh ───────────────────────────────────────────
  useEffect(() => {
    // Báo trùng không tự tắt: người dùng cần đọc rồi tự sửa
    if (!toast || toast.reveal) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  /** Bỏ lọc / tìm / ghim nhóm để các dòng `keys` hiện ra, rồi cuộn tới dòng đầu (sau khi cây vẽ lại). */
  const reveal = useCallback(
    (keys: string[], pick = false) => {
      if (!keys.length) return;
      setQuery("");
      setOnly(false);
      setPinnedBin(null);
      if (pick) setPicked(new Set(keys));
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const el = rowRefs.current.get(keys[0]);
          el?.scrollIntoView?.({ block: "center", behavior: scan.reduceMotion ? "auto" : "smooth" });
          el?.focus({ preventScroll: true });
        })
      );
    },
    [scan.reduceMotion]
  );

  // Focus bằng bàn phím / ghim nhóm ⇒ trang cuộn tới dòng đầu của nhóm nếu đang khuất. Rê chuột KHÔNG cuộn: cột phải dính khi cuộn,
  // nhóm trôi qua dưới con trỏ cũng bắn mouseenter ⇒ trang tự giật lên, rồi lại trúng nhóm khác. Đợi hai khung hình để cây lọc theo
  // nhóm ghim vẽ xong.
  const scrollToBin = useCallback(
    (bin: SectionBinKey) =>
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const first = nodes.find((n) => n.bin === bin && rowRefs.current.has(n.key));
          // "nearest": chỉ cuộn khi dòng đang khuất
          if (first) rowRefs.current.get(first.key)?.scrollIntoView?.({ block: "nearest", behavior: scan.reduceMotion ? "auto" : "smooth" });
        })
      ),
    [nodes, scan.reduceMotion]
  );

  // ─── Ghi ───────────────────────────────────────────────────────
  const byKey = useMemo(() => new Map(nodes.map((n) => [n.key, n])), [nodes]);
  const editable = (keys: Iterable<string>) => [...keys].map((k) => byKey.get(k)).filter((n): n is DocNode => !!n && !!n.blockId && !n.group && !n.added);

  const commit = useCallback(
    async (patch: MappingHeadingPatch[], after?: AfterMove) => {
      if (!patch.length) return;
      const res = await onPatch(patch);
      if (res.ok) {
        setPicked(new Set());
        setToast(after ?? null);
        return;
      }
      const pair = res.overlaps?.[0];
      if (!pair) {
        setToast({ text: t("toast.failed"), retry: { patch, after } });
        return;
      }
      // Heading của file đang (hoặc vừa định) nhận mỗi bên của cặp trùng - nói bằng tiêu đề người dùng thấy, không bằng tên mục mẫu
      const headingOf = (sectionId: string) => patch.find((p) => p.section_id === sectionId)?.block_id ?? nodes.find((n) => !n.added && n.mapped === sectionId)?.key;
      const keys = [headingOf(pair.section_id), headingOf(pair.slot_id)].filter((k): k is string => !!k);
      const titleOf = (key: string | undefined) => (key && byKey.get(key)?.title) || t("untitled");
      setToast({
        title: t("toast.overlapTitle"),
        text: t("toast.overlap", { a: titleOf(headingOf(pair.section_id)), part: labelOf(pair.slot_id), b: titleOf(headingOf(pair.slot_id)) }),
        reveal: keys,
      });
    },
    [onPatch, labelOf, t, nodes, byKey]
  );
  const dropText = useCallback(
    async (keys: string[]) => {
      const ok = await onDropText(keys);
      if (ok) setPicked(new Set());
      else setToast({ text: t("toast.failed"), retry: { keys } });
    },
    [onDropText, t]
  );

  const setKind = (keys: Iterable<string>, target: string) => {
    const rows = editable(keys);
    void commit(
      target === "oos"
        ? rows.map((n) => ({ block_id: n.blockId!, scope: "out_of_scope" as const }))
        : rows.map((n) => ({ block_id: n.blockId!, section_id: target, ...(n.state === "oos" ? { scope: "in_scope" as const } : {}) }))
    );
  };
  const approve = (rows: DocNode[]) => void commit(rows.filter((n) => n.state === "guess").map((n) => ({ block_id: n.blockId!, section_id: n.mapped })));
  const droppedKeys = nodes.filter((n) => n.dropped).map((n) => n.key);

  // ─── Chọn ──────────────────────────────────────────────────────
  const toggle = (key: string, on: boolean) =>
    setPicked((cur) => {
      const next = new Set(cur);
      for (const k of clusterOf(nodes, key)) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  const pickAll = (on: boolean) =>
    setPicked((cur) => {
      const next = new Set(cur);
      for (const n of selectable) {
        if (on) next.add(n.key);
        else next.delete(n.key);
      }
      return next;
    });
  const pickedRows = editable(picked);
  const guessesPicked = pickedRows.filter((n) => n.state === "guess");
  const droppablePicked = pickedRows.filter((n) => n.droppable);
  const anyKept = droppablePicked.some((n) => !n.dropped);
  const anyDropped = droppablePicked.some((n) => n.dropped);
  const allOos = pickedRows.length > 0 && pickedRows.every((n) => n.state === "oos");
  const spotKeys = useMemo(() => {
    if (!spot) return null;
    const rows =
      spot === "approve" ? guessesPicked : spot === "drop" ? droppablePicked.filter((n) => !n.dropped) : spot === "keep" ? droppablePicked.filter((n) => n.dropped) : pickedRows;
    return new Set(rows.map((n) => n.key));
  }, [spot, guessesPicked, droppablePicked, pickedRows]);

  useEffect(() => {
    if (!picked.size) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPicked(new Set());
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [picked.size]);

  // ─── Nhóm nào nhận được cả lô (dùng chung cho kéo thả và Chuyển tới…) ─
  /**
   * `head` = tiêu đề đang cầm (kéo chương / một dòng): nhận loại người dùng chọn, nhóm nào cũng nhận. Không có `head` mà nhiều dòng là
   * lô tự chọn (`strict`): chỉ đổi nhóm chung khi nhóm nhận được cả lô. `fits` = thử trước với từng nhóm.
   */
  /** Phần ngoài lượt kéo đang có tiêu đề giữ đúng phần của nó. */
  const ownersOutside = useCallback((keys: readonly string[]) => nodes.filter((n) => n.blockId && n.sectionId === n.mapped && !keys.includes(n.key)), [nodes]);
  /** Kết quả nếu thả `keys` (cầm `head`) vào phần `kind` của nhóm `bin` - để nói trước đúng số mục vào được khi rê vào từng phần. */
  const fitOf = useCallback(
    (keys: string[], head: string | null, bin: SectionBinKey, kind: string) => {
      const res = clusterMovePatch(nodes, keys, { bin, kinds: kindsOfBin(bin, kindIds) }, head ? { key: head, kind } : undefined);
      return { moved: res.moved.length, total: res.moved.length + res.stayed.length, already: res.already.length };
    },
    [nodes, kindIds]
  );
  /** `lot` = lô tự chọn (chỉ nhóm nhận được cả lô); kéo chương / tiêu đề nhóm / một dòng thì nhóm nào nhận được ít nhất một mục là thả được. */
  const planOf = useCallback(
    (keys: string[], head: string | null, lot: boolean) => {
      const fits: DragInfo["fits"] = {};
      const free: NonNullable<DragInfo["free"]> = {};
      const merge: NonNullable<DragInfo["merge"]> = {};
      // Phần đã có chủ: tiêu đề ngoài lượt kéo đang giữ đúng phần của nó
      const owners = ownersOutside(keys);
      const pick: SectionBinKey[] = [];
      const headNode = head ? nodes.find((n) => n.key === head) : undefined;
      const taken = new Set(owners.map((n) => n.mapped));
      for (const b of SECTION_BINS) {
        const kinds = kindsOfBin(b.key, kindIds);
        if (!kinds.length) continue;
        free[b.key] = kinds.filter((k) => !isBlockedKind(taken, k));
        // Phần đã có chủ vẫn nhận thêm được khi người dùng chọn đúng phần đó: gộp chung (nội dung đọc vào phần của tiêu đề giữ)
        const merged = Object.fromEntries(owners.filter((o) => kinds.includes(o.mapped)).map((o) => [o.mapped, [o.number, o.title || t("untitled")].filter(Boolean).join(" ")]));
        if (Object.keys(merged).length) merge[b.key] = merged;
        // Tiêu đề đang cầm đã ở sẵn nhóm thì thử như dòng thường (thả lên tên nhóm không đổi loại của nó)
        const headIn = headNode?.bin === b.key;
        // Thả lên tên nhóm: FlintFlow chỉ tự chọn phần hợp với tiêu đề; không có ⇒ phải chọn phần trong bảng (ước lượng theo phần còn mở)
        const auto = headNode && !headIn ? autoKindOf(headNode, kinds, taken) : null;
        if (headNode && !headIn && !auto) pick.push(b.key);
        const headKind = auto ?? free[b.key]![0] ?? Object.keys(merged)[0];
        const res = clusterMovePatch(nodes, keys, { bin: b.key, kinds }, head && !headIn && headKind ? { key: head, kind: headKind } : undefined);
        fits[b.key] = { moved: res.moved.length, total: res.moved.length + res.stayed.length, already: res.already.length };
      }
      // Gợi ý nhóm cho tiêu đề đang cầm (kéo một dòng / chương): nhóm của mục chuẩn khớp tên và các gợi ý
      const suggested = head ? suggestedBins(nodes.find((n) => n.key === head)) : [];
      return { keys, head, strict: lot, fits, free, merge, pick, suggested };
    },
    [nodes, kindIds, t, ownersOutside]
  );
  /** Lô đang chọn; chọn đúng một chương (tích ô chương) thì coi như cầm chương đó. */
  const selPlan = useMemo(() => {
    const keys = expandClusters(nodes, picked);
    const chapter = keys.find((k) => clusterOf(nodes, k).length === keys.length);
    const head = chapter ?? (keys.length === 1 ? keys[0] : null);
    return planOf(keys, head, !head && keys.length > 1);
  }, [nodes, picked, planOf]);
  /** Bin nhận được cả lô đang chọn (lô tự chọn); `null` = không giới hạn. */
  const selBins = useMemo(
    () => (selPlan.strict ? new Set((Object.keys(selPlan.fits) as SectionBinKey[]).filter((b) => selPlan.fits[b]!.moved === selPlan.fits[b]!.total)) : null),
    [selPlan]
  );

  // ─── Move to… ──────────────────────────────────────────────────
  /** Bảng Chuyển tới… đang mở cho lô tự chọn đang chọn (không phải một dòng / một chương). */
  const lotPick = !!move && !!selBins && move.keys.length > 1;
  const pickerOptions = useMemo((): PickerOption[] => {
    if (!move) return [];
    const notRead = [
      { target: UNMAPPED, label: t("target.unmapped"), group: t("move.notRead") },
      { target: "oos", label: t("target.oos"), group: t("move.notRead") },
    ];
    // Lô tự chọn: mỗi dòng tự vào đúng phần của nó trong nhóm (như thả) ⇒ chỉ chọn nhóm, đúng tên ở cột phải; chỉ nhóm nhận được cả lô
    if (lotPick) return [...[...selBins!].map((b) => ({ target: `${BIN_TARGET}${b}`, label: ta(`bins.${b}`), group: ta("storeLabel") })), ...notRead];
    const one = move.keys.length === 1 ? byKey.get(move.keys[0]) : undefined;
    // Cùng luật với kéo thả: ẩn phần làm nội dung in hai lần; phần đã có tiêu đề khác giữ vẫn chọn được = gộp chung (ghi rõ)
    const owners = ownersOutside(move.keys);
    const taken = new Set(owners.map((n) => n.mapped));
    const ownerOf = new Map(owners.map((n) => [n.mapped, [n.number, n.title || t("untitled")].filter(Boolean).join(" ")]));
    const allowed = (id: string) => ownerOf.has(id) || !isBlockedKind(taken, id);
    const hint = (id: string) => (ownerOf.has(id) ? t("mergeWith", { title: ownerOf.get(id)! }) : undefined);
    const suggestions = (one?.alternatives ?? [])
      .filter((a) => allowed(a.section_id))
      .map((a) => ({ target: a.section_id, label: labelOf(a.section_id), hint: hint(a.section_id), suggested: true, group: t("move.suggestions") }));
    // Xếp theo đúng các nhóm ở cột phải (cùng tên), không theo nhóm của màn đổi mẫu
    const groups = SECTION_BINS.flatMap((b) =>
      kindsOf(b.key)
        .filter((k) => allowed(k.id))
        .map((k) => ({ target: k.id, label: k.label, hint: hint(k.id), sub: k.sub, group: ta(`bins.${b.key}`) }))
    );
    return [...suggestions, ...groups, ...notRead];
  }, [move, byKey, labelOf, kindsOf, t, ta, lotPick, selBins, ownersOutside]);
  const openMove = (key: string, anchor: HTMLElement) => setMove({ keys: picked.has(key) ? [...picked] : [key], anchor });

  // ─── Kéo thả ───────────────────────────────────────────────────
  const startDrag = (node: DocNode, e: React.DragEvent<HTMLDivElement>) => {
    if (locked) return e.preventDefault();
    const many = picked.has(node.key);
    const { keys, head, strict, fits, free, merge, pick, suggested } = many ? selPlan : planOf(clusterOf(nodes, node.key), node.group ? null : node.key, false);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DRAG_MIME, node.key);
    attachDragGhost(e.dataTransfer, { tone: many && picked.size > 1 ? "ok" : node.state, number: node.number, title: node.title, more: keys.length - 1 });
    // Đổi giao diện ở khung hình sau: đổi DOM ngay trong dragstart làm trình duyệt huỷ lượt kéo
    requestAnimationFrame(() => setDrag({ keys, head, kinds: keys.length === 1 || !!head, strict, fits, free, merge, pick, suggested, fitFor: (bin, kind) => fitOf(keys, head, bin, kind) }));
  };
  const endDrag = () => {
    setDrag(null);
    setOver(null);
  };
  const dropOn = (target: DropTarget, kind: string | null) => {
    const d = drag;
    endDrag();
    if (!d) return;
    if (target === "oos" || target === UNMAPPED) {
      const res = clusterMovePatch(nodes, d.keys, target);
      void commit(res.patch, d.keys.length > 1 ? { text: t("toast.moved", { moved: res.moved.length, total: res.moved.length, bin: t(`target.${target}`) }), undo: undoPatch(res.moved) } : undefined);
      return;
    }
    if (!kind && d.pick?.includes(target)) {
      setToast({ text: t("toast.pickPart", { title: (d.head && byKey.get(d.head)?.title) || t("untitled"), bin: ta(`bins.${target}`) }) });
      return;
    }
    moveToBin(d.keys, target, d.head, kind);
  };
  /**
   * Đưa dòng vào một nhóm (thả hoặc Chuyển tới…). `head` = tiêu đề đang cầm: nhận đúng loại người dùng chọn (`kind`); thả lên tên nhóm
   * (không chọn loại) mà tiêu đề đã ở sẵn nhóm đó thì để nguyên, chưa ở thì nhận loại đầu tiên còn trống của nhóm. Dòng đã ở sẵn được
   * báo "đã ở trong nhóm" thay vì gửi lại (gửi lại từng đổi loại, sinh tiêu đề lặp).
   */
  const moveToBin = (keys: string[], bin: SectionBinKey, head: string | null, kind: string | null) => {
    const kinds = kindsOfBin(bin, kindIds);
    if (!kinds.length) return;
    const headNode = head ? byKey.get(head) : undefined;
    const used = new Set(ownersOutside(keys).map((n) => n.mapped));
    // Không chọn phần: chỉ lấy phần hợp với tiêu đề (đang mang, gợi ý, mục chuẩn); không có thì tiêu đề ở lại, không gán bừa
    const headKind = kind ?? (headNode && headNode.bin !== bin ? autoKindOf(headNode, kinds, used) : null);
    const res = clusterMovePatch(nodes, keys, { bin, kinds }, head && headKind ? { key: head, kind: headKind } : undefined);
    const binLabel = ta(`bins.${bin}`);
    const alreadyText = res.already.length > 0 && t("toast.already", { count: res.already.length, names: res.already.map((n) => n.title || t("untitled")).join(", "), bin: binLabel });
    if (!res.patch.length) {
      if (alreadyText) setToast({ text: alreadyText });
      return;
    }
    const total = res.moved.length + res.stayed.length;
    // Ở lại: gom theo lý do - chỗ hợp đã có tiêu đề khác giữ (nói tên), hoặc nhóm không có phần hợp
    const noFit = res.stayed.filter((n) => !res.blockedBy[n.key]);
    const heldBy = new Map<string, string[]>();
    for (const n of res.stayed) if (res.blockedBy[n.key]) heldBy.set(res.blockedBy[n.key], [...(heldBy.get(res.blockedBy[n.key]) ?? []), n.title || t("untitled")]);
    const stayedText = [
      ...(noFit.length ? [t("toast.stayed", { count: noFit.length, names: noFit.map((n) => n.title || t("untitled")).join(", ") })] : []),
      ...[...heldBy].map(([holder, names]) => t("toast.stayedHeld", { count: names.length, names: names.join(", "), holder })),
    ].join(" ");
    // Một dòng, không có gì ở lại / ở sẵn ⇒ không cần báo (như đổi loại thường)
    // Thả tiêu đề vào nhóm khác gợi ý: vẫn cho (AI có thể đoán sai) nhưng nói ra, kèm Hoàn tác - không để hỏng âm thầm
    const hint = headNode && res.moved.includes(headNode) ? suggestedBins(headNode) : [];
    const offText =
      hint.length > 0 && !hint.includes(bin) && t("toast.offSuggestion", { title: headNode!.title || t("untitled"), groups: hint.map((b) => ta(`bins.${b}`)).join(", "), bin: binLabel });
    const quiet = keys.length === 1 && !res.stayed.length && !res.already.length && !offText;
    void commit(
      res.patch,
      quiet
        ? undefined
        : {
            text: (
              <>
                {offText && <>{offText} </>}
                {(!offText || keys.length > 1) && t("toast.moved", { moved: res.moved.length, total, bin: binLabel })}
                {stayedText && <> {stayedText}</>}
                {alreadyText && <> {alreadyText}</>}
              </>
            ),
            undo: undoPatch(res.moved),
          }
    );
  };

  const guesses = nodes.filter((n) => n.state === "guess");
  const unsure = nodes.filter((n) => n.state === "none");
  const selecting = picked.size > 0;

  return (
    <div ref={wrapRef} className="relative grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-label={t("title")} className="relative flex min-w-0 flex-col gap-2.5">
        {/* Ngôn ngữ là lựa chọn cho cả tài liệu, không phải công cụ trên cây ⇒ đứng trên tiêu đề cây */}
        {!raw && skeletonLanguage && <div className="mb-1.5">{skeletonLanguage}</div>}
        {/* Đầu khung */}
        <div className="flex min-h-7 items-center gap-3">
          <h3 className="flex items-baseline gap-2 text-body font-bold text-on-surface">
            {t("title")}
            <span className="text-caption font-normal text-on-surface-muted">{t("sections", { count: nodes.filter((n) => !n.added).length })}</span>
          </h3>
          {pinnedBin && !raw && (
            <button type="button" onClick={() => setPinnedBin(null)} className="cursor-pointer text-caption font-bold text-primary hover:underline">
              {ta("showAll")}
            </button>
          )}
          {!raw &&
            (needCount > 0 ? (
              <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-caption font-semibold whitespace-nowrap text-on-surface-variant">
                <Switch checked={only} onChange={setOnly} />
                {t("onlyNeedsLook")}
              </label>
            ) : (
              <span className="ml-auto text-caption text-on-surface-muted">{t("noneToLook")}</span>
            ))}
        </div>
        {!raw && (
          <>
            {/* Ô tìm sát cây, chip đề xuất / cần phân loại cùng hàng. Dùng lại / Soạn mới nội dung có sẵn: chỉ qua thanh tối (chọn mục
                hoặc Chọn tất cả rồi bấm) - một cách làm duy nhất */}
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="min-w-[240px] flex-1">
                <SearchInput value={query} onChange={setQuery} label={t("search")} placeholder={t("search")} />
              </div>
              {(guesses.length > 0 || unsure.length > 0) && (
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {/* Cần phân loại (đỏ, như vệt dòng): bấm để tới mục đầu tiên */}
                  {/* Màu chỉ ở ô vuông, đúng màu vệt trên cây (MARK_TONE); chữ trung tính - không thêm nền màu riêng */}
                  {unsure.length > 0 && (
                    <button
                      type="button"
                      onClick={() => reveal(unsure.map((n) => n.key))}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-full px-2 py-[3px] text-caption font-semibold whitespace-nowrap text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface"
                    >
                      <span aria-hidden className={`inline-block size-2.5 rounded-[3px] ${MARK_TONE.none}`} />
                      {t("unsure", { count: unsure.length })}
                    </button>
                  )}
                  {/* Được đề xuất: duyệt cả lô */}
                  {guesses.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 px-1 text-caption font-semibold whitespace-nowrap text-on-surface-variant">
                      <span aria-hidden className={`inline-block size-2.5 rounded-[3px] ${MARK_TONE.guess}`} />
                      {t("guesses", { count: guesses.length })}
                    </span>
                  )}
                  {guesses.length > 0 && !readOnly && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => approve(guesses)}
                      className="cursor-pointer rounded-full bg-primary-soft px-2.5 py-[3px] text-caption font-bold whitespace-nowrap text-primary hover:bg-primary-fixed disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {t("approveAll")}
                    </button>
                  )}
                </span>
              )}
            </div>
            {legend && (guesses.length > 0 || unsure.length > 0) && (
              <div className="flex items-center gap-2 rounded-control bg-primary-soft py-2 pr-2 pl-2.5 text-caption text-on-surface-variant">
                <Icon name="info" size={16} className="shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">
                  <span aria-hidden className={`mr-1 ml-0.5 inline-block size-2.5 rounded-[3px] align-[-1px] ${MARK_TONE.guess}`} />
                  {t("legendGuess")}
                  <span aria-hidden className={`mr-1 ml-2.5 inline-block size-2.5 rounded-[3px] align-[-1px] ${MARK_TONE.none}`} />
                  {t("legendNone")} - {t("legendText")}
                </span>
                <button type="button" aria-label={t("hide")} title={t("hide")} onClick={() => setLegend(false)} className="grid size-6 shrink-0 cursor-pointer place-items-center rounded-md text-on-surface-muted hover:bg-on-surface/5 hover:text-on-surface">
                  <Icon name="close" size={14} />
                </button>
              </div>
            )}
          </>
        )}

        {/* Trang tài liệu */}
        <div className="relative rounded-card bg-surface-container-lowest shadow-[0_1px_2px_rgba(30,25,60,0.06),0_10px_30px_-14px_rgba(30,25,60,0.22)]">
          <div ref={paperRef} data-testid="absorb-paper" className={`rounded-card ${locked && raw ? "pointer-events-none" : ""}`}>
            {!raw && selectable.length > 0 && (
              <div className={`sticky top-0 z-[5] flex items-center gap-2.5 rounded-t-card bg-surface-container-lowest px-6 pt-3 pb-2 sm:pl-8 ${STICKY_FADE}`}>
                {!readOnly && (
                  <label className="inline-flex cursor-pointer items-center gap-2.5 text-[13px] font-bold text-on-surface">
                    <PickBox checked={pickedShown === selectable.length} indeterminate={pickedShown > 0} onChange={pickAll} label={t("selectAll")} />
                    {t("selectAll")}
                    <span className="font-medium text-on-surface-muted">· {shown.length < nodes.length ? t("selectAllShown", { count: selectable.length }) : t("selectAllCount", { count: selectable.length })}</span>
                  </label>
                )}
              </div>
            )}
            <div className={`flex flex-col px-6 pb-6 sm:px-8 ${raw ? "pt-6" : "pt-1"}`}>
              {chapters.length === 0 && <p className="py-4 text-caption text-on-surface-muted">{t("empty")}</p>}
              {chapters.map(({ head, rows }, ci) => {
                const headShown = !!head && rows[0] === head;
                const headPicked = headShown && clusterOf(nodes, head.key).every((k) => picked.has(k));
                const lifted = headShown && !raw && !locked && (headPicked || liftChapter === head.key);
                return (
                  <div
                    key={head?.key ?? `free-${ci}`}
                    className={`-mx-3 rounded-card px-3 pb-1 transition-[background-color,box-shadow,transform] duration-150 ${ci > 0 ? "mt-3" : ""} ${
                      headPicked ? "bg-primary-soft" : lifted ? "-translate-y-px bg-surface-container-lowest shadow-[0_1px_2px_rgba(25,24,23,0.06),0_8px_24px_rgba(25,24,23,0.10)]" : ""
                    }`}
                  >
                    {head && !headShown && <p className="px-3 pt-1.5 pb-0.5 text-[15px] font-bold text-on-surface-muted">{[head.number, head.title].filter(Boolean).join(" ")}</p>}
                    {rows.map((n) => {
                      const cluster = clusterOf(nodes, n.key);
                      const kids = kidsOf(nodes, n.key).filter((k) => !k.added).length;
                      const some = cluster.some((k) => picked.has(k));
                      const all = cluster.every((k) => picked.has(k));
                      const dim = (spotKeys && !spotKeys.has(n.key)) || (activeBin !== null && n.bin !== activeBin) || (!!drag && drag.keys.includes(n.key));
                      return (
                        <DocRow
                          key={n.key}
                          node={n}
                          depth={Math.min(Math.max(n.level - top, 0), 3)}
                          kids={kids}
                          raw={raw}
                          hollow={scan.cut.has(n.key)}
                          picked={all && cluster.length > 0}
                          indeterminate={some && !all}
                          selecting={selecting}
                          locked={locked}
                          dim={dim}
                          inLiftedChapter={lifted}
                          inheritDrop={headShown && n !== head && !!head.dropped && !head.empty && !!n.dropped && !!head.headingOnly === !!n.headingOnly}
                          where={whereOf(n)}
                          onToggle={(on) => toggle(n.key, on)}
                          onMove={(anchor) => openMove(n.key, anchor)}
                          onDragStart={(e) => startDrag(n, e)}
                          onDragEnd={endDrag}
                          inLiftedGroup={!!liftGroupKeys?.has(n.key) && !lifted}
                          onHover={(on) => {
                            setHintBin(on && !raw ? n.bin : null);
                            // Mục có mục con: kéo là kéo cả cụm ⇒ rê vào thì cả cụm cùng nổi (chương nổi cả khối, mục cấp dưới nổi các dòng của cụm)
                            if (n === head && kids > 0) setLiftChapter(on ? n.key : null);
                            else if (kids > 0) setLiftGroup(on ? n.key : null);
                          }}
                          rowRef={(el) => {
                            if (el) rowRefs.current.set(n.key, el);
                            else rowRefs.current.delete(n.key);
                          }}
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
          {/* Đường cắt: chạy dọc trang trong lúc tách mục */}
          {scan.scanning && (
            <div ref={cutLineRef} aria-hidden className="pointer-events-none absolute inset-x-0 top-0 will-change-transform">
              <div className="absolute inset-x-0 -top-10 h-10 bg-gradient-to-b from-transparent to-primary/10" />
              <div className="absolute inset-x-0 top-0 h-[2px] bg-primary/70" />
              <span className="absolute -top-[5px] left-2 h-3 w-3 rounded-full bg-primary" />
            </div>
          )}
        </div>
      </section>

      <UnderstandColumn
        totals={totals}
        countIn={countIn}
        playing={scan.playing}
        reduceMotion={!!scan.reduceMotion}
        onSkip={scan.finish}
        onReplay={scan.replay}
        activeBin={activeBin}
        pinnedBin={pinnedBin}
        hintBin={hintBin}
        onFocusBin={(b, scroll) => {
          if (raw) return;
          setFocusBin(b);
          if (b && scroll) scrollToBin(b);
        }}
        onPinBin={(b) => {
          if (raw) return;
          if (pinnedBin !== b) scrollToBin(b);
          setPinnedBin((p) => (p === b ? null : b));
        }}
        chipRef={(bin, el) => {
          if (el) chipRefs.current.set(bin, el);
          else chipRefs.current.delete(bin);
        }}
        drag={drag}
        over={over}
        kindsOf={kindsOf}
        onDragOver={(target, kind) => setOver({ target, kind })}
        onDrop={dropOn}
      />

      {/* Lớp mảnh bay: dòng tách khỏi trang, nhấc lên, bay vòng cung rồi thu vào icon của nhóm */}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-10 overflow-visible">
        {scan.pieces.map((p) => {
          const tx = p.to.x - p.w / 2;
          const ty = p.to.y - p.h / 2;
          const arc = Math.min(p.from.y, ty) - 60;
          return (
            <motion.div
              key={`piece-${scan.round}-${p.id}`}
              className="absolute top-0 left-0 rounded-inner bg-surface-container-lowest shadow-[0_12px_32px_-8px_rgba(60,50,140,0.35)]"
              style={{ width: p.w, height: p.h }}
              initial={{ x: p.from.x, y: p.from.y, scale: 1, opacity: 1, rotate: 0 }}
              animate={{
                x: [p.from.x, p.from.x + 10, (p.from.x + tx) / 2 + 40, tx],
                y: [p.from.y, p.from.y - 10, arc, ty],
                scale: [1, 1.04, 0.55, 0.08],
                rotate: [0, -1.5, 1, 0],
                opacity: [1, 1, 1, 0],
              }}
              transition={{ duration: FLIGHT_S, ease: EASE_OUT, times: [0, 0.16, 0.6, 1] }}
              onAnimationComplete={() => scan.land(p)}
            >
              <DocRow node={p.row} depth={0} raw />
            </motion.div>
          );
        })}
      </div>

      {/* Thanh tối: như màn đổi mẫu */}
      {!readOnly && !raw && selecting && (
        <div className="fixed bottom-5 left-1/2 z-40 -translate-x-1/2" onMouseLeave={() => setSpot(null)}>
          <SelectionBar label={t("selected", { count: picked.size })} onClear={() => setPicked(new Set())}>
            {guessesPicked.length > 0 && (
              <SelAction tone="ok" spotHover disabled={busy} onSpot={(on) => setSpot(on ? "approve" : null)} onClick={() => approve(guessesPicked)}>
                {t("action.approve", { count: guessesPicked.length })}
              </SelAction>
            )}
            {/* Lô thuộc nhiều nhóm, không nhóm nào nhận được cả lô ⇒ ẩn (Ngoài phạm vi vẫn có nút riêng) */}
            {selBins?.size !== 0 && (
              <SelAction
                tone={guessesPicked.length ? "plain" : "ok"}
                check={false}
                spotHover
                disabled={busy || pickedRows.length === 0}
                onSpot={(on) => setSpot(on ? "move" : null)}
                onClick={() => {
                  const anchor = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
                  setMove({ keys: [...picked], anchor });
                }}
              >
                {t("action.move")}
              </SelAction>
            )}
            {/* Chọn lẫn mục đang dùng lại và mục đã soạn mới ⇒ hiện cả hai nút */}
            {anyKept && (
              <SelAction
                tone="plain"
                spotHover
                disabled={busy}
                onSpot={(on) => setSpot(on ? "drop" : null)}
                onClick={() => void dropText([...new Set([...droppedKeys, ...droppablePicked.map((n) => n.key)])])}
              >
                {t("action.drop")}
              </SelAction>
            )}
            {anyDropped && (
              <SelAction
                tone="plain"
                spotHover
                disabled={busy}
                onSpot={(on) => setSpot(on ? "keep" : null)}
                onClick={() => {
                  const sel = new Set(droppablePicked.map((n) => n.key));
                  void dropText(droppedKeys.filter((k) => !sel.has(k)));
                }}
              >
                {t("action.keep")}
              </SelAction>
            )}
            <SelAction
              tone="plain"
              spotHover
              disabled={busy || pickedRows.length === 0}
              onSpot={(on) => setSpot(on ? "oos" : null)}
              onClick={() => void commit(pickedRows.map((n) => ({ block_id: n.blockId!, scope: allOos ? ("in_scope" as const) : ("out_of_scope" as const) })))}
            >
              {allOos ? t("action.inScope") : t("action.oos")}
            </SelAction>
          </SelectionBar>
        </div>
      )}

      {move && (
        <MoveToPicker
          title={move.keys.length === 1 ? t("move.titleOne", { title: byKey.get(move.keys[0])?.title ?? "" }) : t("move.titleMany", { count: editable(move.keys).length })}
          options={pickerOptions}
          anchor={move.anchor}
          searchLabel={t("move.search")}
          onPick={(target) => {
            const keys = move.keys;
            const bin = target.startsWith(BIN_TARGET) ? (target.slice(BIN_TARGET.length) as SectionBinKey) : undefined;
            setMove(null);
            // Lô tự chọn vào một nhóm: mỗi dòng giữ đúng phần của nó trong nhóm (như thả), không ép cả lô về một phần
            if (bin) {
              moveToBin(selPlan.keys, bin, null, null);
              return;
            }
            // Chọn đúng loại tiêu đề đang mang ⇒ không đổi gì, nói ra thay vì gửi lại
            const same = keys.length === 1 ? byKey.get(keys[0]) : undefined;
            if (same && same.mapped === target && same.sectionId === target && same.state !== "guess") {
              setToast({ text: t("toast.already", { count: 1, names: same.title || t("untitled"), bin: labelOf(target) }) });
              return;
            }
            setKind(keys, target);
          }}
          onClose={() => setMove(null)}
        />
      )}

      {toast && (
        // Nền sáng như các thẻ của màn; thanh chọn mục đang hiện (cùng đáy màn hình) ⇒ đứng trên thanh, không đè
        <div role="status" aria-live="polite" className={`fixed left-1/2 z-[70] flex max-w-[620px] -translate-x-1/2 items-center gap-3.5 rounded-card bg-surface-container-lowest py-2.5 pr-3 pl-4 text-[13px] leading-normal text-on-surface shadow-[0_2px_6px_rgba(25,24,23,0.08),0_12px_32px_-8px_rgba(25,24,23,0.22)] ${!readOnly && !raw && selecting ? "bottom-24" : "bottom-6"}`}>
          <span className="flex min-w-0 flex-col gap-0.5">
            {toast.title && <span className="font-bold">{toast.title}</span>}
            <span>{toast.text}</span>
          </span>
          {toast.reveal && toast.reveal.length > 0 && <ToastButton onClick={() => reveal(toast.reveal!, true)}>{t("toast.viewOverlap")}</ToastButton>}
          {toast.undo && toast.undo.length > 0 && (
            <ToastButton
              onClick={() => {
                const undo = toast.undo!;
                setToast(null);
                void commit(undo);
              }}
            >
              {t("toast.undo")}
            </ToastButton>
          )}
          {toast.retry && (
            <ToastButton
              onClick={() => {
                const retry = toast.retry!;
                setToast(null);
                if ("keys" in retry) void dropText(retry.keys);
                else void commit(retry.patch, retry.after);
              }}
            >
              {t("toast.retry")}
            </ToastButton>
          )}
          <button type="button" aria-label={t("toast.close")} onClick={() => setToast(null)} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-on-surface-muted hover:bg-on-surface/5 hover:text-on-surface">
            <Icon name="close" size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

function ToastButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 cursor-pointer rounded-md px-1.5 py-1 font-bold text-primary hover:bg-primary-soft">
      {children}
    </button>
  );
}
