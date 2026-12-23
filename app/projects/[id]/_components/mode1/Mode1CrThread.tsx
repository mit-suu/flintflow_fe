"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import InfoTip from "@/components/ui/info-tip";
import FilterSelect from "@/components/ui/FilterSelect";
import { CR_MAX_MATERIALS, NEW_CR_SOURCE_KINDS, type CrDetail, type CrLocation } from "@/types/change-request";
import { canKeepViolations, fromApprovedPreview, inApprovedBatch, isAutoRejectReason, isFailing, isWarningPending, type CrChat, type CrChatPrefill, type CrChatSource } from "../../hooks/mode1/useCrChat";
import { CrAskCard, crAskHasOptions, crAskMaterials, crAskQuestions, roundPairs, roundReplyText, sendingPairs } from "./ClarifyPanel";
import { crThreadItems, type CrThreadItem } from "./cr-thread-order";
import { AssumptionsNote, MaterialAdder, MaterialList } from "./CrMaterials";
import AnsweredQuestions, { UserBubble } from "../AnsweredQuestions";
import { OthersPending, ProposalDiff, useLocTitle, useLocShortTitle } from "./LocationDisplay";
import OriginalDiagramChange, { diagramLocationTitle, figureSlotsOf, isDiagramLocation } from "./OriginalDiagramChange";
import OriginalDiagramGroup from "./OriginalDiagramGroup";
import ConflictClusters from "./ConflictClusters";
import { useHoverOnDocument, useShowFigureOnDocument, useViewOnDocument } from "./cr-document-view-context";
import { useMode1Labels } from "./i18n";
import PausedBanner from "./PausedBanner";
import RejectWithNote from "./RejectWithNote";
import CrTimeline from "./CrTimeline";
import { removedOf, removedOfAll } from "./content-removal";
import { personLabel } from "@/lib/person-label";
import type { Flag } from "@/types/spine";
import { SentFlagLine, useFlagChip } from "./composer-chips";
import DisclosureChevron, { SUMMARY_RESET_CLASS } from "@/components/ui/disclosure-chevron";
import CrStepProgress, { stepOfBusy } from "./cr-step-progress";
import { AiWaitLine } from "@/components/ui/ai-activity";

/**
 * FLF-519: câu yêu cầu đầu của CR tạo từ cờ - dòng chip tĩnh "Từ cờ: …" rồi chữ người dùng gõ. Ô gõ để trống thì BE lấy
 * nội dung cờ làm mô tả ⇒ không in lại nội dung đó thành chữ của người dùng.
 */
function RequestBubble({ text, flagIds, flags }: { text: string; flagIds: readonly string[]; flags: readonly Flag[] }) {
  const chip = useFlagChip();
  if (!flagIds.length) return <UserBubble>{text}</UserBubble>;
  const known = flagIds.map((id) => flags.find((f) => f.id === id)).filter((f): f is Flag => !!f);
  const fromFlags = known.length > 0 && text.trim() === known.map((f) => f.message.trim()).filter(Boolean).join("\n");
  return (
    <UserBubble>
      <SentFlagLine titles={known.map((f) => chip(f.id, flags).title)} count={flagIds.length} />
      {!fromFlags && text.trim() ? text : null}
    </UserBubble>
  );
}

/** `flat`: khung chứa các thẻ con đã có viền riêng (danh sách đề xuất, phần liên quan) ⇒ bỏ viền ngoài, chỉ giữ viền trong cùng. */
function AiBubble({ children, label, flat = false }: { children: ReactNode; label?: string; flat?: boolean }) {
  return (
    <div
      className={`self-start w-full text-body text-on-surface flex flex-col gap-2 ${flat ? "py-1" : "bg-surface-container-low rounded-card rounded-bl-[4px] px-3 py-2.5"}`}
      aria-label={label}
    >
      {children}
    </div>
  );
}


const btn = "px-3 py-1 rounded-control text-body font-bold disabled:opacity-50 cursor-pointer";

/**
 * FLF-439 + FLF-546: AI đọc câu vừa gửi là lời rút lại ⇒ hỏi lại trước khi huỷ CR (không quay lại được); không phải rút lại thì
 * làm tiếp với kết quả AI đã đọc (câu đã gửi rồi, không gửi lại).
 */
function WithdrawCard({ crId, answers, busy, onCancelCr, onAnswer }: {
  crId: string;
  answers: readonly string[];
  busy: boolean;
  onCancelCr: () => void;
  onAnswer: () => void;
}) {
  const t = useTranslations("mode1.crThread.withdraw");
  const text = answers.map((a) => a.trim()).filter(Boolean).join(" / ");
  return (
    <AiBubble label={t("label")}>
      <p>{t("question", { crId, text })}</p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" disabled={busy} onClick={onCancelCr} className={`${btn} bg-error-container text-error`}>
          {t("cancelCr", { crId })}
        </button>
        <button type="button" disabled={busy} onClick={onAnswer} className={`${btn} bg-on-surface text-surface`}>
          {t("answer")}
        </button>
      </div>
    </AiBubble>
  );
}

/** Tham chiếu nguồn do hệ thống điền (`chat:…`, `flag:…`, ObjectId / UUID) - người dùng không đọc được. */
export const isMachineRef = (ref: string): boolean => /^(chat|flag):|^[0-9a-f]{24}$|^[0-9a-f-]{36}$/i.test(ref.trim());

/** 3.1 trong chat: chọn nguồn + người yêu cầu cho lệnh sửa đầu tiên. */
function RequesterCard({ me, busy, onStart, onCancel, prefill }: { me: string; busy: boolean; onStart: (s: CrChatSource) => void; onCancel: () => void; prefill?: CrChatPrefill | null }) {
  const t = useTranslations("mode1.crThread.requester");
  const { crSource } = useMode1Labels();
  // FLF-375: lối vào khác đã biết nguồn (gap report, comment…) ⇒ mở sẵn form với đúng nguồn / tham chiếu / người yêu cầu
  const [other, setOther] = useState(!!prefill?.kind);
  const [kind, setKind] = useState<CrChatSource["kind"]>(prefill?.kind ?? "stakeholder_email");
  const [requester, setRequester] = useState(prefill?.requester ?? "");
  // Tham chiếu máy (`chat:<id>`, `flag:<id>`, id) giữ ngầm để gửi BE, không in mã thô vào ô cho người dùng gõ
  const machineRef = prefill?.ref && isMachineRef(prefill.ref) ? prefill.ref : null;
  const [ref, setRef] = useState(machineRef ? "" : (prefill?.ref ?? ""));
  return (
    <AiBubble label={t("label")}>
      <p>{t("intro")}</p>
      {!other ? (
        <div className="flex flex-wrap gap-1.5">
          <button type="button" disabled={busy || !me} onClick={() => onStart({ kind: "verbal", requester: me })} className={`${btn} bg-on-surface text-surface`}>
            {me ? t("meVerbal", { me }) : t("selfVerbal")}
          </button>
          <button type="button" disabled={busy} onClick={() => setOther(true)} className={`${btn} bg-surface-container-high text-on-surface`}>
            {t("other")}
          </button>
          <button type="button" disabled={busy} onClick={onCancel} className={`${btn} text-on-surface-muted`}>
            {t("cancel")}
          </button>
        </div>
      ) : (
        <form
          className="flex flex-col gap-1.5"
          onSubmit={(e) => {
            e.preventDefault();
            if (requester.trim()) onStart({ kind, requester, ref: ref.trim() || machineRef || "" });
          }}
        >
          {/* Đang mở CR: khoá cả form, không chỉ nút */}
          <fieldset disabled={busy} className="flex flex-col gap-1.5 min-w-0 disabled:opacity-60">
          <FilterSelect
            label={t("sourceAria")}
            labelMode="value"
            fullWidth
            portal
            disabled={busy}
            value={kind}
            options={NEW_CR_SOURCE_KINDS.map((k) => ({ value: k, label: crSource(k) }))}
            onChange={setKind}
          />
          <input aria-label={t("requesterAria")} value={requester} onChange={(e) => setRequester(e.target.value)} placeholder={t("requesterPlaceholder")} className="px-2 py-1.5 rounded-control bg-surface-container-high text-body" />
          <input aria-label={t("refAria")} value={ref} onChange={(e) => setRef(e.target.value)} placeholder={t("refPlaceholder")} className="px-2 py-1.5 rounded-control bg-surface-container-high text-body" />
          <div className="flex gap-1.5 justify-end">
            <button type="button" onClick={() => setOther(false)} className={`${btn} text-on-surface-muted`}>
              {t("back")}
            </button>
            <button type="submit" disabled={busy || !requester.trim()} className={`${btn} bg-on-surface text-surface`}>
              {t("open")}
            </button>
          </div>
          </fieldset>
        </form>
      )}
    </AiBubble>
  );
}

