"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { diffLines, type DiffToken } from "@/lib/word-diff";
import type { DiagramImageVariant } from "@/lib/api/change-requests";
import type { CrLocation } from "@/types/change-request";
import { figureSlotsOf, type FigureSlot } from "./OriginalDiagramChange";
import { DiagramImage, useDiagramImage } from "./OriginalDiagramGroup";
import { VersionHead } from "../version-badge";

/**
 * So sánh 3 cột của "hai người sửa cùng lúc" (BF §3.2): ① lúc AI soạn · ② hiện tại (người khác vừa sửa) · ③ đề xuất của bạn.
 * Chỉ hiện chỗ khác nhau: chữ dài thì gom các dòng giống nhau ở cả ba bản thành "… N dòng không đổi"; vị trí hình gốc thì hiện
 * ảnh thật của đúng những hình khác nhau (chữ "[hình]" ba dòng như nhau không cho thấy hình nào bị đổi).
 */

/** Một bản trong so sánh: nhãn, màu nhãn, chữ (null = bản không có), màu nền chữ thêm vào so với ①. */
export interface ConflictVersion {
  /** Số thứ tự của bản (1 lúc AI soạn · 2 người khác sửa · 3 của bạn), hiện trên nền tròn. */
  n: 1 | 2 | 3;
  head: string;
  tone: string;
  body: string | null;
  ins: string;
  /** Chữ thay cho bản không có (mặc định "-"). */
  none?: string;
}

type Line = { changed: boolean; node: ReactNode };

/** Dòng nào hiện: dòng khác nhau + `context` dòng quanh nó; còn lại gom thành khoảng trống. Không dòng nào khác ⇒ hiện hết. */
export const visibleLines = (changed: readonly boolean[], context = 1): ({ index: number } | { gap: number })[] => {
  if (!changed.some(Boolean)) return changed.map((_, index) => ({ index }));
  const keep = changed.map((_, i) => changed.slice(Math.max(0, i - context), i + context + 1).some(Boolean));
  const out: ({ index: number } | { gap: number })[] = [];
  keep.forEach((k, index) => {
    if (k) out.push({ index });
    else {
      const last = out[out.length - 1];
      if (last && "gap" in last) last.gap += 1;
      else out.push({ gap: 1 });
    }
  });
  return out;
};

const mark = (tk: DiffToken, i: number, ins: string) => (
  <span key={i}>
    {tk.kind === "same" ? tk.text : tk.kind === "del" ? <del className="text-error">{tk.text}</del> : <ins className={`no-underline rounded px-0.5 ${ins}`}>{tk.text}</ins>}{" "}
  </span>
);

/** Một dòng đã tô: dòng có "|" (hàng bảng) hiện từng ô một khung nhỏ (FLF-480 B18). */
const lineNode = (tokens: DiffToken[], ins: string): ReactNode => {
  const cells: DiffToken[][] = [[]];
  for (const tk of tokens) {
    if (tk.text === "|") cells.push([]);
    else cells[cells.length - 1].push(tk);
  }
  return cells.length > 1 ? (
    <div className="flex gap-1 my-0.5">
      {cells.map((cell, ci) => (
        <span key={ci} className="flex-1 min-w-0 rounded-inner bg-surface-container px-1">
          {cell.map((tk, i) => mark(tk, i, ins))}
        </span>
      ))}
    </div>
  ) : (
    <div>{tokens.map((tk, i) => mark(tk, i, ins))}</div>
  );
};

/** Chữ ba bản, mỗi bản một dòng lưới (nhãn màu trái, chữ đã tô phải); dòng giống nhau ở cả ba bản được gom lại. */
export function ConflictTextRows({ at, versions }: { at: ConflictVersion; versions: ConflictVersion[] }) {
  const t = useTranslations("mode1.crThread.conflict");
  const [full, setFull] = useState(false);
  const others = versions.filter((v) => v.body !== null).map((v) => new Set(v.body!.split("\n")));
  const atText = at.body ?? "";
  // ① không tô (là gốc so sánh); dòng của ① "khác" khi một bản kia không còn nguyên dòng đó
  const atLines: Line[] = atText.split("\n").map((l) => ({ changed: others.some((o) => !o.has(l)), node: lineNode(l.split(/\s+/).filter(Boolean).map((text) => ({ text, kind: "same" as const })), "") }));
  const rows: { v: ConflictVersion; lines: Line[] | null }[] = [
    { v: at, lines: atLines },
    ...versions.map((v) => ({
      v,
      lines: v.body === null ? null : diffLines(atText, v.body).map((tokens) => ({ changed: tokens.some((tk) => tk.kind !== "same"), node: lineNode(tokens, v.ins) })),
    })),
  ];
  const collapsible = rows.some((r) => r.lines && visibleLines(r.lines.map((l) => l.changed)).some((x) => "gap" in x));
  return (
    <>
      <dl className="flex flex-col gap-2">
        {rows.map(({ v, lines }) => (
          <div key={v.head} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2.5">
            <dt className={`text-caption font-bold ${v.tone}`}>
              <VersionHead n={v.n}>{v.head}</VersionHead>
            </dt>
            <dd className="whitespace-pre-wrap break-words">
              {lines === null
                ? (v.none ?? "-")
                : (full ? lines.map((_, index) => ({ index })) : visibleLines(lines.map((l) => l.changed))).map((x, i) =>
                    "gap" in x ? (
                      <div key={`g${i}`} className="text-caption text-on-surface-muted">
                        {t("collapsed", { count: x.gap })}
                      </div>
                    ) : (
                      <div key={x.index}>{lines[x.index].node}</div>
                    )
                  )}
            </dd>
          </div>
        ))}
      </dl>
      {collapsible && (
        <button type="button" onClick={() => setFull((f) => !f)} className="self-start text-caption font-bold text-primary hover:underline cursor-pointer">
          {full ? t("showChanged") : t("showAll")}
        </button>
      )}
    </>
  );
}

