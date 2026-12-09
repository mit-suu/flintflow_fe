"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import Icon from "@/components/ui/Icon";
import InfoTip from "@/components/ui/info-tip";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { Flag } from "@/types/spine";
import { userErrorMessage } from "@/lib/api/error-messages";
import { isBlockingFlag, isRedrawable, type RedrawReport } from "../flag-rules";
import { useMode1Labels } from "./i18n";
import { useFlagCrHref } from "./flag-cr-href";

interface Mode1FlagsPanelProps {
  projectId: string;
  /** Cờ đang mở (BE tính). */
  flags: Flag[];
  /** Viewer: ẩn nút "Tạo CR" và "Vẽ lại". */
  readOnly?: boolean;
  /**
   * FLF-493: vẽ lại sơ đồ của cờ `diagram_stale` / `render_error` (MỘT lời gọi cho cả lô). Vẽ lại không đổi nội dung, chỉ
   * dựng hình theo dữ liệu đã duyệt ⇒ không cần CR. Không truyền ⇒ cờ sơ đồ chỉ có "Tạo CR".
   */
  onRedraw?: (flags: Flag[]) => Promise<RedrawReport | void>;
  /** FLF-514: bấm thẻ cờ ⇒ cuộn tài liệu tới mục của cờ. Không truyền ⇒ thẻ chỉ để đọc. */
  onShowSection?: (sectionId: string) => void;
  /** Bấm nút cờ ở đầu tài liệu ⇒ cuộn tới phần cờ màu đó (vàng thì mở danh sách); đổi `at` mỗi lần bấm. */
  focus?: FlagsFocus | null;
  /** Mở thẻ giải quyết lần lượt cờ vàng trong chat; không truyền ⇒ không có nút. */
  onResolveYellow?: () => void;
  onResolveRed?: () => void;
  /** Bấm cờ ⇒ bôi phần tử bị cờ + chỗ nhắc tới nó trên tài liệu; trả số chỗ nhắc tới (ngoài chính nó), `null` = không biết. */
  onShowFlag?: (flag: Flag) => Promise<number | null>;
}

export interface FlagsFocus {
  level: "red" | "yellow";
  at: number;
  /** Bấm số cờ ở tiêu đề một mục trên tài liệu ⇒ mở đúng nhóm mục đó trong danh sách cờ vàng và cuộn tới. */
  sectionId?: string;
}

/**
 * Câu cờ vàng gọn cho danh sách: bỏ "Cần xem:" đầu câu (tiêu đề nhóm đã nói), độ tin và đuôi "đã đưa vào bản 0.1, sai thì
 * sửa bằng change request" (lặp ở mọi cờ import).
 */
export const shortYellowMessage = (message: string): string =>
  message
    .replace(/^Cần xem:\s*/i, "")
    .replace(/\s*\(độ tin \d+%\)/g, "")
    .replace(/[;,]\s*(?:file không ghi các chuyển màn này,\s*)?(?:đã đưa vào bản [\d.]+,\s*)?sai thì sửa bằng change request\.?\s*$/i, "")
    .trim();

/**
 * Tách câu cờ vàng đã gọn thành loại phần tử / tên / trường cần xem:
 * `Tác nhân "VNPay" - Tên, Loại, Mô tả` ⇒ { kind: "Tác nhân", name: "VNPay", detail: "Tên, Loại, Mô tả" };
 * `Thông tin dự án - Mục tiêu` ⇒ { kind: "Thông tin dự án", name: null, detail: "Mục tiêu" }; câu khác ⇒ chỉ `detail`.
 */