/** Chữ sẽ vào tài liệu: nhãn nhỏ + ô so sánh, không bọc thêm khung (ô so sánh đã là khung duy nhất). */
function ProposalBlock({ loc }: { loc: CrLocation }) {
  const t = useTranslations("mode1.crThread.loc");
  return (
    <div className="flex flex-col gap-1">
      <p className="text-caption font-bold text-on-surface-muted">{t("after")}</p>
      <ProposalDiff loc={loc} />
    </div>
  );
}

/**
 * Một phần trong bước đề xuất (3.6–3.9). Bốn trạng thái nhìn khác nhau: **AI chưa đề xuất** (vàng), **chưa đạt kiểm tra**
 * (tên đỏ + lý do + nút để AI sửa), **chờ bạn quyết** (Đồng ý / Sửa lại / Bỏ), **đã đồng ý**. Phẳng, không khung: các thẻ
 * ngăn nhau bằng đường kẻ mảnh.
 */
function LocationCard({ loc, chat }: { loc: CrLocation; chat: CrChat }) {
  const t = useTranslations("mode1.crThread.loc");
  const tDiagram = useTranslations("mode1.originalDiagram");
  const { sectionTitle, humanizeText, violationText } = useMode1Labels();
  const locTitle = useLocTitle();
  const locale = useLocale();
  const p = loc.proposal;
  const failed = isFailing(loc);
  const missing = loc.conclusion === null;
  const accepted = !failed && !missing && chat.isAccepted(loc);
  const busy = chat.busy !== null;
  const warned = isWarningPending(loc);
  const keepable = !!chat.detail && canKeepViolations(chat.detail, loc);
  /** Phần tin chat đang nhắm vào (chip "Đang trả lời"); chỉ tô nền, không đổi bộ nút. */
  const selected = chat.redraftFor === loc.location_id;
  const openEdit = () => chat.startRedraft(loc.location_id);
  // Sơ đồ gốc (§4.13): BE tự đề xuất, không có gì để AI soạn lại — chỉ Đồng ý (thay hình) hoặc Giữ hình gốc
  const diagram = isDiagramLocation(loc);
  const viewOnDocument = useViewOnDocument();
  const hoverOnDocument = useHoverOnDocument();
  // Câu BE viết bằng tiếng Việt ⇒ chỉ in khi giao diện tiếng Việt; tiếng Anh dùng câu nhắc chung bên dưới
  const reasons = failed && locale === "vi" ? readableViolations(loc).map(violationText) : [];

  return (
    <article id={`cr-loc-${loc.location_id}`} onMouseEnter={() => hoverOnDocument?.(loc.location_id)} onMouseLeave={() => hoverOnDocument?.(null)} className="scroll-mt-4 py-3 flex flex-col gap-1.5" aria-label={t("aria", { id: loc.location_id })}>
      <header className="flex items-start gap-2">
        {failed && <Icon name="warning" size={16} className="mt-0.5 shrink-0 text-error" />}
        <p className={`flex-1 min-w-0 text-body font-bold ${failed ? "text-error" : selected ? "text-primary" : "text-on-surface"}`}>
          {failed && `${t("needsFix")} `}
          {viewOnDocument && loc.conclusion === "edit" && !diagram ? (
            // Bấm tên phần ⇒ tài liệu bên phải nhảy tới đúng chỗ này
            <button type="button" onClick={() => viewOnDocument(loc.location_id)} title={t("viewOnDocument")} className="text-left cursor-pointer hover:text-primary rounded-inner focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
              {locTitle(loc)}
            </button>
          ) : diagram ? (
            diagramLocationTitle(loc, tDiagram)
          ) : (
            locTitle(loc)
          )}
          <span className="block text-caption font-medium text-on-surface-muted">{sectionTitle(loc.section_id, loc.section_title)}</span>
        </p>
        {failed ? null : missing ? (
          <span className="shrink-0 text-body font-bold text-accent-gold-text">{t("missing")}</span>
        ) : accepted ? (
          <span className="shrink-0 text-body font-bold text-success">{t("accepted")}</span>
        ) : null}
      </header>

      {missing && <p className="text-accent-gold-text">{t("missingHint")}</p>}
      {/* AI đã giải thích bằng lời thì không lặp lại chữ sau khi sửa (xem trên tài liệu); đề xuất cũ chưa có câu thì in như trước */}
      {p?.explanation && !diagram && <p className="text-on-surface"><AiText text={p.explanation} /></p>}
      {loc.conclusion === "edit" && p && (diagram ? <OriginalDiagramChange loc={loc} /> : p.explanation ? null : <ProposalBlock loc={loc} />)}
      {!failed && !missing && !accepted && <RedoNote loc={loc} />}
      <OthersPending loc={loc} />
      {loc.conclusion === "comment" && p?.comment_text && <p className="text-info flex items-start gap-1.5"><Icon name="info" size={14} className="mt-0.5 shrink-0" /><span>{humanizeText(p.comment_text)}</span></p>}
      {loc.reason && !missing && !diagram && !p?.explanation && <p className="text-caption text-on-surface-muted">{t("reason", { reason: humanizeText(loc.reason) })}</p>}
      <AssumptionsNote assumptions={p?.assumptions} />

      {warned && loc.warning && (
        // C-4: AI cảnh báo yêu cầu ở chỗ này - chưa chọn "Vẫn làm" hay bỏ thì chưa gửi duyệt được
        <div className="text-accent-gold-text" aria-label={t("warningAria")}>
          <p className="font-bold">{t("warningTitle")}</p>
          <p>{humanizeText(loc.warning.reason)}</p>
          <p className="text-caption mt-0.5">{t("proceedHint")}</p>
        </div>
      )}
      {(loc.kept_violations?.length ?? 0) > 0 && <p className="text-accent-gold-text">{t("keptNote")}</p>}

      {failed && (
        // FLF-375: không in thông báo luật nội bộ (op_not_allowed, path…); FLF-519: lỗi kiểm tra đã viết bằng lời (lệch nội dung,
        // câu đếm sai, mâu thuẫn đã quyết…) thì nói đúng lý do đó
        <div className="flex flex-col gap-1" aria-label={t("failedAria")}>
          {reasons.map((r, i) => (
            <p key={i} className="text-on-surface">{t("autoCheck", { reason: r })}</p>
          ))}
          <p className="text-on-surface-muted">{loc.verify!.violations.some((v) => v.rule === "value_changed") ? t("askChanged") : t("askFailed")}</p>
        </div>
      )}
      {!failed && (loc.verify?.ai_flags.length ?? 0) > 0 && (
        <div className="text-accent-gold-text" aria-label={t("aiFlagsAria")}>
          <p className="font-bold">{t("aiFlagsTitle")}</p>
          <ul className="list-disc pl-5">
            {loc.verify!.ai_flags.map((f, i) => (
              <li key={i}>{humanizeText(f.message)}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Phần trượt / chưa có đề xuất: ô sửa lại mở sẵn — không phải đi tìm nút */}
      {chat.canRedraft && failed ? (
        // FLF-519: thẻ "Cần sửa" - một nút chính để AI sửa theo đúng lý do kiểm tra, gõ hướng khác ở ô chat, hoặc bỏ phần này
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-0.5 -ml-1.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void chat.redraft(loc.location_id, reasons.length ? t("fixInstruction", { reasons: reasons.join("; ") }) : t("fixInstructionPlain"))}
              className={`${act} text-primary`}
            >
              {t("aiFix")}
            </button>
            {!diagram && (
              <button type="button" disabled={busy} onClick={openEdit} className={`${act} text-on-surface-muted`}>
                {t("fixOther")}
              </button>
            )}
            {keepable && (
              <button type="button" disabled={busy} onClick={() => chat.keep(loc)} className={`${act} text-on-surface-muted`}>
                {t("keep")}
              </button>
            )}
            <RejectWithNote label={t("dropPart")} align="left" disabled={busy} onReject={(note) => chat.reject(loc, note)} className={`${act} text-error`} />
          </div>
          {keepable && <p className="text-caption text-on-surface-muted">{t("keepHint")}</p>}
        </div>
      ) : chat.canRedraft && missing ? (
        <>
          {/* Hướng sửa gõ ở ô chat chính (chip "Đang trả lời"), không mở thêm ô gõ trong thẻ */}
          <div>
            <button type="button" disabled={busy} onClick={openEdit} className={`${act} text-on-surface-muted`}>
              {t("fixOther")}
            </button>
          </div>
          {keepable && (
            // C-5: chỉ lỗi luật (cờ đỏ mới) - lỗi "chữ cũ không còn khớp" không có lựa chọn này
            <div className="flex flex-col gap-1">
              <div>
                <button type="button" disabled={busy} onClick={() => chat.keep(loc)} className={`${act} text-on-surface-muted`}>
                  {t("keep")}
                </button>
              </div>
              <p className="text-caption text-on-surface-muted">{t("keepHint")}</p>
            </div>
          )}
          <div>
            {missing ? (
              <button type="button" disabled={busy} onClick={() => chat.reject(loc)} className={`${act} text-error`}>
                {t("skipMissing")}
              </button>
            ) : (
              <RejectWithNote label={t("dropThis")} align="left" disabled={busy} onReject={(note) => chat.reject(loc, note)} className={`${act} text-error`} />
            )}
          </div>
        </>
      ) : !accepted && !missing ? (
        <div className="flex flex-wrap gap-0.5 -ml-1.5">
          {warned ? (
            <button type="button" disabled={busy || !chat.canRedraft} onClick={() => chat.proceed(loc)} className={`${act} text-on-surface`}>
              {t("proceed")}
            </button>
          ) : (
            <button type="button" disabled={busy} onClick={() => chat.accept(loc)} className={`${act} text-success`}>
              {t("accept")}
            </button>
          )}
          {chat.canRedraft && !diagram && (
            <button type="button" disabled={busy} onClick={openEdit} className={`${act} text-on-surface-muted`}>
              {t("redo")}
            </button>
          )}
          <RejectWithNote label={diagram ? t("keepDiagram") : t("reject")} align="left" disabled={busy} onReject={(note) => chat.reject(loc, note)} className={`${act} text-error`} />
        </div>
      ) : null}
    </article>
  );
}

/**
 * FLF-318: CR mang lô đã duyệt ở bản xem trước — như trước baseline, không bắt duyệt lại từng phần: một khung tóm tắt, mỗi
 * phần mở ra xem được thay đổi. Phần trượt kiểm (nếu có) vẫn hiện thẻ riêng để sửa / bỏ.
 */
function ApprovedBatch({ locations, failing, chat }: { locations: CrLocation[]; failing: CrLocation[]; chat: CrChat }) {
  const t = useTranslations("mode1.crThread.approved");
  const tDiagram = useTranslations("mode1.originalDiagram");
  const { sectionTitle } = useMode1Labels();
  const locTitle = useLocTitle();
  const ready = locations.filter((l) => !failing.includes(l));
  const strong = (c: ReactNode) => <strong>{c}</strong>;
  const bad = (c: ReactNode) => <strong className="text-error">{c}</strong>;
  return (
    <AiBubble label={t("label")} flat>
      <p>
        {t.rich("summary", { total: locations.length, ready: ready.length, strong })}
        {failing.length > 0 && <> {t.rich("summaryFailing", { count: failing.length, bad })}</>}
      </p>
      <ul className="flex flex-col gap-0.5">
        {ready.map((l) => (
          <li key={l.location_id}>
            <details className="group">
              <summary className={`${SUMMARY_RESET_CLASS} flex items-center gap-2 min-h-10 px-2 py-1.5 rounded-control cursor-pointer hover:bg-surface-container-low`}>
                <Icon name="check" size={14} weight="bold" className="text-success" />
                <strong className="min-w-0 truncate text-on-surface">{isDiagramLocation(l) ? diagramLocationTitle(l, tDiagram) : locTitle(l)}</strong>
                <span className="min-w-0 truncate text-on-surface-muted">{sectionTitle(l.section_id, l.section_title)}</span>
                <DisclosureChevron className="ml-auto text-on-surface-muted" />
              </summary>
              <div className="mt-1.5 pl-8">
                {l.proposal && (isDiagramLocation(l) ? <OriginalDiagramChange loc={l} /> : <ProposalDiff loc={l} />)}
                <AssumptionsNote assumptions={l.proposal?.assumptions} />
              </div>
            </details>
          </li>
        ))}
      </ul>
      {failing.length > 0 && (
        <div className="flex flex-col gap-2">
          {failing.map((l) => (
            <LocationCard key={l.location_id} loc={l} chat={chat} />
          ))}
        </div>
      )}
    </AiBubble>
  );
}

/**
 * FLF-375: phần phải quyết riêng (thẻ có nút riêng, "Đồng ý tất cả" không duyệt luôn) — trượt kiểm, AI chưa đề xuất, thay
 * sơ đồ gốc (§4.13), hoặc có lưu ý của AI.
 */
export const needsOwnCard = (l: CrLocation): boolean => isFailing(l) || l.conclusion === null || isDiagramLocation(l) || (l.verify?.ai_flags.length ?? 0) > 0 || !!l.conflict || isWarningPending(l) || (l.kept_violations?.length ?? 0) > 0;

/** FLF-519: luật kiểm tra mà câu BE viết bằng lời thường (lệch nội dung, câu đếm, mâu thuẫn đã quyết…) - in được cho người dùng. */
const READABLE_VIOLATION_RULES: ReadonlySet<string> = new Set([
  "new_red_flag",
  "count_mismatch",
  "request_not_done",
  "request_not_met",
  "contradiction_decided",
  "answer_not_applied",
  "function_no_use_case",
  "use_case_emptied",
  "wrong_language",
  "element_missing",
]);
const readableViolations = (l: CrLocation) => (l.verify?.violations ?? []).filter((v) => READABLE_VIOLATION_RULES.has(v.rule));

/** FLF-555: AI đã soạn lại đề xuất này sau khi kiểm - nói rõ vì sao phải đồng ý lại. Câu BE là tiếng Việt ⇒ giao diện khác in câu chung. */
function RedoNote({ loc }: { loc: CrLocation }) {
  const t = useTranslations("mode1.crThread.loc");
  const locale = useLocale();
  const { violationText } = useMode1Labels();
  if (!loc.redo_reasons?.length) return null;
  const reasons = locale === "vi" ? loc.redo_reasons.filter((v) => READABLE_VIOLATION_RULES.has(v.rule)).map(violationText) : [];
  return <p className="text-on-surface-muted">{reasons.length ? t("redoneBecause", { reason: reasons.join(" ") }) : t("redone")}</p>;
}

/** Kiểu thay đổi của một chỗ - để gom nhóm Sửa / Thêm / Bỏ / Ghi chú như lời AI trả lời. */
type ChangeKind = "edit" | "add" | "remove" | "comment";
const KINDS: readonly ChangeKind[] = ["edit", "add", "remove", "comment"];
const KIND_ICON = { edit: "pencil", add: "plus", remove: "trash", comment: "info" } as const;
const kindOf = (l: CrLocation): ChangeKind => {
  if (l.conclusion === "comment") return "comment";
  const change = l.display?.change;
  if (change === "add" || change === "remove") return change;
  if (removedOf(l).length) return "remove";
  return l.path.endsWith("[]") ? "add" : "edit";
};

/** Câu AI viết cho người dùng: chỉ hiểu `**đậm**` (giá trị mới), phần còn lại in nguyên văn. */
function AiText({ text }: { text: string }) {
  return <>{text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i} className="font-bold">{part}</strong> : part))}</>;
}

