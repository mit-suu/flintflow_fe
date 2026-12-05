"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import SearchInput from "@/components/ui/SearchInput";
import type { Migration } from "@/types/template-migration";
import { aiRequests, approveRequests, binItems, buildDoc, changedKeys, dropOf, fold, revertRequests, templateStyleVars, type Bin, type ReviewRequest, type SourceCardModel } from "../review-model";
import { HintBox, Switch, toggled } from "./controls";
import JumpButtons from "./JumpButtons";
import MoveToPicker, { type PickerOption } from "./MoveToPicker";
import SourceCards from "./SourceCards";
import { SOURCE_DROP, type DropHandlers } from "./drop-zone";
import { beginPointerDrag } from "./pointer-drag";
import TemplateDoc from "./TemplateDoc";

interface PlaceTabProps {
  migration: Migration;
  cards: SourceCardModel[];
  busy: boolean;
  /** Gửi thao tác; trả lần đổi mẫu mới nhất (`null` = lỗi, hook đã báo). */
  run: (requests: ReviewRequest[]) => Promise<Migration | null>;
  flashGuess: boolean;
}

const FLASH_MS = 2200;
/** Thông báo "chưa trả về được chỗ cũ" hiện bao lâu. */
/** Rê thẻ đang kéo lên nút nhảy bao lâu thì tự cuộn tới phần cuối. */
const HOVER_JUMP_MS = 600;

/** Thẻ đang kéo + kéo từ đâu: cột mục cũ (`card`) hay chip bên mẫu mới (`chip`, mới thả về cột mục cũ được). */
interface Dragging {
  group: SourceCardModel[];
  from: "card" | "chip";
}

