"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { CrLocation } from "@/types/change-request";
import type { CrChat } from "../../hooks/mode1/useCrChat";
import { useLocTitle } from "./LocationDisplay";
import { isDiagramLocation } from "./OriginalDiagramChange";
import { ConflictDiagramRows, ConflictTextRows } from "./ConflictCompare";
import DisclosureChevron from "@/components/ui/disclosure-chevron";

/**
 * Các chỗ bị người khác sửa trong lúc chờ xác nhận (BF §3.2 "Hai người sửa cùng lúc"), **gom theo người đã sửa**: mỗi người
 * một cụm có nút chung (AI soạn lại cả cụm / bỏ đề xuất của tôi ở cả cụm); từng chỗ thu gọn một dòng, mở ra là so sánh 3 cột
 * với nút riêng. Chỗ đụng thẳng phần vừa sửa thì BE chỉ hỏi "giữ bản nào" (không tự chọn) ⇒ dòng tự mở, nút thay bằng lựa chọn.
 */

const btn = "px-3 py-1 rounded-control text-body font-bold disabled:opacity-50 cursor-pointer";

type Translator = ReturnType<typeof useTranslations<"mode1.crThread.conflict">>;

/** Người khác đã xoá hẳn chỗ này (phần tử không còn; ô "thêm mới" không tính). */
export const isDeletedConflict = (loc: CrLocation): boolean => loc.current_text === "" && !loc.path.endsWith("[]");

/** Nhãn "Nhãn: giá trị" (dòng thông tin không in thành chữ do BE thêm, vd `Actor: A01`) — đủ ngắn mới coi là nhãn. */
const FIELD_LINE = /^([^:\n]{1,40}):\s/;

/** Một dòng tóm tắt người kia đã đổi gì: đã bị xoá · đổi hình · đổi <các nhãn> · đổi nội dung. */
export const changeSummary = (loc: CrLocation, t: Translator): string => {
  if (isDeletedConflict(loc)) return t("sumDeleted");
  if (isDiagramLocation(loc)) return t("sumFigure");
  const c = loc.conflict!;
  const before = new Set((c.at_proposal ?? "").split("\n"));
  const labels = [
    ...new Set(
      (c.current ?? "")
        .split("\n")
        .filter((l) => !before.has(l))
        .flatMap((l) => {
          const m = FIELD_LINE.exec(l);
          return m ? [m[1].trim()] : [];
        })
    ),
  ];
  return labels.length ? t("sumFields", { fields: labels.join(", ") }) : t("sumText");
};

/** Gom theo người sửa, giữ thứ tự xuất hiện. */
const byWho = (conflicts: readonly CrLocation[]): [string, CrLocation[]][] => {
  const map = new Map<string, CrLocation[]>();
  for (const l of conflicts) map.set(l.conflict!.changed_by, [...(map.get(l.conflict!.changed_by) ?? []), l]);
  return [...map];
};

export default function ConflictClusters({ projectId, conflicts, chat, request }: { projectId: string; conflicts: CrLocation[]; chat: CrChat; request: string }) {
  const t = useTranslations("mode1.crThread.conflict");
  const tThread = useTranslations("mode1.crThread");
  // Kết quả "AI soạn lại cả cụm" theo người sửa: tên các chỗ đã soạn lại xong (đã rời cụm)
  const [done, setDone] = useState<Record<string, string[]>>({});
  const clusters = byWho(conflicts);
  const gone = Object.entries(done).filter(([who, titles]) => titles.length && !clusters.some(([w]) => w === who));
  return (
    <>
      <p>{tThread("conflictIntro", { count: conflicts.length })}</p>
      <p className="text-on-surface-muted">{t("notWritten", { request })}</p>
      {gone.map(([who, titles]) => (
        <DoneLine key={who} titles={titles} />
      ))}
      {clusters.map(([who, locs]) => (
        <Cluster key={who} projectId={projectId} who={who} locs={locs} chat={chat} request={request} done={done[who] ?? []} onDone={(titles) => setDone((d) => ({ ...d, [who]: titles }))} />
      ))}
    </>
  );
}

function DoneLine({ titles }: { titles: string[] }) {
  const t = useTranslations("mode1.crThread.conflict");
  return (
    <p className="flex items-start gap-2 rounded-inner bg-success-soft px-3 py-2 text-success" role="status">
      <span>{t("redrafted", { count: titles.length, titles: titles.join(", ") })}</span>
    </p>
  );
}