/** Câu người dùng hỏi giữa chừng + câu AI trả lời. */
function SideExchange({ question, reply }: { question: string; reply: string }) {
  const t = useTranslations("mode1.crThread");
  return (
    <div className="flex flex-col gap-2">
      <UserBubble>{question}</UserBubble>
      <AiBubble label={t("replyLabel")} flat>
        <AiReply text={reply} />
      </AiBubble>
    </div>
  );
}

/** Một mục của luồng làm rõ (`crThreadItems`): vòng hỏi-đáp, câu hỏi giữa chừng, lệnh gộp. */
function CrThreadEntry({ item }: { item: CrThreadItem }) {
  const t = useTranslations("mode1.crThread");
  switch (item.kind) {
    case "rounds":
      return (
        <AiBubble label={t("clarifyLabel")} flat>
          <AnsweredQuestions pairs={item.rounds.flatMap(roundPairs)} />
        </AiBubble>
      );
    case "asked":
      // Câu hỏi của vòng mà người dùng hỏi lại trước khi trả lời: chỉ câu hỏi, câu trả lời đứng sau cặp hỏi giữa chừng
      return (
        <AiBubble label={t("clarifyLabel")} flat>
          <AnsweredQuestions pairs={item.round.questions.map((question) => ({ question, answer: "", bubble: false }))} />
        </AiBubble>
      );
    case "reply": {
      const text = roundReplyText(item.round);
      return text ? <UserBubble>{text}</UserBubble> : null;
    }
    case "side":
      return <SideExchange question={item.message.question} reply={item.message.reply} />;
    case "amend":
      return <UserBubble>{item.text}</UserBubble>;
  }
}