export const splitYellowMessage = (text: string): { kind: string | null; name: string | null; detail: string; fields: boolean } => {
  const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  // Đoạn nghi chữ hướng dẫn: `đoạn "X" trong mục "Y" có thể là chữ hướng dẫn của mẫu; đang giữ là nội dung`
  // ⇒ nhóm theo lý do, tên = đoạn, bỏ "trong mục" (mục đã là cấp trên)
  const passage = /^đoạn\s+"(.+?)"\s+trong mục\s+".+?"\s+([^;]+?)(?:;\s*(.+))?$/i.exec(text);
  // Đuôi "đang giữ là nội dung" chỉ nói trạng thái mặc định, không giúp quyết ⇒ bỏ
  if (passage) return { kind: upper(passage[2]), name: passage[1], detail: "", fields: false };
  const named = /^([^"]+?)\s+"(.+)"\s*-\s*(.+)$/.exec(text);
  if (named) return { kind: named[1], name: named[2], detail: named[3], fields: true };
  const plain = /^([^"]+?)\s+-\s+(.+)$/.exec(text);
  if (plain) return { kind: plain[1], name: null, detail: plain[2], fields: false };
  return { kind: null, name: null, detail: text, fields: false };
};

/** Cờ của một mục gom theo loại phần tử (giữ thứ tự gặp đầu tiên); câu không tách được nằm nhóm không tên ở cuối. */
const groupByKind = (list: readonly Flag[], text: (f: Flag) => string) => {
  const map = new Map<string | null, { flag: Flag; name: string | null; detail: string; fields: boolean }[]>();
  for (const f of list) {
    const { kind, name, detail, fields } = splitYellowMessage(text(f));
    map.set(kind, [...(map.get(kind) ?? []), { flag: f, name, detail, fields }]);
  }
  return [...map.entries()].map(([kind, items]) => ({ kind, items })).sort((a, b) => Number(a.kind === null) - Number(b.kind === null));
};

/** Cờ vàng gom theo mục, mục nhiều cờ lên trước. */
const groupBySection = (list: readonly Flag[]): { sectionId: string; flags: Flag[] }[] => {
  const map = new Map<string, Flag[]>();
  for (const f of list) {
    const key = f.section_id ?? "";
    map.set(key, [...(map.get(key) ?? []), f]);
  }
  return [...map.entries()].map(([sectionId, flags]) => ({ sectionId, flags })).sort((a, b) => b.flags.length - a.flags.length);
};

/**
 * Cờ của project mode 1 v3 (bám BPMN — Flow 1 ⇒ 3.1, Flow 6): import xong không chạy step, không ký baseline v1, không
 * waive — cờ đỏ chỉ đóng bằng change request, và chặn release (6.1). Mỗi cờ đỏ có nút mở **form 3.1** điền sẵn nguồn
 * gap report; CR đi đủ 3.2 → 3.14 (mục trống ⇒ C-3 dựng vị trí thêm mới).
 */
export default function Mode1FlagsPanel({ projectId, flags, readOnly = false, onRedraw, onShowSection, focus = null, onResolveYellow, onResolveRed, onShowFlag }: Mode1FlagsPanelProps) {
  const t = useTranslations("mode1.flagsPanel");
  const tf = useTranslations("workspace.flags");
  const L = useMode1Labels();
  const flagCrHref = useFlagCrHref(projectId);
  const [redrawing, setRedrawing] = useState<ReadonlySet<string>>(new Set());
  const [redrawReport, setRedrawReport] = useState<RedrawReport | null>(null);
  const [yellowOpen, setYellowOpen] = useState(false);
  const [openSections, setOpenSections] = useState<ReadonlySet<string>>(new Set());
  /** Cờ vừa bấm và số chỗ liên quan của từng cờ (`null` = không tải được). */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [related, setRelated] = useState<Record<string, number | null | "loading">>({});
  const redRef = useRef<HTMLElement>(null);
  const yellowRef = useRef<HTMLElement>(null);
  // Mỗi lần bấm nút cờ (đổi `at`): vàng ⇒ mở danh sách - đặt ngay lúc render, không qua effect
  const [focusAt, setFocusAt] = useState<number | null>(null);
  const [focusSection, setFocusSection] = useState<string | null>(null);
  if (focus && focus.at !== focusAt) {
    setFocusAt(focus.at);
    if (focus.level === "yellow") setYellowOpen(true);
    const sid = focus.sectionId;
    // Tới từ tiêu đề mục trên tài liệu ⇒ tô vàng các cờ của mục đó để biết đang xem nhóm nào (tới khi bấm cờ khác)
    setFocusSection(sid ?? null);
    if (focus.level === "yellow" && sid) setOpenSections((prev) => (prev.has(sid) ? prev : new Set([...prev, sid])));
  }
  useEffect(() => {
    if (!focus) return;
    // Tới từ một mục ⇒ cuộn tới đúng cờ đỏ đầu tiên / nhóm cờ vàng của mục đó, không chỉ đầu phần
    const box = (focus.level === "red" ? redRef : yellowRef).current;
    const sectionRow = focus.sectionId ? box?.querySelector(`[data-flag-section="${CSS.escape(focus.sectionId)}"]`) : null;
    (sectionRow ?? (focus.level === "red" ? redRef : yellowRef).current)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [focus]);
  const toggleSection = (id: string) =>
    setOpenSections((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const open = flags.filter((f) => !f.resolved_at && !f.waived_by_user);
  // Cùng định nghĩa "đang chặn" với BE: cờ đỏ AI đã Giữ nguyên kèm lý do hết chặn (Lead thấy lý do ở khối "đã giữ nguyên")
  const red = open.filter(isBlockingFlag);
  // Mẫu cố định: mục của mẫu còn trống là việc chính của dự án có sẵn ⇒ liệt kê kèm nút tạo CR như cờ đỏ (cờ vàng, không chặn)
  const emptyTemplate = open.filter((f) => f.level === "yellow" && f.rule_id === "template_section_empty");
  const yellow = open.filter((f) => f.level === "yellow" && f.rule_id !== "template_section_empty");
  const canRedraw = !!onRedraw && !readOnly;
  const redrawable = red.filter(isRedrawable);
  const redraw = async (targets: Flag[]) => {
    if (!onRedraw || redrawing.size > 0 || targets.length === 0) return;
    setRedrawReport(null);
    setRedrawing(new Set(targets.map((f) => f.id)));
    try {
      setRedrawReport((await onRedraw(targets)) ?? null);
    } catch (err) {
      setRedrawReport({ failed: targets, stillBroken: [], flagsCheckFailed: false, error: userErrorMessage(err, tf("redrawFailed")) });
    } finally {
      setRedrawing(new Set());
    }
  };
  const sectionNames = (list: readonly Flag[]) => [...new Set(list.map((f) => L.sectionName(f.section_id ?? "")))].join(", ");
  const redrawLines = (): string[] => {
    if (!redrawReport || redrawable.length === 0) return [];
    const lines: string[] = [];
    if (redrawReport.failed.length > 0) lines.push(tf("redrawFailedFor", { sections: sectionNames(redrawReport.failed) }) + (redrawReport.error ? ` ${redrawReport.error}` : ""));
    if (redrawReport.stillBroken.length > 0) lines.push(tf("redrawStillBroken", { sections: sectionNames(redrawReport.stillBroken) }));
    if (redrawReport.flagsCheckFailed) lines.push(tf("redrawCheckFailed"));
    return lines;
  };
  const redrawButton = (f: Flag) =>
    canRedraw && isRedrawable(f) ? (
      <button
        type="button"
        disabled={redrawing.size > 0}
        onClick={() => void redraw([f])}
        className="ml-auto text-caption font-bold text-primary hover:underline shrink-0 cursor-pointer disabled:opacity-50"
      >
        {redrawing.has(f.id) ? tf("redrawing") : tf("redraw")}
      </button>
    ) : null;
  const crLink = (f: Flag) =>
    readOnly ? null : (
      <Link
        href={flagCrHref(f)}
        className={`${canRedraw && isRedrawable(f) ? "" : "ml-auto "}text-caption font-bold text-primary hover:underline shrink-0`}
      >
        {t("createCr")}
      </Link>
    );
  /** FLF-514: thẻ cờ có mục ⇒ bấm câu cờ hoặc chỗ trống của thẻ để cuộn tài liệu tới mục đó; nút / link trong thẻ giữ hành động riêng. */
  const locatable = (f: Flag): boolean => (!!onShowFlag && (!!f.target_id || !!f.section_id)) || (!!onShowSection && !!f.section_id);
  /** Bấm cờ: bôi đúng phần tử + chỗ nhắc tới nó trên tài liệu (có `onShowFlag`), không thì cuộn tới mục; nhớ số chỗ liên quan. */
  const locate = (f: Flag) => {
    setSelectedId(f.id);
    setFocusSection(null);
    if (!onShowFlag) return onShowSection?.(f.section_id!);
    setRelated((prev) => ({ ...prev, [f.id]: prev[f.id] ?? "loading" }));
    void onShowFlag(f).then((n) => setRelated((prev) => ({ ...prev, [f.id]: n })));
  };
  const relatedLine = (f: Flag) => {
    if (selectedId !== f.id || !onShowFlag) return null;
    // Chỗ bị cờ đã bôi trên tài liệu, không cần nói lại; chỉ báo khi có chỗ khác nhắc tới (bôi xanh)
    const n = related[f.id];
    if (typeof n !== "number" || n === 0) return null;
    return <span className="text-caption text-on-surface-muted">{t("related", { count: n })}</span>;
  };
  const cardProps = (f: Flag, base: string) =>
    locatable(f)
      ? {
          className: `${base} cursor-pointer hover:brightness-[0.97] transition-[filter]`,
          onClick: (e: MouseEvent<HTMLLIElement>) => {
            if ((e.target as Element).closest("a, button")) return;
            locate(f);
          },
        }
      : { className: base };
  const message = (f: Flag) =>
    locatable(f) ? (
      <button type="button" title={t("locate")} onClick={() => locate(f)} className="text-left text-body text-on-surface-dark cursor-pointer hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm">
        {L.humanizeText(f.message)}
      </button>
    ) : (
      <span className="text-body text-on-surface-dark">{L.humanizeText(f.message)}</span>
    );

  return (
    <div className="flex flex-col gap-3">

      <section ref={redRef} className="scroll-mt-4 flex flex-col gap-2" aria-label={t("redAria")}>
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-caption font-bold uppercase tracking-wide text-on-surface-muted">{t("redTitle", { count: red.length })}</h4>
          {onResolveRed && !readOnly && (
            <button type="button" onClick={onResolveRed} className="ml-auto text-caption font-bold text-primary hover:underline cursor-pointer">
              {t("redResolve")}
            </button>
          )}
          {canRedraw && redrawable.length > 1 && (
            <button
              type="button"
              disabled={redrawing.size > 0}
              onClick={() => void redraw(redrawable)}
              className="text-caption font-bold text-primary hover:underline cursor-pointer disabled:opacity-50"
            >
              {redrawing.size > 0 ? tf("redrawing") : tf("redrawAll")}
            </button>
          )}
        </div>
        {red.length === 0 ? (
          <p className="text-body text-success">{t("noRed")}</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {red.map((f) => (
              <li key={f.id} data-flag-section={f.section_id ?? undefined} {...cardProps(f, `scroll-mt-4 flex flex-col gap-1 bg-error-container rounded-control px-2.5 py-1.5 ${focusSection !== null && f.section_id === focusSection ? "ring-2 ring-error" : ""}`)}>
                {message(f)}
                {relatedLine(f)}
                <span className="flex items-center gap-2">
                  <span className="text-caption text-on-error-container" title={f.rule_id}>
                    {L.ruleLabel(f.rule_id)}
                  </span>
                  {redrawButton(f)}
                  {crLink(f)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {redrawLines().length > 0 && (
          <div role="status" className="rounded-control bg-error-container px-2.5 py-1.5 text-caption text-on-error-container flex flex-col gap-0.5">
            {redrawLines().map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
      </section>

      {emptyTemplate.length > 0 && (
        <section className="flex flex-col gap-2" aria-label={t("emptyTemplateAria")}>
          <h4 className="text-caption font-bold uppercase tracking-wide text-on-surface-muted">{t("emptyTemplateTitle", { count: emptyTemplate.length })}</h4>
          <ul className="flex flex-col gap-1.5">
            {emptyTemplate.map((f) => (
              <li key={f.id} {...cardProps(f, "flex flex-col gap-1 bg-accent-gold-soft rounded-control px-2.5 py-1.5")}>
                {message(f)}
                <span className="flex items-center gap-2">
                  <span className="text-caption text-accent-gold-text" title={f.rule_id}>
                    {L.ruleLabel(f.rule_id)}
                  </span>
                  {crLink(f)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {yellow.length > 0 && (
        // Cờ vàng: thu gọn mặc định; mở ra thì gom theo mục (tiêu đề mục ⇒ các cờ thụt vào, câu ngắn), bấm cờ ⇒ tới mục đó
        <section ref={yellowRef} className="scroll-mt-4 flex flex-col gap-2" aria-label={t("yellowAria")}>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-expanded={yellowOpen}
              onClick={() => setYellowOpen((v) => !v)}
              className="flex items-center gap-1 text-caption font-bold uppercase tracking-wide text-on-surface-muted hover:text-on-surface cursor-pointer"
            >
              {t("yellowTitle", { count: yellow.length })}
              {/* Chevron sau tiêu đề: đóng ⇒ chỉ sang phải, mở ⇒ chỉ xuống */}
              <Icon name="chevron-down" size={14} className={yellowOpen ? "" : "-rotate-90"} />
            </button>
            <InfoTip text={t("yellowSub")} />
            {onResolveYellow && !readOnly && (
              <button type="button" onClick={onResolveYellow} className="ml-auto text-caption font-bold text-primary hover:underline cursor-pointer">
                {t("yellowResolve")}
              </button>
            )}
          </div>
          {yellowOpen && (
            <ul className="flex flex-col">
              {groupBySection(yellow).map((g) => {
                const opened = openSections.has(g.sectionId);
                return (
                  <li key={g.sectionId} data-flag-section={g.sectionId} className="scroll-mt-4 flex flex-col">
                    <button
                      type="button"
                      aria-expanded={opened}
                      onClick={() => toggleSection(g.sectionId)}
                      className="flex items-center gap-1.5 py-1.5 text-left text-body font-bold text-on-surface hover:text-primary cursor-pointer"
                    >
                      <Icon name="chevron-down" size={14} className={`shrink-0 text-on-surface-muted ${opened ? "" : "-rotate-90"}`} />
                      <span className="min-w-0 flex-1 truncate">{g.sectionId ? L.sectionName(g.sectionId) : t("yellowNoSection")}</span>
                      <span className="shrink-0 text-caption font-normal text-on-surface-muted tabular-nums">{g.flags.length}</span>
                    </button>
                    {opened && (
                      // Cấp 2: loại phần tử (Tác nhân, Quy tắc nghiệp vụ…) - chữ nhỏ, đậm, mờ; cấp 3: từng phần tử thụt thêm
                      <div className="pl-5 pb-3 flex flex-col gap-3">
                        {groupByKind(g.flags, (f) => L.humanizeText(shortYellowMessage(f.message))).map((k) => (
                          <div key={k.kind ?? ""} className="flex flex-col gap-1">
                            {k.kind && (
                              <p className="text-caption font-bold text-on-surface-muted">
                                {k.kind} <span className="font-normal tabular-nums">· {k.items.length}</span>
                              </p>
                            )}
                            <ul className={`${k.kind ? "pl-3" : ""} flex flex-col gap-1.5`}>
                              {k.items.map(({ flag: f, name, detail, fields }) => {
                                const picked = selectedId === f.id || (focusSection !== null && f.section_id === focusSection);
                                const sub = name && detail ? (fields ? t("yellowFields", { fields: detail }) : detail) : null;
                                return (
                                  <li key={f.id} className="flex flex-col">
                                    {/* Bấm được: rê chuột thì gạch chân; cờ đang xem nền vàng nhạt, cùng màu chỗ bôi trên tài liệu */}
                                    <button
                                      type="button"
                                      title={t("locate")}
                                      disabled={!locatable(f)}
                                      onClick={() => locate(f)}
                                      className={`group text-left flex flex-col rounded-inner -mx-1.5 px-1.5 py-1 cursor-pointer disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${picked ? "bg-accent-gold-soft" : ""}`}
                                    >
                                      <span className="text-body text-on-surface leading-snug underline-offset-2 group-enabled:group-hover:underline">{name ?? detail}</span>
                                      {sub && <span className="text-caption text-on-surface-muted">{sub}</span>}
                                    </button>
                                    {picked && <span className="pl-0">{relatedLine(f)}</span>}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ))}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