/** Trạng thái của một hình ở một bản: không có · chỗ vẽ lại · ảnh gốc (theo khoá ảnh). */
const stateOf = (f: FigureSlot | undefined): string => (!f ? "absent" : f.imageRef ? `img:${f.imageRef}` : "redraw");

/** Ghép hình của ba bản theo chú thích (không có chú thích ⇒ theo thứ tự). */
const matchFigures = (versions: FigureSlot[][]): { key: string; caption: string; figs: (FigureSlot | undefined)[] }[] => {
  const keyOf = (f: FigureSlot, i: number) => (f.caption ? `c:${f.caption}` : `#${i}`);
  const keys: string[] = [];
  for (const list of versions) list.forEach((f, i) => !keys.includes(keyOf(f, i)) && keys.push(keyOf(f, i)));
  return keys.map((key) => {
    const figs = versions.map((list) => list.find((f, i) => keyOf(f, i) === key));
    return { key, caption: figs.find(Boolean)?.caption ?? "", figs };
  });
};

/** Một ô ảnh: tải ảnh theo variant khi có, không thì chữ thay ảnh. */
function FigureCell({ projectId, crId, loc, n, label, fig, variant, slot, text, version }: {
  projectId: string;
  n: 1 | 2 | 3;
  crId: string;
  loc: CrLocation;
  label: string;
  fig: FigureSlot | undefined;
  variant: DiagramImageVariant | null;
  slot: string | null;
  text: string | null;
  version: string;
}) {
  const t = useTranslations("mode1.crThread.conflict");
  const kind = fig?.kind ?? "usecase";
  const state = useDiagramImage(projectId, crId, loc.location_id, kind, fig?.ownerId ?? null, variant ?? "after", version, slot, variant === null);
  if (variant === null || !fig)
    return (
      <figure className="flex flex-col gap-1 min-w-0">
        <figcaption className="text-caption font-bold text-on-surface-muted">
          <VersionHead n={n}>{label}</VersionHead>
        </figcaption>
        <div className="rounded-[8px] bg-surface-container p-2 min-h-[120px] flex items-center justify-center text-caption text-on-surface-muted text-center">{text}</div>
      </figure>
    );
  return <DiagramImage label={<VersionHead n={n}>{label}</VersionHead>} state={state} alt={t("figureAlt", { figure: fig.caption || label, version: label })} />;
}

/** Vị trí hình gốc: mỗi hình khác nhau giữa ba bản một hàng ba ảnh ①②③; hình giống nhau gom thành một dòng đếm. */
export function ConflictDiagramRows({ projectId, crId, loc, heads }: { projectId: string; crId: string; loc: CrLocation; heads: [string, string, string] }) {
  const t = useTranslations("mode1.crThread.conflict");
  const at = figureSlotsOf(loc.proposal?.old_text, loc.path);
  const current = figureSlotsOf(loc.current_text, loc.path);
  const yours = figureSlotsOf(loc.proposal?.new_text, loc.path);
  const all = matchFigures([at, current, yours]);
  const changed = all.filter(({ figs }) => stateOf(figs[0]) !== stateOf(figs[1]) || stateOf(figs[0]) !== stateOf(figs[2]));
  const same = all.length - changed.length;
  if (!changed.length) return <p className="text-on-surface-muted">{t("figuresSame")}</p>;
  return (
    <div className="flex flex-col gap-3">
      {changed.map(({ key, caption, figs: [a, c, y] }) => (
        <div key={key} className="flex flex-col gap-1.5">
          {caption && <p className="font-bold text-on-surface">{caption}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <FigureCell projectId={projectId} crId={crId} loc={loc} n={1} label={heads[0]} fig={a} version="" variant={a?.imageRef ? "at_proposal" : null} slot={a?.slot ?? null} text={a ? t("figureRedraw") : t("figureAbsent")} />
            <FigureCell projectId={projectId} crId={crId} loc={loc} n={2} label={heads[1]} fig={c} version={loc.current_text} variant={c ? "current" : null} slot={c?.slot ?? null} text={t("figureRemoved")} />
            <FigureCell
              projectId={projectId}
              crId={crId}
              loc={loc}
              n={3}
              label={heads[2]}
              fig={y}
              version={loc.proposal?.new_text ?? ""}
              // Giữ nguyên ảnh gốc như lúc AI soạn ⇒ cùng ảnh ①; chỗ vẽ lại ⇒ sơ đồ FlintFlow sau đề xuất của bạn
              variant={!y ? null : y.imageRef ? (y.imageRef === a?.imageRef ? "at_proposal" : null) : "after"}
              slot={y?.imageRef ? (a?.slot ?? null) : (y?.slot ?? null)}
              text={y ? t("figureRedraw") : t("figureRemoved")}
            />
          </div>
        </div>
      ))}
      {same > 0 && <p className="text-caption text-on-surface-muted">{t("figuresUnchanged", { count: same })}</p>}
    </div>
  );
}
