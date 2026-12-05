"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import SearchInput from "@/components/ui/SearchInput";
import { STICKY_FADE } from "@/components/ui/sticky-styles";
import { useSectionOptions } from "@/components/org-template/mapping-review";
import { CONTENT_SLOTS } from "@/lib/constants/content-slots";
import { plainHeading } from "@/lib/constants/fpt-sections";
import type { SectionBinKey } from "@/lib/section-bins";
import type { MappingHeadingPatch } from "@/types/import";
import { PickBox, SelAction, SelectionBar, Switch } from "../template-migration/review/controls";
import { fillGroups } from "../template-migration/review/fill-groups";
import MoveToPicker, { type PickerOption } from "../template-migration/review/MoveToPicker";
import { fold } from "../template-migration/review-model";
import DocRow from "./doc-row";
import { attachDragGhost, DRAG_MIME } from "./doc-drag";
import { clusterMovePatch, clusterOf, expandClusters, kidsOf, kindsOfBin, minLevel, undoPatch, type DocNode } from "./doc-tree";
import UnderstandColumn, { type BinTotals, type DropTarget, type KindOption } from "./understand-column";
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
interface DragState {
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
  const tg = useTranslations("mode1.templateMigration.review.fill.groups");
  const options = useSectionOptions();
  const wrapRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const cutLineRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const chipRefs = useRef(new Map<SectionBinKey, HTMLElement>());

  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [only, setOnly] = useState(false);
  const [query, setQuery] = useState("");
  const [legend, setLegend] = useState(true);
  const [move, setMove] = useState<{ keys: string[]; anchor: HTMLElement } | null>(null);
  const [spot, setSpot] = useState<SelKind | null>(null);
  const [liftChapter, setLiftChapter] = useState<string | null>(null);
  const [hintBin, setHintBin] = useState<SectionBinKey | null>(null);
  const [focusBin, setFocusBin] = useState<SectionBinKey | null>(null);
  const [pinnedBin, setPinnedBin] = useState<SectionBinKey | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [over, setOver] = useState<{ target: DropTarget; kind: string | null } | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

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