/**
 * Lời AI trả lời trong khung CR như chat thường (không khung): đoạn cách nhau dòng trống, "- " / "1. " thành danh sách
 * (thụt vào = danh sách con), `**đậm**`. Không dựng HTML từ chữ model.
 */
function AiReply({ text }: { text: string }) {
  type List = { ordered: boolean; items: { text: string; sub: string[] }[] };
  const blocks: ReactNode[] = [];
  let list = null as List | null;
  const flush = (l: List | null) => {
    if (!l) return;
    const Tag = l.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length} className={`${l.ordered ? "list-decimal" : "list-disc"} pl-5 flex flex-col gap-1`}>
        {l.items.map((it, i) => (
          <li key={i}>
            <AiText text={it.text} />
            {it.sub.length > 0 && (
              <ul className="list-disc pl-5 text-on-surface-muted">
                {it.sub.map((s, j) => (
                  <li key={j}>
                    <AiText text={s} />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </Tag>
    );
  };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const m = /^(\s*)(?:([-*])|(\d+)[.)])\s+(.*)$/.exec(line);
    const current: List | null = list;
    if (m) {
      if (m[1].length >= 2 && current && current.items.length > 0) current.items[current.items.length - 1].sub.push(m[4]);
      else {
        const ordered = !!m[3];
        if (!current || current.ordered !== ordered) {
          flush(current);
          list = { ordered, items: [{ text: m[4], sub: [] }] };
        } else current.items.push({ text: m[4], sub: [] });
      }
    } else {
      flush(current);
      list = null;
      if (line.trim()) blocks.push(<p key={blocks.length}><AiText text={line} /></p>);
    }
  }
  flush(list);
  return <div className="flex flex-col gap-2 text-on-surface">{blocks}</div>;
}

/** Chú thích các hình gốc của một vị trí (cách tài liệu đặt chú thích), bỏ trùng và rỗng. */
const figureCaptionsOf = (l: CrLocation): string[] => [...new Set(figureSlotsOf(l.current_text, l.path).map((f) => f.caption.trim()).filter(Boolean))];

/** Tên một chỗ trong danh sách: mã ngắn (đậm khi `strong`) · mục (chữ thường, mờ). Hình gốc: loại hình · chú thích hình (không có thì mục chứa hình). */
function useLocName(): (l: CrLocation) => { code: string; section: string } {
  const tDiagram = useTranslations("mode1.originalDiagram");
  const { sectionTitle } = useMode1Labels();
  const short = useLocShortTitle();
  return (l) => (isDiagramLocation(l) ? { code: diagramLocationTitle(l, tDiagram), section: figureCaptionsOf(l).join(", ") || sectionTitle(l.section_id, l.section_title) } : { code: short(l), section: sectionTitle(l.section_id, l.section_title) });
}

function LocName({ loc, strong = false }: { loc: CrLocation; strong?: boolean }) {
  const { code, section } = useLocName()(loc);
  return (
    <>
      <span className={strong ? "font-bold" : undefined}>{code}</span>
      {section && <span className="font-normal text-on-surface-muted"> · {section}</span>}
    </>
  );
}

/** Một nhóm trong lời đề xuất: tiêu đề (cấp 1) rồi các chỗ thụt vào (cấp 2), kẻ mảnh giữa các chỗ. */
function BatchGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col" aria-label={title}>
      <h4 className="text-body font-bold text-on-surface">{title}</h4>
      <ul className="pl-4 flex flex-col divide-y-[0.5px] divide-outline">{children}</ul>
    </section>
  );
}

/** Nhóm ít khi cần đụng tới (giữ nguyên, bạn đã bỏ): gấp thành một dòng "N chỗ …", bấm mới mở danh sách. */
function CollapsedGroup({ summary, children }: { summary: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary aria-label={summary} className={`${SUMMARY_RESET_CLASS} flex items-center gap-2 py-1 rounded-control cursor-pointer text-body font-bold text-on-surface hover:text-primary`}>
        {summary}
        <DisclosureChevron className="text-on-surface-muted" />
      </summary>
      <ul className="pl-4 flex flex-col divide-y-[0.5px] divide-outline">{children}</ul>
    </details>
  );
}

/** Dòng một chỗ: icon | tên + nút (cùng hàng) / lời giải thích ngay dưới, thẳng hàng với tên (cấp 3). */
const rowCls = "scroll-mt-4 grid grid-cols-[16px_1fr] gap-x-3 py-2.5";

/** Nút chữ (không nền) trong dòng đề xuất / thẻ quyết riêng. */
const act = "px-1.5 py-0.5 rounded-inner text-body font-bold cursor-pointer hover:bg-surface-container-high disabled:opacity-50 disabled:cursor-default";

/** Câu giải thích một chỗ: lời AI (ngôn ngữ chat); đề xuất cũ chưa có thì dùng lý do. */
const explainOf = (l: CrLocation, humanize: (s: string) => string): string | null =>
  l.proposal?.explanation ?? (l.reason && !isAutoRejectReason(l.reason) ? humanize(l.reason) : null);

/**
 * Một chỗ trong lời đề xuất: icon kiểu đổi + tên ngắn (bấm ⇒ chọn cho ô chat + tài liệu nhảy tới, rê chuột ⇒ viền giữ trên tài
 * liệu) + câu AI giải thích + nút chữ Đồng ý / Sửa lại / Bỏ. Đã đồng ý ⇒ chữ "Đã đồng ý". Chỗ bạn đã bỏ không nằm ở đây.
 */
function BatchRow({ loc, chat }: { loc: CrLocation; chat: CrChat }) {
  const t = useTranslations("mode1.crThread.batch");
  const tLoc = useTranslations("mode1.crThread.loc");
  const { humanizeText } = useMode1Labels();
  const locTitle = useLocTitle();
  const viewOnDocument = useViewOnDocument();
  const hoverOnDocument = useHoverOnDocument();
  /** Phần tin chat đang nhắm vào (chip "Đang trả lời"): tên đổi màu chính, viền giữ trên tài liệu. */
  const selected = chat.redraftFor === loc.location_id;
  const p = loc.proposal;
  const accepted = chat.isAccepted(loc);
  const busy = chat.busy !== null;
  const title = locTitle(loc);
  const canView = !!viewOnDocument && loc.conclusion === "edit";
  const canPick = chat.canRedraft && !accepted && loc.conclusion === "edit";
  const desc = explainOf(loc, humanizeText);

  return (
    <li id={`cr-loc-${loc.location_id}`} aria-current={selected || undefined} onMouseEnter={() => hoverOnDocument?.(loc.location_id)} onMouseLeave={() => hoverOnDocument?.(null)} className={rowCls}>
      <Icon name={KIND_ICON[kindOf(loc)]} size={16} className="mt-0.5 text-on-surface-muted" />
      <div className="min-w-0 flex flex-col gap-0.5">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <button
            type="button"
            // Bấm tên = xem bên tài liệu; muốn gõ hướng sửa thì bấm "Sửa lại" (chip trong ô chat chỉ đến từ đó)
            disabled={!canView}
            onClick={() => canView && viewOnDocument(loc.location_id)}
            title={canView ? tLoc("viewOnDocument") : undefined}
            className={`min-w-0 text-left text-body rounded-inner decoration-primary underline-offset-[3px] enabled:cursor-pointer enabled:hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${selected ? "text-primary" : "text-on-surface"}`}
          >
            <LocName loc={loc} strong />
          </button>
          <span className="ml-auto flex items-center gap-0.5">
            {accepted ? (
              <span className="text-body font-bold text-success">{tLoc("accepted")}</span>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => chat.accept(loc)} aria-label={t("acceptRow", { title })} className={`${act} text-success`}>
                  {tLoc("accept")}
                </button>
                {canPick && (
                  <button type="button" disabled={busy} onClick={() => chat.startRedraft(loc.location_id)} aria-label={t("redoRow", { title })} className={`${act} text-on-surface-muted`}>
                    {tLoc("redo")}
                  </button>
                )}
                <RejectWithNote label={tLoc("reject")} ariaLabel={t("rejectRow", { title })} disabled={busy} onReject={(note) => chat.reject(loc, note)} className={`${act} text-error`} />
              </>
            )}
          </span>
        </div>
        {desc && (
          <p className="text-on-surface">
            <AiText text={desc} />
          </p>
        )}
        {loc.conclusion === "comment" && p?.comment_text && (
          <p className="flex items-start gap-1.5 text-info">
            <Icon name="info" size={14} className="mt-0.5 shrink-0" />
            <span>{humanizeText(p.comment_text)}</span>
          </p>
        )}
        {!accepted && <RedoNote loc={loc} />}
        <OthersPending loc={loc} />
        <AssumptionsNote assumptions={p?.assumptions} />
      </div>
    </li>
  );
}

/** Chỗ AI xem nhưng giữ nguyên: nhóm "Giữ nguyên", mỗi chỗ tên ngắn (+ "Vẫn muốn sửa") và lý do của AI ngay dưới. */
function UnchangedList({ locations, chat }: { locations: CrLocation[]; chat: CrChat }) {
  const t = useTranslations("mode1.crThread.dropped");
  const tLoc = useTranslations("mode1.crThread.loc");
  const { humanizeText } = useMode1Labels();
  const showFigure = useShowFigureOnDocument();
  if (!locations.length) return null;
  const action = (l: CrLocation) =>
    !chat.canRedraft ? null : isDiagramLocation(l) ? (
      // BE tính lại ngay (không AI): dữ liệu hình thể hiện đã đổi thì đề xuất thay hình quay lại. Nhãn ngắn, câu đầy đủ ở tooltip
      <button type="button" disabled={chat.busy !== null} onClick={() => void chat.redraft(l.location_id, "Tính lại đề xuất vẽ lại hình gốc")} title={t("recheckDiagram")} aria-label={t("recheckDiagram")} className={`${act} text-on-surface-muted`}>
        {t("recheck")}
      </button>
    ) : chat.redraftFor === l.location_id ? null : (
      <button type="button" disabled={chat.busy !== null} onClick={() => chat.startRedraft(l.location_id)} className={`${act} text-on-surface-muted`}>
        {t("askChange")}
      </button>
    );
  return (
    <CollapsedGroup summary={t("unchangedSummary", { count: locations.length })}>
      {locations.map((l) => (
        <li key={l.location_id} id={`cr-loc-${l.location_id}`} className={rowCls}>
          <Icon name="eye" size={16} className="mt-0.5 text-on-surface-muted" />
          <div className="min-w-0 flex flex-col gap-0.5">
            <div className="flex items-baseline gap-2">
              {showFigure && isDiagramLocation(l) ? (
                // Hình gốc giữ nguyên: bấm tên ⇒ tài liệu cuộn tới đúng hình đó
                <button
                  type="button"
                  onClick={() => showFigure(l.section_id, figureCaptionsOf(l))}
                  title={tLoc("viewOnDocument")}
                  className="min-w-0 text-left text-body text-on-surface rounded-inner decoration-primary underline-offset-[3px] cursor-pointer hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <LocName loc={l} strong />
                </button>
              ) : (
                <span className="min-w-0">
                  <LocName loc={l} strong />
                </span>
              )}
              <span className="ml-auto shrink-0">{action(l)}</span>
            </div>
            <p className="text-on-surface-muted">
              <AiText text={explainOf(l, humanizeText) ?? t("noReason")} />
            </p>
          </div>
        </li>
      ))}
    </CollapsedGroup>
  );
}

/** Đề xuất bạn đã bỏ: nhóm "Bạn đã bỏ" ở cuối, chữ mờ, "Đưa lại" chép về bản AI đã soạn (không có bản đó thì gõ hướng sửa). */
function UserDroppedList({ locations, chat }: { locations: CrLocation[]; chat: CrChat }) {
  const t = useTranslations("mode1.crThread.dropped");
  if (!locations.length) return null;
  return (
    <CollapsedGroup summary={t("userDroppedSummary", { count: locations.length })}>
      {locations.map((l) => (
        <li key={l.location_id} id={`cr-loc-${l.location_id}`} className={`${rowCls} text-on-surface-muted`}>
          <Icon name={KIND_ICON[kindOf(l)]} size={16} className="mt-0.5" />
          <div className="min-w-0 flex flex-col gap-0.5">
            <div className="flex items-baseline gap-2">
              <span className="min-w-0">
                <LocName loc={l} strong />
              </span>
              {/* Chỉ khi còn bản AI đã soạn: đưa lại = lấy lại đúng đề xuất đó (lỡ bấm Bỏ), không bắt gõ lại */}
              {l.can_restore && (
                <button
                  type="button"
                  disabled={chat.busy !== null}
                  onClick={() => chat.restore(l)}
                  className={`${act} ml-auto shrink-0 text-primary`}
                >
                  {t("bringBack")}
                </button>
              )}
            </div>
            <p>{t("keptNote")}</p>
          </div>
        </li>
      ))}
    </CollapsedGroup>
  );
}

/**
 * FLF-375: lời đề xuất như một câu trả lời của AI - câu mở đầu đếm số chỗ, việc cần bạn quyết riêng lên đầu, rồi các nhóm
 * Sửa / Thêm / Bỏ / Ghi chú (dòng phẳng, kẻ mảnh), chỗ không đổi, đề xuất bạn đã bỏ (một dòng mờ, "Đưa lại"), **Đồng ý tất cả**.
 */
function ProposalBatch({ projectId, locations, dropped, chat }: { projectId: string; locations: CrLocation[]; dropped: CrLocation[]; chat: CrChat }) {
  const t = useTranslations("mode1.crThread.batch");
  const locale = useLocale();
  const viewOnDocument = useViewOnDocument();
  const userDropped = dropped.filter((l) => l.manual && !isDiagramLocation(l));
  const rows = locations.filter((l) => !needsOwnCard(l));
  // Hình gốc sẽ bị thay (đề xuất của code, kiểm đạt) ⇒ một khối có ảnh trước / sau thay cho mỗi hình một thẻ chữ
  const diagrams = locations.filter((l) => isDiagramLocation(l) && l.conclusion === "edit" && !!l.proposal && !isFailing(l));
  const own = locations.filter((l) => needsOwnCard(l) && !diagrams.includes(l));
  const live = rows.filter((l) => l.conclusion !== "not_related");
  const pending = live.filter((l) => !chat.isAccepted(l));
  const canViewAll = !!viewOnDocument && live.some((l) => l.conclusion === "edit");
  const groups = KINDS.map((kind) => ({ kind, items: rows.filter((l) => kindOf(l) === kind) })).filter((g) => g.items.length > 0);
  const parts = KINDS.map((kind) => ({ kind, count: live.filter((l) => kindOf(l) === kind).length }))
    .filter((x) => x.count > 0)
    .map((x) => t(`part.${x.kind}`, { count: x.count }));
  return (
    <div className="flex flex-col gap-4">
      {parts.length > 0 && <p>{t("intro", { parts: new Intl.ListFormat(locale, { type: "conjunction" }).format(parts) })}</p>}
      {/* FLF-375 (spec 04): việc cần bạn quyết lên đầu */}
      <OriginalDiagramGroup projectId={projectId} locations={diagrams} chat={chat} />
      {own.length > 0 && (
        <section className="flex flex-col" aria-label={t("ownAria")}>
          <h4 className="text-body font-bold text-accent-gold-text">{t("ownTitle", { count: own.length })}</h4>
          <div className="flex flex-col divide-y-[0.5px] divide-outline">
            {own.map((l) => (
              <LocationCard key={l.location_id} loc={l} chat={chat} />
            ))}
          </div>
        </section>
      )}
      {groups.map((g) => (
        <BatchGroup key={g.kind} title={t(`group.${g.kind}`)}>
          {g.items.map((l) => (
            <BatchRow key={l.location_id} loc={l} chat={chat} />
          ))}
        </BatchGroup>
      ))}
      <UnchangedList locations={dropped.filter((l) => !userDropped.includes(l))} chat={chat} />
      <UserDroppedList locations={userDropped} chat={chat} />
      {canViewAll && <p className="text-on-surface-muted">{t("clickHint")}</p>}
      {/* Cuối danh sách: đọc hết đề xuất rồi mới quyết. Chỉ một phần chờ quyết thì nút Đồng ý của dòng đó là đủ, không lặp "Đồng ý tất cả" */}
      {(pending.length > 1 || canViewAll) && (
        <div className="flex flex-wrap items-center gap-2">
          {pending.length > 1 && (
            <>
              <button type="button" disabled={chat.busy !== null} onClick={() => chat.acceptMany(pending)} className={`${btn} bg-on-surface text-surface`}>
                {t("acceptAll", { count: pending.length })}
              </button>
              <InfoTip text={t("perRowHint")} />
            </>
          )}
          {/* Mở lại khung xem đề xuất trên tài liệu (tự mở một lần khi đề xuất vừa xong; đã Thoát thì mở bằng nút này) */}
          {canViewAll && (
            <button type="button" onClick={() => viewOnDocument(null)} className={`${btn} inline-flex items-center gap-1.5 bg-primary-soft text-primary`}>
              <Icon name="file" size={14} />
              {t("viewAllOnDocument")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Mode 1 v3 phase 8 — luồng change request trong khung chat bên trái. Dựng lại hoàn toàn từ `CrDetail` (không lưu tin
 * nhắn riêng): lệnh sửa của người dùng ⇒ ① làm rõ (câu hỏi + gợi ý + tài liệu) ⇒ ② phần liên quan ⇒ ③ đề xuất — mọi
 * phần cần quyết, kể cả phần AI bỏ sót và phần trượt kiểm (Đồng ý / Sửa lại / Bỏ) ⇒ ④ kiểm ⇒ Gửi cho Lead.
 */
/**
 * BF §3.2: đề xuất chưa xác nhận **treo ở người yêu cầu** — người khác mở CR này chỉ thấy "đang treo ở X", không có nút
 * xác nhận (họ không có bối cảnh, người xác nhận đứng tên thay đổi).
 */
function ReadyToSubmit({ c, locations, chat, myUserId, packagePending, isLead }: { c: CrDetail["change_request"]; locations: CrLocation[]; chat: CrChat; myUserId: string | null; packagePending: boolean; isLead: boolean }) {
  const t = useTranslations("mode1.crThread");
  const removed = removedOfAll(locations);
  const notMine = myUserId !== null && c.created_by !== myUserId;
  // Bỏ hết đề xuất ⇒ CR không đổi gì trong tài liệu: xác nhận vô nghĩa (cờ tạo ra CR vẫn còn) ⇒ ẩn nút, nói rõ, cho huỷ
  const empty = !locations.some((l) => l.conclusion === "edit" || l.conclusion === "comment");
  return (
    <AiBubble label={t("readyLabel")} flat>
      {notMine ? (
        <p className="text-accent-gold-text">{t("notRequester", { who: personLabel(c.created_by_name, c.created_by_email, c.requester) ?? "" })}</p>
      ) : empty ? (
        <>
          <p>{(c.flag_ids?.length ?? 0) > 0 ? t("readyEmptyFlag") : t("readyEmpty")}</p>
          <div>
            <button type="button" disabled={chat.busy !== null} onClick={chat.cancelEmpty} className={`${act} -ml-1.5 text-error`}>
              {t("cancelEmpty", { crId: c.cr_id })}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>{t("readyText")}</p>
          {removed.length > 0 && (
            <p role="note" className="text-body text-accent-gold-text">
              {t("removesContent", { items: removed.slice(0, 5).join("; ") })}
              {removed.length > 5 ? ` ${t("removesContentMore", { count: removed.length - 5 })}` : ""}
            </p>
          )}
          {/* Gói chờ Lead duyệt ⇒ bản nháp khoá với mọi người (BF C-7): không hiện nút bấm rồi mới báo lỗi, nói luôn cách mở khoá */}
          {packagePending ? (
            <p role="note" className="text-body text-accent-gold-text">
              {isLead ? t("lockedLead", { crId: c.cr_id }) : t("lockedAnalyst", { crId: c.cr_id })}
            </p>
          ) : (
            <div className="flex gap-1.5">
              <button type="button" disabled={chat.busy !== null} onClick={chat.submit} className={`${btn} bg-primary text-on-primary hover:bg-primary-hover`}>
                {t("submit")}
              </button>
            </div>
          )}
          <p className="text-on-surface-muted text-body">{t("readyMore", { crId: c.cr_id })}</p>
        </>
      )}
    </AiBubble>
  );
}

/** Link thêm tài liệu đi kèm câu đang hỏi - trên thẻ hỏi, hoặc ngay dưới câu hỏi khi không có thẻ. */
function AskMaterialAdder({ chat, count }: { chat: CrChat; count: number }) {
  return (
    <MaterialAdder
      variant="links"
      busy={chat.busy === "material"}
      full={count >= CR_MAX_MATERIALS}
      onAddText={(name, text) => chat.addMaterialText(name, text)}
      onAddFile={(file) => chat.addMaterialFile(file)}
    />
  );
}

/**
 * FLF-529: câu làm rõ đang hỏi của CR - thẻ hỏi dùng chung của chat thường, đặt trên ô chat (`ChatPane.questionCard`). `null`
 * khi CR không chờ trả lời (hoặc đang gửi câu trả lời: câu vừa gửi đã hiện trong luồng tin), hoặc mọi câu đều không có lựa chọn
 * (FLF-551: câu hỏi nằm trong luồng tin, trả lời ở ô chat).
 */
export function CrAskPanel({ chat }: { chat: CrChat }) {
  const t = useTranslations("mode1.clarify");
  const locale = useLocale();
  const d = chat.detail;
  if (!d || d.change_request.status !== "awaiting_answers" || d.pending_questions.length === 0 || chat.answering || !crAskHasOptions(d.change_request)) return null;
  const c = d.change_request;
  const editable = !c.paused;
  const attached = crAskMaterials(c).map((m) => ({ key: m.material_id, name: m.name }));
  const fromFile = attached.length > 0 ? t("fromAttached", { name: attached.map((a) => a.name).join(", ") }) : null;
  return (
    <CrAskCard
      cardKey={`${c.cr_id}:${c.clarifications.length}`}
      questions={crAskQuestions(c, d.pending_questions, locale, fromFile)}
      onAnswer={chat.answer}
      busy={chat.busy !== null}
      materials={editable ? <AskMaterialAdder chat={chat} count={c.materials.length} /> : undefined}
      attached={attached}
      onRemoveAttached={editable ? (id) => void chat.removeMaterial(id) : undefined}
    />
  );
}

/** Mã CR + người yêu cầu + tiến trình: ghim ở đầu khung chat (`ChatPane.pinned`), ngoài vùng cuộn. Chưa mở CR ⇒ không có. */
export function CrThreadHeader({ projectId, chat }: { projectId: string; chat: CrChat }) {
  const t = useTranslations("mode1.crThread");
  const c = chat.detail?.change_request;
  if (!c) return null;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2 text-body text-on-surface-muted">
        <span className="font-bold text-primary-hover">{c.cr_id}</span>
        <span className="truncate">· {c.requester}</span>
        <Link href={`/projects/${projectId}/change-requests/${c.cr_id}`} className="ml-auto underline shrink-0">
          {t("openCr")}
        </Link>
      </div>
      <CrTimeline status={c.status} compact />
    </div>
  );
}

/**
 * `showGuide`: khung chat còn trống (chưa có tin nào). Câu hướng dẫn chỉ là lời mở đầu - đã có hội thoại phía trên thì không
 * chèn nó xuống cuối luồng tin.
 */
export default function Mode1CrThread({ projectId, chat, me, myUserId = null, canTopUp = true, flags = [], showGuide = true, packagePending = false, isLead = false }: { projectId: string; chat: CrChat; me: string; myUserId?: string | null; canTopUp?: boolean; flags?: readonly Flag[]; showGuide?: boolean; /** Gói thay đổi đang chờ Lead duyệt (bản nháp khoá). */ packagePending?: boolean; isLead?: boolean }) {
  const t = useTranslations("mode1.crThread");
  const { sectionTitle } = useMode1Labels();
  const locTitle = useLocTitle();
  const d = chat.detail;
  const busy = chat.busy !== null;

  const errorBox = chat.error && (
    <div role="alert" className="bg-error-container text-error rounded-control px-3 py-2 text-body flex items-start gap-2">
      <span className="flex-1 flex flex-col gap-1.5 items-start">
        {chat.error}
        {chat.ownOpen && (
          // CR_OWN_OPEN: mỗi người một CR mở - mở lại CR đang dở thay vì tạo mới
          <button type="button" disabled={busy} onClick={() => void chat.openOwn()} className={`${btn} bg-on-surface text-surface`}>
            {chat.ownOpen.crId ? t("openOwn", { crId: chat.ownOpen.crId }) : t("openOwnAny")}
          </button>
        )}
      </span>
      <button type="button" onClick={chat.clearError} aria-label={t("errorClose")} className="hover:opacity-75">
        <Icon name="close" size={14} />
      </button>
    </div>
  );
  // Lô đã duyệt ở bản xem trước: các bước chỉ chia lô về vị trí + kiểm, không có AI soạn
  const quiet = d !== null && fromApprovedPreview(d) && (chat.busy === "clarify" || chat.busy === "impact" || chat.busy === "propose" || chat.busy === "verify");
  // FLF-519: việc thuộc một bước của CR (làm rõ, tìm vị trí, đề xuất, kiểm) ⇒ danh sách bước; việc khác giữ dòng chữ
  const busyStep = quiet ? null : stepOfBusy(chat.busy);
  const busyLine =
    chat.busy &&
    (busyStep ? (
      <CrStepProgress
        step={busyStep}
        answered={d?.change_request.clarifications.reduce((n, r) => n + r.answers.filter((a) => a.trim()).length + (r.free_reply?.trim() ? 1 : 0), 0)}
        locations={d?.locations.length}
        locationList={
          d && d.locations.length > 0 ? (
            <ul className="list-disc pl-5 flex flex-col gap-0.5 text-on-surface">
              {d.locations.map((l) => (
                <li key={l.location_id}>
                  <LocName loc={l} />
                </li>
              ))}
            </ul>
          ) : undefined
        }
      />
    ) : (
      // Việc ngoài các bước của CR (ghi bản nháp, huỷ, thêm tài liệu…): cùng dòng chờ AI của khung chat (vệt sáng + đồng hồ)
      <div role="status" className="self-start">
        <AiWaitLine label={quiet ? t("approved.busy") : t(`busy.${chat.busy}`)} kind={chat.busy === "submit" || chat.busy === "revert" ? "document" : "generic"} />
      </div>
    ));

  if (!d) {
    return (
      <div className="flex flex-col gap-3" aria-label={t("rootAria")}>
        {chat.sent && (
          <AiBubble label={t("sentLabel")}>
            <p>
              {t.rich("sentText", {
                crId: chat.sent,
                strong: (c) => <strong>{c}</strong>,
                link: (c) => (
                  <Link href={`/projects/${projectId}/change-requests/${chat.sent}`} className="underline font-semibold">
                    {c}
                  </Link>
                ),
              })}
            </p>
            <p className="text-on-surface-muted">{t("sentNext")}</p>
            <div className="flex flex-col gap-1">
              <div>
                <button type="button" disabled={busy || !me} onClick={() => void chat.revert(chat.sent!, me)} className={`${btn} bg-surface-container-high text-on-surface`}>
                  {t("revert")}
                </button>
              </div>
              <p className="text-caption text-on-surface-muted">{t("revertHint")}</p>
            </div>
          </AiBubble>
        )}
        {showGuide && !chat.sent && chat.pending === null && !chat.checking && !chat.loading && (
          <AiBubble label={t("guideLabel")}>
            <p>{t.rich("guide", { em: (c) => <em>{c}</em> })}</p>
          </AiBubble>
        )}
        {chat.pending !== null && (
          <>
            <RequestBubble text={chat.pending} flagIds={(chat.prefill?.flags ?? []).map((f) => f.id)} flags={flags} />
            {chat.pendingFromPreview && (
              <AiBubble label={t("fromPreviewLabel")}>
                <p>{t("fromPreview")}</p>
              </AiBubble>
            )}
            <RequesterCard me={me} busy={busy || chat.checking} onStart={(s) => void chat.startCr(s)} onCancel={chat.cancelPending} prefill={chat.prefill} />
          </>
        )}
        {busyLine}
        {errorBox}
      </div>
    );
  }

  const c = d.change_request;
  // Bước đề xuất hiện MỌI phần cần quyết — kể cả phần AI bỏ sót (chưa kết luận) và phần trượt kiểm
  const toReview = d.locations.filter((l) => l.conclusion !== "not_related" || isFailing(l));
  const dropped = d.locations.filter((l) => l.conclusion === "not_related" && !isFailing(l));
  const proposed = c.status !== "draft" && c.status !== "clarifying" && c.status !== "awaiting_answers" && c.status !== "impact_review";
  const blockers = [...chat.failing, ...chat.unconcluded.filter((l) => !isFailing(l))];
  const conflicts = d.locations.filter((l) => !!l.conflict);
  const jump = (locId: string) => document.getElementById(`cr-loc-${locId}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  const materialsEditable = (c.status === "draft" || c.status === "awaiting_answers") && !c.paused;
  // FLF-519: tài liệu thêm ở vòng đang hỏi hiện ngay trong thẻ hỏi ("Đã thêm: …"), không lặp ở danh sách tài liệu
  const askRound = c.status === "awaiting_answers" ? c.clarifications.length : -1;
  const otherMaterials = c.materials.filter((m) => m.round !== askRound);
  const approved = fromApprovedPreview(d);
  // Thẻ hỏi đang mở: nó là thứ duy nhất cần người dùng lúc này; dữ kiện thiếu và phần liên quan nói lại đúng điều đang hỏi
  const asking = c.status === "awaiting_answers" && d.pending_questions.length > 0;
  // AI còn đang viết đề xuất (còn chỗ chưa kết luận): chỉ hiện phần liên quan, bảng đề xuất ra khi viết xong - không hiện dở dang
  const drafting = c.status === "proposing" && d.locations.some((l) => !l.manual && l.conclusion === null);
  const thread = crThreadItems(c);
  const sending = sendingPairs(c.status === "awaiting_answers" ? d.pending_questions : [], chat.busy === "answers" ? chat.answering : null);

  return (
    <div className="flex flex-col gap-3" aria-label={t("crAria", { crId: c.cr_id })}>

      <RequestBubble text={c.description} flagIds={c.flag_ids ?? []} flags={flags} />

      {/* Vòng hỏi đã trả lời, câu hỏi giữa chừng và lệnh gộp theo đúng thứ tự đã gửi. Câu đang hỏi nằm ở thẻ hỏi trên ô chat */}
      {thread.items.map((item, i) => (
        <CrThreadEntry key={i} item={item} />
      ))}
      {/* FLF-551: câu đang hỏi không có lựa chọn nào ⇒ tin nhắn của AI, người dùng trả lời ở ô chat */}
      {asking && !crAskHasOptions(c) && sending.length === 0 && (
        <AiBubble label={t("clarifyLabel")} flat>
          <AnsweredQuestions pairs={d.pending_questions.map((question) => ({ question, answer: "", bubble: false }))} />
          {materialsEditable && <AskMaterialAdder chat={chat} count={c.materials.length} />}
        </AiBubble>
      )}
      {/* Câu trả lời vừa gửi mà BE chưa trả về: cặp hỏi-đáp hiện ngay */}
      {sending.length > 0 && (
        <AiBubble label={t("clarifyLabel")} flat>
          <AnsweredQuestions pairs={sending} />
        </AiBubble>
      )}
      {chat.withdrawAsk && (c.status === "awaiting_answers" || chat.withdrawAfterAnswer) && (
        <WithdrawCard
          crId={c.cr_id}
          answers={chat.withdrawAsk}
          busy={busy}
          onCancelCr={chat.confirmWithdraw}
          onAnswer={chat.answerAnyway}
        />
      )}
      {otherMaterials.length > 0 && (
        <MaterialList
          items={otherMaterials.map((m) => ({ key: m.material_id, name: m.name, kind: m.kind, text: m.text, truncated: m.truncated, round: m.round }))}
          onRemove={materialsEditable ? (id) => void chat.removeMaterial(id) : undefined}
          busy={chat.busy === "material"}
        />
      )}
      {c.missing_info.length > 0 && !asking && (
        <AiBubble label={t("missingInfoLabel")} flat>
          <p className="font-semibold text-on-surface">{t("missingInfoTitle")}</p>
          <ul className="list-disc pl-5 text-on-surface">
            {c.missing_info.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </AiBubble>
      )}

      {approved && proposed && (
        <ApprovedBatch
          locations={toReview.filter((l) => inApprovedBatch(d, l) || (l.found_by.includes("preview") && isFailing(l)))}
          failing={toReview.filter((l) => l.found_by.includes("preview") && isFailing(l))}
          chat={chat}
        />
      )}
      {/* FLF-375: chỗ ngoài lô đã duyệt (AI đề xuất thêm, sơ đồ gốc vẽ lại) ⇒ người dùng quyết như mọi CR */}
      {approved && proposed && toReview.some((l) => !l.found_by.includes("preview")) && (
        <AiBubble label={t("proposeLabel")} flat>
          <ProposalBatch projectId={projectId} locations={toReview.filter((l) => !l.found_by.includes("preview"))} dropped={dropped} chat={chat} />
        </AiBubble>
      )}

      {/* Đã có đề xuất: danh sách đề xuất đã là các phần liên quan ⇒ không in lại bước Phần liên quan */}
      {/* FLF-546: đang chạy các bước ⇒ danh sách nằm trong bước "Tìm vị trí" (thu gọn), không in thêm khối dài ở đây */}
      {!approved && !asking && !busyStep && d.locations.length > 0 && (!proposed || drafting) && (
        <AiBubble label={t("impactLabel")} flat>
          <p>{t("impactIntro", { count: d.locations.length })}</p>
          <ul className="list-disc pl-5 flex flex-col gap-0.5">
            {d.locations.map((l) => (
              <li key={l.location_id}>
                <LocName loc={l} />
              </li>
            ))}
          </ul>
          {c.status === "impact_review" && !c.paused && d.propose_estimate && (
            <p className="text-accent-gold-text">{t("estimate", { locations: d.propose_estimate.locations, batches: d.propose_estimate.batches, credits: d.propose_estimate.credits })}</p>
          )}
          {c.status === "impact_review" && !c.paused && !busy && d.propose_estimate && (
            <div>
              <button type="button" onClick={chat.proposeNow} className={`${btn} bg-on-surface text-surface`}>
                {t("proposeNow")}
              </button>
            </div>
          )}
        </AiBubble>
      )}

      {!approved && proposed && !drafting && (toReview.length > 0 || dropped.length > 0) && (
        <AiBubble label={t("proposeLabel")} flat>
          {toReview.length === 0 && !dropped.some((l) => l.manual) && <p className="text-on-surface-muted">{t("proposeNone")}</p>}
          <ProposalBatch projectId={projectId} locations={toReview} dropped={dropped} chat={chat} />
        </AiBubble>
      )}

      {conflicts.length > 0 && (
        <AiBubble label={t("conflictLabel")} flat>
          <ConflictClusters projectId={projectId} conflicts={conflicts} chat={chat} request={c.description} />
        </AiBubble>
      )}
      {c.status === "manual_fix" && !c.paused && conflicts.length === 0 && (
        <AiBubble label={t("manualLabel")}>
          {blockers.length > 0 ? (
            <>
              <p>{t.rich("manualBlockers", { count: blockers.length, strong: (c) => <strong>{c}</strong> })}</p>
              <ul className="flex flex-col gap-1">
                {blockers.map((l) => (
                  <li key={l.location_id}>
                    <button type="button" onClick={() => jump(l.location_id)} className="text-left underline text-error font-semibold">
                      {sectionTitle(l.section_id, l.section_title)} - {locTitle(l)}
                    </button>
                    <span className="text-on-surface-muted"> - {l.conclusion === null ? t("blockerMissing") : t("blockerFailed")}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>{t("manualCleared")}</p>
          )}
          <div>
            <button type="button" disabled={busy} onClick={chat.verifyNow} className={`${btn} bg-on-surface text-surface`}>
              {chat.busy === "verify" ? t("verifying") : t("verifyNow")}
            </button>
          </div>
        </AiBubble>
      )}
      {c.status === "ready_to_submit" && <ReadyToSubmit c={c} locations={d.locations} chat={chat} myUserId={myUserId} packagePending={packagePending} isLead={isLead} />}

      {thread.trailing.map((m, i) => (
        <SideExchange key={i} question={m.question} reply={m.reply} />
      ))}
      {/* FLF-529: câu vừa gửi hiện ngay, không chờ AI xong */}
      {chat.outgoing && <UserBubble>{chat.outgoing}</UserBubble>}
      {c.paused && <PausedBanner paused={c.paused} what={t("pausedWhat")} busy={chat.busy === "resume"} canTopUp={canTopUp} onResume={chat.resume} />}
      {/* Thẻ hỏi huỷ đang mở ⇒ hai nút của thẻ là lựa chọn duy nhất, không thêm nút "Tiếp tục" */}
      {!busy && !c.paused && c.status !== "manual_fix" && chat.canContinue && !chat.withdrawAsk && (
        <div>
          <button type="button" onClick={chat.continueFlow} className={`${btn} bg-surface-container-high text-on-surface`}>
            {t("continue")}
          </button>
        </div>
      )}
      {busyLine}
      {errorBox}
    </div>
  );
}