function Cluster({ projectId, who, locs, chat, request, done, onDone }: {
  projectId: string;
  who: string;
  locs: CrLocation[];
  chat: CrChat;
  request: string;
  done: string[];
  onDone: (titles: string[]) => void;
}) {
  const t = useTranslations("mode1.crThread.conflict");
  const locale = useLocale();
  const title = useLocTitle();
  const busy = chat.busy !== null;
  const clock = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : null);
  const when = clock(locs[0].conflict!.changed_at);
  const since = clock(locs[0].conflict!.proposed_at);
  const open = locs.filter((l) => !l.conflict!.question);
  const single = locs.length === 1;
  const instruction = t("redraftInstruction", { who, request });

  const redraftAll = async () => {
    const d = await chat.redraftMany(open.map((l) => ({ locId: l.location_id, instruction })));
    if (!d) return;
    const cleared = new Set(d.locations.filter((l) => !l.conflict).map((l) => l.location_id));
    onDone(open.filter((l) => cleared.has(l.location_id)).map(title));
  };
  const reasonOf = (l: CrLocation) => t(isDeletedConflict(l) ? "keepDeletionReason" : "dropReason", { who });

  return (
    <section className="rounded-card bg-surface-container-lowest border-2 border-accent-gold-border px-4 py-3.5 flex flex-col gap-2.5" aria-label={t("clusterAria", { who })}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-bold text-accent-gold-text">
            {open.length === 0 ? t("clusterPending", { who, count: locs.length }) : t("clusterTitle", { who, count: locs.length })}
          </h3>
          {when && since && <p className="text-caption text-on-surface-muted">{t("clusterTime", { when, since })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          {open.length > 0 && (
            <button type="button" disabled={busy} onClick={() => void redraftAll()} className={`${btn} bg-primary text-on-primary hover:bg-primary-hover`}>
              {t("redraftAll", { count: open.length })}
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => chat.rejectMany(locs, reasonOf)} className={`${btn} text-error hover:bg-error-container`}>
            {single && isDeletedConflict(locs[0]) ? t("keepDeletion", { who }) : t("dropAll", { count: locs.length })}
          </button>
        </div>
      </div>
      {!single && open.length > 0 && <p className="text-caption text-on-surface-muted">{t("clusterHint", { who })}</p>}
      {done.length > 0 && <DoneLine titles={done} />}
      <ul className="flex flex-col">
        {locs.map((l) => (
          <ConflictRow key={l.location_id} projectId={projectId} loc={l} chat={chat} instruction={instruction} rowActions={!single} reasonOf={reasonOf} />
        ))}
      </ul>
    </section>
  );
}

function ConflictRow({ projectId, loc, chat, instruction, rowActions, reasonOf }: {
  projectId: string;
  loc: CrLocation;
  chat: CrChat;
  instruction: string;
  /** Nút riêng của dòng (cụm một chỗ thì nút ở đầu cụm đã là nút của chỗ đó). */
  rowActions: boolean;
  reasonOf: (l: CrLocation) => string;
}) {
  const t = useTranslations("mode1.crThread.conflict");
  const locale = useLocale();
  const title = useLocTitle()(loc);
  const c = loc.conflict!;
  const busy = chat.busy !== null;
  const crId = chat.detail?.change_request.cr_id;
  const deleted = isDeletedConflict(loc);
  // Chờ trả lời "giữ bản nào" ⇒ tự mở; người dùng bấm thì theo người dùng
  const [toggled, setToggled] = useState<boolean | null>(null);
  const expanded = toggled ?? !!c.question;
  const since = c.proposed_at ? new Date(c.proposed_at).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : null;
  const heads: [string, string, string] = [since ? `${t("atProposal")} (${since})` : t("atProposal"), t("cardCurrent", { who: c.changed_by }), t("cardYours")];
  return (
    <li className="border-t border-outline-variant py-2 flex flex-col gap-2.5">
      <button type="button" onClick={() => setToggled(!expanded)} aria-expanded={expanded} className="flex items-center gap-2 text-left cursor-pointer min-h-8">
        <DisclosureChevron open={expanded} />
        <span className="font-bold text-on-surface">{title}</span>
        <span className={`text-caption ${deleted ? "font-bold text-error" : "text-info"}`}>{changeSummary(loc, t)}</span>
      </button>
      {expanded && (
        <div className="pl-6 flex flex-col gap-2.5">
          {isDiagramLocation(loc) && crId ? (
            <ConflictDiagramRows projectId={projectId} crId={crId} loc={loc} heads={heads} />
          ) : (
            <>
              <ConflictTextRows
                at={{ n: 1, head: heads[0], tone: "text-on-surface-variant", body: c.at_proposal, ins: "" }}
                versions={[
                  { n: 2, head: heads[1], tone: "text-info", body: deleted ? null : c.current, ins: "bg-info-soft", none: t("deleted") },
                  { n: 3, head: heads[2], tone: "text-success", body: c.proposal, ins: "bg-success-soft" },
                ]}
              />
              <p className="text-caption text-on-surface-muted">{t("cardLegend")}</p>
            </>
          )}
          {deleted && !c.question && <p className="text-on-surface-muted">{t("deletedHint", { who: c.changed_by })}</p>}
          {c.question ? (
            // BF §3.2: yêu cầu gốc đụng thẳng phần vừa sửa ⇒ AI hỏi lại, không tự chọn
            <div className="flex flex-col gap-2 pt-2.5 border-t border-outline-variant" aria-label={t("question")}>
              <p className="font-bold text-on-surface">{t("askAgain", { question: c.question.text })}</p>
              <div className="flex flex-wrap gap-2">
                {c.question.suggestions.map((sug, i) => (
                  <button
                    key={sug}
                    type="button"
                    disabled={busy}
                    onClick={() => void chat.redraft(loc.location_id, sug)}
                    className={`${btn} ${i === 0 ? "bg-primary text-on-primary hover:bg-primary-hover" : "bg-primary-soft text-primary-hover"}`}
                  >
                    {sug}
                  </button>
                ))}
                {deleted && rowActions && (
                  <button type="button" disabled={busy} onClick={() => chat.reject(loc, reasonOf(loc))} className={`${btn} bg-primary-soft text-primary-hover`}>
                    {t("keepDeletion", { who: c.changed_by })}
                  </button>
                )}
                <button type="button" disabled={busy} onClick={() => chat.startRedraft(loc.location_id)} className={`${btn} text-on-surface-muted hover:bg-surface-container-high`}>
                  {t("answerOther")}
                </button>
              </div>
            </div>
          ) : (
            rowActions && (
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => void chat.redraft(loc.location_id, instruction)} className={`${btn} bg-primary-soft text-primary-hover`}>
                  {t("redraftOne")}
                </button>
                <button type="button" disabled={busy} onClick={() => chat.reject(loc, reasonOf(loc))} className={`${btn} text-error hover:bg-error-container`}>
                  {deleted ? t("keepDeletion", { who: c.changed_by }) : t("dropOne")}
                </button>
              </div>
            )
          )}
        </div>
      )}
    </li>
  );
}