  // ─── Dòng đang hiện ────────────────────────────────────────────
  const top = minLevel(nodes);
  const shown = useMemo(
    () =>
      nodes.filter((n) => {
        if (raw) return !n.added;
        if (pinnedBin && n.bin !== pinnedBin) return false;
        if (only && n.state !== "guess" && n.state !== "none") return false;
        if (query.trim() && !fold(`${n.number} ${n.title}`).includes(fold(query))) return false;
        return true;
      }),
    [nodes, raw, pinnedBin, only, query]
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
  const droppableKeys = nodes.filter((n) => n.droppable).map((n) => n.key);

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
  const allOos = pickedRows.length > 0 && pickedRows.every((n) => n.state === "oos");
  const spotKeys = useMemo(() => {
    if (!spot) return null;
    const rows = spot === "approve" ? guessesPicked : spot === "drop" || spot === "keep" ? droppablePicked : pickedRows;
    return new Set(rows.map((n) => n.key));
  }, [spot, guessesPicked, droppablePicked, pickedRows]);

  useEffect(() => {
    if (!picked.size) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setPicked(new Set());
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [picked.size]);

  // ─── Move to… ──────────────────────────────────────────────────
  const pickerOptions = useMemo((): PickerOption[] => {
    if (!move) return [];
    const one = move.keys.length === 1 ? byKey.get(move.keys[0]) : undefined;
    const suggestions = (one?.alternatives ?? []).map((a) => ({ target: a.section_id, label: labelOf(a.section_id), suggested: true, group: t("move.suggestions") }));
    const groups = fillGroups(
      options.filter((o) => o.id !== UNMAPPED && !o.id.startsWith("group:")),
      ""
    ).flatMap((g) => g.kinds.map((k) => ({ target: k.id, label: k.label, sub: !!k.parent, group: tg(g.key) })));
    return [...suggestions, ...groups, { target: UNMAPPED, label: t("target.unmapped"), group: t("move.notRead") }, { target: "oos", label: t("target.oos"), group: t("move.notRead") }];
  }, [move, byKey, labelOf, options, t, tg]);
  const openMove = (key: string, anchor: HTMLElement) => setMove({ keys: picked.has(key) ? [...picked] : [key], anchor });

  // ─── Kéo thả ───────────────────────────────────────────────────
  const startDrag = (node: DocNode, e: React.DragEvent<HTMLDivElement>) => {
    if (locked) return e.preventDefault();
    const many = picked.has(node.key);
    const keys = many ? expandClusters(nodes, picked) : clusterOf(nodes, node.key);
    const head = !many && !node.group ? node.key : null;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DRAG_MIME, node.key);
    attachDragGhost(e.dataTransfer, { tone: many && picked.size > 1 ? "ok" : node.state, number: node.number, title: node.title, more: keys.length - 1 });
    // Đổi giao diện ở khung hình sau: đổi DOM ngay trong dragstart làm trình duyệt huỷ lượt kéo
    requestAnimationFrame(() => setDrag({ keys, head, kinds: keys.length === 1 || !!head }));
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
    const kinds = kindsOfBin(target, kindIds);
    const chosen = kind ?? kinds[0];
    if (!chosen) return;
    if (d.keys.length === 1) {
      setKind(d.keys, chosen);
      return;
    }
    const res = clusterMovePatch(nodes, d.keys, { bin: target, kinds }, d.head ? { key: d.head, kind: chosen } : undefined);
    const total = res.moved.length + res.stayed.length;
    const names = res.stayed.map((n) => n.title).join(", ");
    void commit(res.patch, {
      text: (
        <>
          {t("toast.moved", { moved: res.moved.length, total, bin: ta(`bins.${target}`) })}
          {res.stayed.length > 0 && <> {t("toast.stayed", { count: res.stayed.length, names })}</>}
        </>
      ),
      undo: undoPatch(res.moved),
    });
  };

  const guesses = nodes.filter((n) => n.state === "guess");
  const unsure = nodes.filter((n) => n.state === "none");
  const selecting = picked.size > 0;

  return (
    <div ref={wrapRef} className="relative grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
      <section aria-label={t("title")} className="relative flex min-w-0 flex-col gap-2.5">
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
          {!raw && (
            <label className="ml-auto inline-flex cursor-pointer items-center gap-1.5 text-caption font-semibold whitespace-nowrap text-on-surface-variant">
              <Switch checked={only} onChange={setOnly} />
              {t("onlyNeedsLook")}
            </label>
          )}
        </div>
        {!raw && (
          <>
            <SearchInput value={query} onChange={setQuery} label={t("search")} placeholder={t("search")} />
            <div className="flex flex-wrap items-center gap-2.5">
              {!readOnly && droppableKeys.length > 0 && (
                <>
                  <span className="text-caption whitespace-nowrap text-on-surface-variant">{t("textInFile")}</span>
                  <span className="inline-flex gap-0.5 rounded-control bg-surface-container-high p-[3px]">
                    {([false, true] as const).map((drop) => {
                      const on = drop ? droppedKeys.length === droppableKeys.length : droppedKeys.length === 0;
                      return (
                        <button
                          key={String(drop)}
                          type="button"
                          aria-pressed={on}
                          disabled={busy}
                          onClick={() => void dropText(drop ? droppableKeys : [])}
                          className={`cursor-pointer rounded-inner px-[11px] py-[5px] text-caption font-bold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60 ${on ? "bg-surface-container-lowest text-on-surface shadow-[0_1px_2px_rgba(25,24,23,0.12)]" : "text-on-surface-variant hover:text-on-surface"}`}
                        >
                          {drop ? t("dropAll") : t("keepAll")}
                        </button>
                      );
                    })}
                  </span>
                </>
              )}
              {skeletonLanguage}
              {(guesses.length > 0 || unsure.length > 0) && (
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {/* Cần phân loại (đỏ, như vệt dòng): bấm để tới mục đầu tiên */}
                  {unsure.length > 0 && (
                    <button
                      type="button"
                      onClick={() => reveal(unsure.map((n) => n.key))}
                      className="inline-flex cursor-pointer items-center rounded-full bg-error-container px-2.5 py-[3px] text-caption font-bold whitespace-nowrap text-on-error-container hover:underline"
                    >
                      {t("unsure", { count: unsure.length })}
                    </button>
                  )}
                  {/* Được đề xuất (vàng): duyệt cả lô */}
                  {guesses.length > 0 && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-gold-soft px-2.5 py-[3px] text-caption font-bold whitespace-nowrap text-accent-gold-text">
                      {t("guesses", { count: guesses.length })}
                      {!readOnly && (
                        <button type="button" disabled={busy} onClick={() => approve(guesses)} className="cursor-pointer font-bold text-primary hover:underline disabled:opacity-50">
                          · {t("approveAll")}
                        </button>
                      )}
                    </span>
                  )}
                </span>
              )}
            </div>
            {legend && (guesses.length > 0 || unsure.length > 0) && (
              <div className="flex items-center gap-2 rounded-control bg-primary-soft py-2 pr-2 pl-2.5 text-caption text-on-surface-variant">
                <Icon name="info" size={16} className="shrink-0 text-primary" />
                <span className="min-w-0 flex-1 truncate">
                  <span aria-hidden className="mr-1 ml-0.5 inline-block size-2.5 rounded-[3px] bg-accent-gold-soft align-[-1px] shadow-[inset_0_0_0_1px_rgba(0,0,0,0.08)]" />
                  {t("legendGuess")}
                  <span aria-hidden className="mr-1 ml-2.5 inline-block size-2.5 rounded-[3px] bg-error-container align-[-1px]" />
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
                          onToggle={(on) => toggle(n.key, on)}
                          onMove={(anchor) => openMove(n.key, anchor)}
                          onDragStart={(e) => startDrag(n, e)}
                          onDragEnd={endDrag}
                          onHover={(on) => {
                            setHintBin(on && !raw ? n.bin : null);
                            if (n === head && kids > 0) setLiftChapter(on ? n.key : null);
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
        drag={drag ? { kinds: drag.kinds } : null}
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
            {droppablePicked.length > 0 && (
              <SelAction
                tone="plain"
                spotHover
                disabled={busy}
                onSpot={(on) => setSpot(on ? (anyKept ? "drop" : "keep") : null)}
                onClick={() => {
                  const sel = new Set(droppablePicked.map((n) => n.key));
                  void dropText(anyKept ? [...new Set([...droppedKeys, ...sel])] : droppedKeys.filter((k) => !sel.has(k)));
                }}
              >
                {anyKept ? t("action.drop") : t("action.keep")}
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
            setMove(null);
            setKind(keys, target);
          }}
          onClose={() => setMove(null)}
        />
      )}

      {toast && (
        <div role="status" aria-live="polite" className="fixed bottom-6 left-1/2 z-[70] flex max-w-[620px] -translate-x-1/2 items-center gap-3.5 rounded-control bg-inverse-surface py-2.5 pr-3 pl-4 text-[13px] leading-normal text-inverse-on-surface shadow-[0_8px_24px_rgba(0,0,0,0.25)]">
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
          <button type="button" aria-label={t("toast.close")} onClick={() => setToast(null)} className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-inverse-on-surface/70 hover:bg-white/10">
            <Icon name="close" size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

function ToastButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 cursor-pointer rounded-md px-1.5 py-1 font-bold text-primary-fixed hover:bg-white/10">
      {children}
    </button>
  );
}