/** Tab Ghép mục: trái là thẻ mục cũ (kéo được, chọn hàng loạt), phải là mẫu mới trải ra như tài liệu theo style của file mẫu. */
export default function PlaceTab({ migration, cards, busy, run, flashGuess }: PlaceTabProps) {
  const t = useTranslations("mode1.templateMigration.review.place");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlyReview, setOnlyReview] = useState(true);
  const [leftQ, setLeftQ] = useState("");
  const [rightQ, setRightQ] = useState("");
  const [spot, setSpot] = useState<Set<string> | null>(null);
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [picker, setPicker] = useState<{ cards: SourceCardModel[]; anchor: HTMLElement } | null>(null);
  const [flash, setFlash] = useState<{ chip: string | null; node: string | null }>({ chip: null, node: null });
  const [tailSeen, setTailSeen] = useState(false);
  const tailRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const jumpTimer = useRef<{ bin: string; timer: ReturnType<typeof setTimeout> } | null>(null);

  const doc = useMemo(() => buildDoc(migration, cards), [migration, cards]);
  const changed = changedKeys(migration);
  const bins = useMemo(() => ({ keep_custom: binItems(cards, "keep_custom"), drop_from_print: binItems(cards, "drop_from_print") }), [cards]);
  const nameOf = useMemo(() => new Map(doc.map((n) => [n.key, [n.number, n.title].filter(Boolean).join(" ")])), [doc]);
  const targetName = (key: string) => nameOf.get(key) ?? key;
  const keys = new Set(cards.map((c) => c.oldKey));
  const picked = new Set([...selected].filter((k) => keys.has(k)));
  const matches = (q: string) => (text: string) => fold(text).includes(fold(q));
  const leftCards = cards.filter((c) => (!onlyReview || c.status !== "ok") && (!leftQ || matches(leftQ)(`${c.number} ${c.title}`)));
  const review = cards.filter((c) => c.status !== "ok").length;
  const toWrite = doc.filter((n) => n.needsContent).length;

  useEffect(() => {
    const el = tailRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setTailSeen(e.isIntersecting), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(
    () => () => {
      for (const timer of [flashTimer.current, jumpTimer.current?.timer]) if (timer) clearTimeout(timer);
    },
    []
  );

  const flashAt = (next: { chip: string | null; node: string | null }, el: Element | null) => {
    el?.scrollIntoView({ block: "center", behavior: "smooth" });
    setFlash(next);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash({ chip: null, node: null }), FLASH_MS);
  };
  const locate = (card: SourceCardModel) => flashAt({ chip: card.oldKey, node: null }, document.querySelector(`[data-chip="${CSS.escape(card.oldKey)}"]`));
  const jump = (bin: Bin) => flashAt({ chip: null, node: bin }, document.querySelector(`[data-bin="${bin}"]`));
  const jumpToWrite = () => {
    const first = doc.find((n) => n.needsContent);
    if (first) flashAt({ chip: null, node: first.key }, document.querySelector(`[data-node="${CSS.escape(first.key)}"]`));
  };

  const send = async (requests: (ReviewRequest | null)[], clear = false) => {
    const list = requests.filter((r): r is ReviewRequest => r !== null);
    if (!list.length) return;
    if (clear) setSelected(new Set());
    setSpot(null);
    const reverted = list.flatMap((r) => (r.kind === "revert" ? [r.oldKey] : []));
    const latest = await run(list);
    if (!reverted.length || !latest) return;
    // Nháy chip ở chỗ nó vừa về (chỗ ban đầu đã có mục khác thì BE gộp nó vào đúng heading đó, vẫn là chỗ ban đầu)
    requestAnimationFrame(() => {
      const el = document.querySelector(`[data-chip="${CSS.escape(reverted[0])}"]`);
      if (el) flashAt({ chip: reverted[0], node: null }, el);
    });
  };
  const groupOf = (card: SourceCardModel) => (picked.has(card.oldKey) && picked.size > 1 ? cards.filter((c) => picked.has(c.oldKey)) : [card]);
  /** Thả lên cột mục cũ: chỉ thẻ kéo từ chip bên mẫu mới, và chỉ thẻ đã đổi chỗ (trả về gợi ý ban đầu). */
  const canRevert = (d: Dragging | null) => !!d && d.from === "chip" && revertRequests(migration, d.group).length > 0;
  const place = (group: SourceCardModel[], target: string) => {
    if (target === SOURCE_DROP) return void send(revertRequests(migration, group), group.length > 1);
    const requests = group.map((c) => dropOf(migration, c, target)).flatMap((r) => (r.ok ? [r.request] : []));
    void send(requests, group.length > 1);
  };
  const okFor = (d: Dragging, target: string) => (target === SOURCE_DROP ? canRevert(d) : d.group.some((c) => dropOf(migration, c, target).ok));

  const stopJump = () => {
    if (jumpTimer.current) clearTimeout(jumpTimer.current.timer);
    jumpTimer.current = null;
  };
  const endDrag = () => {
    stopJump();
    setDragging(null);
    setOver(null);
  };
  /** Bấm giữ rồi rê thẻ (cột trái) hoặc chip (mẫu mới): kéo cả nhóm đang chọn nếu thẻ nằm trong nhóm đó. */
  const startDrag = (card: SourceCardModel, from: Dragging["from"], e: React.PointerEvent) => {
    if (busy) return;
    const d: Dragging = { group: groupOf(card), from };
    beginPointerDrag(e, {
      onStart: () => {
        setDragging(d);
        return d.group.length;
      },
      onOver: (target, el) => {
        setOver(target && okFor(d, target) ? target : null);
        // Rê lên nút nhảy một lúc ⇒ cuộn tới phần cuối (thả lên nút thì đặt luôn)
        const bin = el?.dataset.jump ?? null;
        if (jumpTimer.current?.bin === bin) return;
        stopJump();
        if (bin) jumpTimer.current = { bin, timer: setTimeout(() => jump(bin as Bin), HOVER_JUMP_MS) };
      },
      onDrop: (target) => {
        endDrag();
        if (target && okFor(d, target)) place(d.group, target);
      },
      onCancel: endDrag,
      topInset: () => parseFloat(getComputedStyle(rootRef.current ?? document.body).getPropertyValue("--review-top")) || 0,
    });
  };
  const drop: DropHandlers = {
    check:
      dragging && dragging.group.length
        ? (target) => {
            const results = dragging.group.map((c) => dropOf(migration, c, target));
            return results.find((r) => r.ok) ?? results[0];
          }
        : null,
    over,
    suggested: new Set(dragging?.group.length === 1 ? (dragging.group[0].item?.targets ?? []).map((x) => x.new_key) : []),
  };
  const chips = {
    busy,
    flashKey: flash.chip,
    changed,
    onChipPointerDown: (card: SourceCardModel, e: React.PointerEvent) => startDrag(card, "chip", e),
    onRemove: (card: SourceCardModel) => void send(revertRequests(migration, [card])),
    onOpenPicker: (card: SourceCardModel, anchor: HTMLElement) => setPicker({ cards: groupOf(card), anchor }),
  };

  const pickerOptions = (group: SourceCardModel[]): PickerOption[] => {
    const ok = (target: string) => group.some((c) => dropOf(migration, c, target).ok);
    const sug = new Set(group.length === 1 ? (group[0].item?.targets ?? []).map((x) => x.new_key) : []);
    return [
      // Bàn phím ngang với kéo về cột mục cũ: chỉ thẻ đã đổi chỗ
      ...(revertRequests(migration, group).length ? [{ target: SOURCE_DROP, label: t("picker.revert") }] : []),
      ...doc.filter((n) => !n.locked && ok(n.key)).map((n) => ({ target: n.key, label: targetName(n.key), suggested: sug.has(n.key) })),
      ...(["keep_custom", "drop_from_print"] as const).filter(ok).map((bin) => ({ target: bin, label: t(`bins.${bin}.title`) })),
    ];
  };
  const dropBack = canRevert(dragging);

  return (
    <div ref={rootRef} className="@container grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <section
        aria-label={t("sourceTitle")}
        data-drop={SOURCE_DROP}
        // Rê chip đã đổi chỗ vào cột này ⇒ nền nhạt báo "thả để trả về chỗ gợi ý ban đầu"
        className={`relative flex min-h-[420px] flex-col rounded-card transition-colors lg:sticky lg:top-[var(--review-top,0px)] lg:h-[calc(100dvh-var(--review-top,0px)-24px)] ${dropBack && over === SOURCE_DROP ? "bg-primary-soft" : ""}`}
      >
        <div className="flex flex-col gap-2 px-1 pt-3.5 pb-2">
          <h3 className="flex items-center gap-2 text-body font-bold text-on-surface">
            {t("sourceTitle")} <small className="text-caption font-normal text-on-surface-muted">{t("sourceCount", { count: cards.length, review })}</small>
            <label className="ml-auto flex cursor-pointer items-center gap-1.5 whitespace-nowrap text-caption font-semibold text-on-surface-variant">
              <Switch checked={onlyReview} onChange={setOnlyReview} /> {t("onlyReview")}
            </label>
          </h3>
          <SearchInput value={leftQ} onChange={setLeftQ} label={t("searchLabel")} placeholder={t("search")} />
        </div>
        <HintBox text={t("hint")} hideLabel={t("hideHint")} />
        <SourceCards
          cards={leftCards}
          selected={picked}
          spot={spot}
          draggingKeys={new Set((dragging?.group ?? []).map((c) => c.oldKey))}
          busy={busy}
          flashGuess={flashGuess}
          showOk={!onlyReview}
          targetName={targetName}
          onSelect={(list, on) => setSelected((prev) => toggled(prev, list, on))}
          onClear={() => setSelected(new Set())}
          onSpot={(list) => setSpot(list ? new Set(list) : null)}
          onApprove={(list) => void send(approveRequests(list), true)}
          onAi={(list) => void send(aiRequests(list), list.length > 1)}
          onLocate={locate}
          onPointerDown={(card, e) => startDrag(card, "card", e)}
          onOpenPicker={chips.onOpenPicker}
        />
      </section>

      <section aria-label={t("templateTitle")} className="relative flex flex-col rounded-card bg-surface-container-lowest" style={templateVars(migration)}>
        <div className="sticky top-[var(--review-top,0px)] z-[5] flex flex-col gap-2 rounded-t-card bg-surface-container-lowest px-4 pt-3.5 pb-2">
          <h3 className="flex items-center gap-2 text-body font-bold text-on-surface">
            {t("templateTitle")} <small className="text-caption font-normal text-on-surface-muted">{migration.to.name}</small>
            {toWrite > 0 && (
              <button type="button" onClick={jumpToWrite} className="ml-auto cursor-pointer rounded-full bg-accent-gold-soft px-2.5 py-0.5 text-caption font-bold text-accent-gold-text hover:underline">
                {t("toWrite", { count: toWrite })}
              </button>
            )}
          </h3>
          <SearchInput value={rightQ} onChange={setRightQ} label={t("searchTemplate")} placeholder={t("searchTemplate")} />
        </div>
        <TemplateDoc nodes={doc} bins={bins} query={rightQ} matches={matches(rightQ)} chips={chips} drop={drop} flashNode={flash.node} tailRef={tailRef} />
        <JumpButtons counts={{ keep_custom: bins.keep_custom.length, drop_from_print: bins.drop_from_print.length }} hidden={tailSeen} drop={drop} onJump={jump} />
      </section>

      {picker && (
        <MoveToPicker
          title={t("picker.title", { title: picker.cards.length > 1 ? t("dragCount", { count: picker.cards.length }) : picker.cards[0].title })}
          options={pickerOptions(picker.cards)}
          anchor={picker.anchor}
          onClose={() => setPicker(null)}
          onPick={(target) => {
            const group = picker.cards;
            setPicker(null);
            place(group, target);
          }}
        />
      )}
    </div>
  );
}

const templateVars = (m: Migration) => templateStyleVars(m.to.heading_styles) as React.CSSProperties;
