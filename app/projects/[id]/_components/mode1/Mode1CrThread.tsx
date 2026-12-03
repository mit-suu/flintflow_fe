"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import InfoTip from "@/components/ui/info-tip";
import { CR_MAX_MATERIALS, NEW_CR_SOURCE_KINDS, type CrDetail, type CrLocation } from "@/types/change-request";
import { canKeepViolations, fromApprovedPreview, inApprovedBatch, isAutoRejectReason, isFailing, isWarningPending, type CrChat, type CrChatPrefill, type CrChatSource } from "../../hooks/mode1/useCrChat";
import ClarifyPanel from "./ClarifyPanel";
import { AssumptionsNote, MaterialAdder, MaterialList } from "./CrMaterials";
import { OthersPending, ProposalDiff, useLocTitle, useLocShortTitle } from "./LocationDisplay";
import OriginalDiagramChange, { diagramLocationTitle, isDiagramLocation } from "./OriginalDiagramChange";
import OriginalDiagramGroup from "./OriginalDiagramGroup";
import { useHoverOnDocument, useViewOnDocument } from "./cr-document-view-context";
import { useMode1Labels } from "./i18n";
import { diffLines, type DiffToken } from "@/lib/word-diff";
import PausedBanner from "./PausedBanner";
import RejectWithNote from "./RejectWithNote";
import CrTimeline from "./CrTimeline";
import { removedOf, removedOfAll } from "./content-removal";
import { personLabel } from "@/lib/person-label";
import type { Flag } from "@/types/spine";
import { SentFlagLine, useFlagChip } from "./composer-chips";
import DisclosureChevron, { SUMMARY_RESET_CLASS } from "@/components/ui/disclosure-chevron";
import CrStepProgress, { stepOfBusy } from "./cr-step-progress";

function UserBubble({ children }: { children: ReactNode }) {
  return <div className="self-end max-w-[85%] bg-primary-soft text-on-surface rounded-card rounded-br-[4px] px-3 py-2 text-body whitespace-pre-wrap">{children}</div>;
}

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
 * FLF-439: câu trả lời làm rõ là lời rút lại ("không đổi nữa") ⇒ hỏi lại trước khi huỷ CR (không quay lại được); người dùng
 * thật ra đang trả lời thì gửi đúng câu đó làm câu trả lời.
 */
function WithdrawCard({ crId, answers, busy, onCancelCr, onAnswer, onDismiss }: {
  crId: string;
  answers: readonly string[];
  busy: boolean;
  onCancelCr: () => void;
  onAnswer: () => void;
  onDismiss: () => void;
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
        <button type="button" disabled={busy} onClick={onDismiss} className={`${btn} text-on-surface-muted`}>
          {t("dismiss")}
        </button>
      </div>
    </AiBubble>
  );
}

/** 3.1 trong chat: chọn nguồn + người yêu cầu cho lệnh sửa đầu tiên. */
function RequesterCard({ me, busy, onStart, onCancel, prefill }: { me: string; busy: boolean; onStart: (s: CrChatSource) => void; onCancel: () => void; prefill?: CrChatPrefill | null }) {
  const t = useTranslations("mode1.crThread.requester");
  const { crSource } = useMode1Labels();
  // FLF-375: lối vào khác đã biết nguồn (gap report, comment…) ⇒ mở sẵn form với đúng nguồn / tham chiếu / người yêu cầu
  const [other, setOther] = useState(!!prefill?.kind);
  const [kind, setKind] = useState<CrChatSource["kind"]>(prefill?.kind ?? "stakeholder_email");
  const [requester, setRequester] = useState(prefill?.requester ?? "");
  const [ref, setRef] = useState(prefill?.ref ?? "");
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
            if (requester.trim()) onStart({ kind, requester, ref });
          }}
        >
          {/* Đang mở CR: khoá cả form, không chỉ nút */}
          <fieldset disabled={busy} className="flex flex-col gap-1.5 min-w-0 disabled:opacity-60">
          <select aria-label={t("sourceAria")} value={kind} onChange={(e) => setKind(e.target.value as CrChatSource["kind"])} className="px-2 py-1.5 rounded-control bg-surface-container-high text-body">
            {NEW_CR_SOURCE_KINDS.map((k) => (
              <option key={k} value={k}>
                {crSource(k)}
              </option>
            ))}
          </select>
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

/**
 * FLF-375 — BF §3.2 "Hai người sửa cùng lúc": lúc xác nhận, người khác đã sửa đúng phần đề xuất định đổi ⇒ không ghi;
 * so sánh 3 cột (lúc AI soạn · hiện tại · đề xuất của bạn) + **AI soạn lại trên nội dung hiện tại** / **Bỏ yêu cầu**.
 * Không có nút ghi đè.
 */
function ConflictCard({ loc, chat, request }: { loc: CrLocation; chat: CrChat; request: string }) {
  const t = useTranslations("mode1.crThread.conflict");
  const locale = useLocale();
  const title = useLocTitle()(loc);
  const c = loc.conflict!;
  const busy = chat.busy !== null;
  const clock = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" }) : null);
  const when = clock(c.changed_at);
  const since = clock(c.proposed_at);
  // BF §3.2: ① so với ② = người khác đã đổi gì; ① so với ③ = mình định đổi gì — chỗ khác nhau tô màu như Track Changes
  // FLF-480 (B18): so theo dòng rồi theo từ; dòng có "|" (hàng bảng) hiện từng ô một khung nhỏ
  const mark = (tk: DiffToken, i: number, ins: string) => (
    <span key={i}>
      {tk.kind === "same" ? tk.text : tk.kind === "del" ? <del className="text-error">{tk.text}</del> : <ins className={`no-underline rounded px-0.5 ${ins}`}>{tk.text}</ins>}{" "}
    </span>
  );
  const marked = (body: string | null, ins: string) =>
    body === null ? (
      "-"
    ) : (
      <>
        {diffLines(c.at_proposal, body).map((tokens, li) => {
          const cells: DiffToken[][] = [[]];
          for (const tk of tokens) {
            if (tk.text === "|") cells.push([]);
            else cells[cells.length - 1].push(tk);
          }
          return cells.length > 1 ? (
            <div key={li} className="flex gap-1 my-0.5">
              {cells.map((cell, ci) => (
                <span key={ci} className="flex-1 min-w-0 rounded-inner bg-surface-container px-1">
                  {cell.map((tk, i) => mark(tk, i, ins))}
                </span>
              ))}
            </div>
          ) : (
            <div key={li}>{tokens.map((tk, i) => mark(tk, i, ins))}</div>
          );
        })}
      </>
    );
  // Ba phiên bản là ba dòng lưới: nhãn màu bên trái, chữ đã tô bên phải - không ô có nền / viền riêng
  const row = (head: string, tone: string, body: ReactNode) => (
    <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-2.5">
      <dt className={`text-caption font-bold ${tone}`}>{head}</dt>
      <dd className="whitespace-pre-wrap break-words">{body}</dd>
    </div>
  );
  return (
    <article className="rounded-card bg-surface-container-lowest border-2 border-accent-gold-border px-4 py-3.5 flex flex-col gap-2.5" aria-label={t("aria", { title })}>
      <p className="flex items-start gap-2 font-bold text-accent-gold-text">
        <Icon name="warning" size={16} className="mt-0.5 shrink-0" />
        <span>{when && since ? t("cardTitleTimed", { title, who: c.changed_by, when, since }) : t("cardTitle", { title, who: c.changed_by })}</span>
      </p>
      <p className="text-on-surface-muted">{t("notWritten", { request })}</p>
      <dl className="flex flex-col gap-2">
        {row(since ? `${t("atProposal")} (${since})` : t("atProposal"), "text-on-surface-variant", c.at_proposal.includes("|") ? marked(c.at_proposal, "") : c.at_proposal)}
        {row(t("cardCurrent", { who: c.changed_by }), "text-info", marked(c.current, "bg-info-soft"))}
        {row(t("cardYours"), "text-success", marked(c.proposal, "bg-success-soft"))}
      </dl>
      <p className="text-caption text-on-surface-muted">{t("cardLegend")}</p>
      {c.question ? (
        // BF §3.2: yêu cầu gốc đụng thẳng phần vừa sửa ⇒ AI hỏi lại trong chat, không tự chọn
        <div className="flex flex-col gap-2 pt-2.5 border-t border-outline-variant" aria-label={t("question")}>
          <p className="font-bold text-on-surface">{t("askAgain", { question: c.question.text })}</p>
          <div className="flex flex-wrap gap-2">
            {c.question.suggestions.map((sug, i) => (
              <button
                key={sug}
                type="button"
                disabled={busy}
                onClick={() => void chat.redraft(loc.location_id, sug)}
                className={`${btn} ${i === 0 ? "bg-primary text-on-primary hover:bg-primary-hover" : "bg-surface-container-high text-on-surface"}`}
              >
                {sug}
              </button>
            ))}
            <button type="button" disabled={busy} onClick={() => chat.startRedraft(loc.location_id)} className={`${btn} text-on-surface-muted hover:bg-surface-container-high`}>
              {t("answerOther")}
            </button>
          </div>
        </div>
      ) : (
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void chat.redraft(loc.location_id, t("redraftInstruction", { who: c.changed_by, request }))}
            className={`${btn} bg-primary text-on-primary hover:bg-primary-hover`}
          >
            {t("redraft")}
          </button>
        </div>
      )}
      <div className="flex justify-end">
        <button type="button" disabled={busy} onClick={() => chat.reject(loc, t("dropReason", { who: c.changed_by }))} className={`${btn} text-error hover:bg-error-container`}>
          {t("cardDrop")}
        </button>
      </div>
    </article>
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
  "function_no_use_case",
  "use_case_emptied",
  "wrong_language",
  "element_missing",
]);
const readableViolations = (l: CrLocation) => (l.verify?.violations ?? []).filter((v) => READABLE_VIOLATION_RULES.has(v.rule));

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

/** Tên một chỗ trong danh sách: mã ngắn (đậm khi `strong`) · mục (chữ thường, mờ). Hình gốc giữ tên hình. */
function useLocName(): (l: CrLocation) => { code: string; section: string } {
  const tDiagram = useTranslations("mode1.originalDiagram");
  const { sectionTitle } = useMode1Labels();
  const short = useLocShortTitle();
  return (l) => (isDiagramLocation(l) ? { code: diagramLocationTitle(l, tDiagram), section: "" } : { code: short(l), section: sectionTitle(l.section_id, l.section_title) });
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
        <OthersPending loc={loc} />
        <AssumptionsNote assumptions={p?.assumptions} />
      </div>
    </li>
  );
}

/** Chỗ AI xem nhưng giữ nguyên: nhóm "Giữ nguyên", mỗi chỗ tên ngắn (+ "Vẫn muốn sửa") và lý do của AI ngay dưới. */
function UnchangedList({ locations, chat }: { locations: CrLocation[]; chat: CrChat }) {
  const t = useTranslations("mode1.crThread.dropped");
  const { humanizeText } = useMode1Labels();
  if (!locations.length) return null;
  const action = (l: CrLocation) =>
    !chat.canRedraft ? null : isDiagramLocation(l) ? (
      // BE tính lại ngay (không AI): dữ liệu hình thể hiện đã đổi thì đề xuất thay hình quay lại
      <button type="button" disabled={chat.busy !== null} onClick={() => void chat.redraft(l.location_id, "Tính lại đề xuất vẽ lại hình gốc")} className={`${act} text-on-surface-muted`}>
        {t("recheckDiagram")}
      </button>
    ) : chat.redraftFor === l.location_id ? null : (
      <button type="button" disabled={chat.busy !== null} onClick={() => chat.startRedraft(l.location_id)} className={`${act} text-on-surface-muted`}>
        {t("askChange")}
      </button>
    );
  return (
    <BatchGroup title={t("unchangedTitle")}>
      {locations.map((l) => (
        <li key={l.location_id} id={`cr-loc-${l.location_id}`} className={rowCls}>
          <Icon name="eye" size={16} className="mt-0.5 text-on-surface-muted" />
          <div className="min-w-0 flex flex-col gap-0.5">
            <div className="flex items-baseline gap-2">
              <span className="min-w-0">
                <LocName loc={l} strong />
              </span>
              <span className="ml-auto shrink-0">{action(l)}</span>
            </div>
            <p className="text-on-surface-muted">
              <AiText text={explainOf(l, humanizeText) ?? t("noReason")} />
            </p>
          </div>
        </li>
      ))}
    </BatchGroup>
  );
}

/** Đề xuất bạn đã bỏ: nhóm "Bạn đã bỏ" ở cuối, chữ mờ, "Đưa lại" chép về bản AI đã soạn (không có bản đó thì gõ hướng sửa). */
function UserDroppedList({ locations, chat }: { locations: CrLocation[]; chat: CrChat }) {
  const t = useTranslations("mode1.crThread.dropped");
  if (!locations.length) return null;
  return (
    <BatchGroup title={t("userDroppedTitle")}>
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
    </BatchGroup>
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
      {viewOnDocument && live.some((l) => l.conclusion === "edit") && <p className="text-on-surface-muted">{t("clickHint")}</p>}
      {/* Chỉ một phần chờ quyết thì nút Đồng ý của dòng đó là đủ, không lặp "Đồng ý tất cả" */}
      {pending.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" disabled={chat.busy !== null} onClick={() => chat.acceptMany(pending)} className={`${btn} bg-on-surface text-surface`}>
            {t("acceptAll", { count: pending.length })}
          </button>
          <InfoTip text={t("perRowHint")} />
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
function ReadyToSubmit({ c, locations, chat, myUserId }: { c: CrDetail["change_request"]; locations: CrLocation[]; chat: CrChat; myUserId: string | null }) {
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
          <div className="flex gap-1.5">
            <button type="button" disabled={chat.busy !== null} onClick={chat.submit} className={`${btn} bg-primary text-on-primary hover:bg-primary-hover`}>
              {t("submit")}
            </button>
          </div>
          <p className="text-on-surface-muted text-body">{t("readyMore", { crId: c.cr_id })}</p>
        </>
      )}
    </AiBubble>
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

export default function Mode1CrThread({ projectId, chat, me, myUserId = null, canTopUp = true, flags = [] }: { projectId: string; chat: CrChat; me: string; myUserId?: string | null; canTopUp?: boolean; flags?: readonly Flag[] }) {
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
        answered={d?.change_request.clarifications.reduce((n, r) => n + r.answers.filter((a) => a.trim()).length, 0)}
        locations={d?.locations.length}
      />
    ) : (
      <p className="self-start text-body text-on-surface-muted italic" role="status">
        {quiet ? t("approved.busy") : t(`busy.${chat.busy}`)}
      </p>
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
        {!chat.sent && chat.pending === null && !chat.loading && (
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
            <RequesterCard me={me} busy={busy} onStart={(s) => void chat.startCr(s)} onCancel={chat.cancelPending} prefill={chat.prefill} />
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
  // FLF-519: tài liệu thêm ở vòng đang hỏi hiện ngay trong khung hỏi ("Đã thêm: …"), không lặp ở danh sách tài liệu
  const askRound = c.status === "awaiting_answers" ? c.clarifications.length : -1;
  const attachedNow = c.materials.filter((m) => m.round === askRound);
  const otherMaterials = c.materials.filter((m) => m.round !== askRound);
  const approved = fromApprovedPreview(d);
  // Thẻ hỏi đang mở: nó là thứ duy nhất cần người dùng lúc này; dữ kiện thiếu và phần liên quan nói lại đúng điều đang hỏi
  const asking = c.status === "awaiting_answers" && d.pending_questions.length > 0;
  // AI còn đang viết đề xuất (còn chỗ chưa kết luận): chỉ hiện phần liên quan, bảng đề xuất ra khi viết xong - không hiện dở dang
  const drafting = c.status === "proposing" && d.locations.some((l) => !l.manual && l.conclusion === null);

  return (
    <div className="flex flex-col gap-3" aria-label={t("crAria", { crId: c.cr_id })}>

      <RequestBubble text={c.description} flagIds={c.flag_ids ?? []} flags={flags} />
      {c.amendments.map((a, i) => (
        <UserBubble key={i}>{a.text}</UserBubble>
      ))}

      {(c.clarifications.length > 0 || d.pending_questions.length > 0) && (
        <AiBubble label={t("clarifyLabel")} flat>
          <ClarifyPanel
            key={`${c.clarifications.length}:${d.pending_questions.join("|")}`}
            cr={c}
            pendingQuestions={c.status === "awaiting_answers" ? d.pending_questions : []}
            busy={chat.busy === "answers"}
            onAnswer={chat.answer}
            materials={
              materialsEditable ? (
                <MaterialAdder
                  variant="links"
                  busy={chat.busy === "material"}
                  full={c.materials.length >= CR_MAX_MATERIALS}
                  onAddText={(name, text) => chat.addMaterialText(name, text)}
                  onAddFile={(file) => chat.addMaterialFile(file)}
                />
              ) : undefined
            }
            attached={attachedNow.map((m) => ({ key: m.material_id, name: m.name }))}
            onRemoveAttached={materialsEditable ? (id) => void chat.removeMaterial(id) : undefined}
          />
        </AiBubble>
      )}
      {chat.withdrawAsk && (c.status === "awaiting_answers" || chat.withdrawAfterAnswer) && (
        <WithdrawCard
          crId={c.cr_id}
          answers={chat.withdrawAsk}
          busy={busy}
          onCancelCr={chat.confirmWithdraw}
          onAnswer={chat.answerAnyway}
          onDismiss={chat.dismissWithdraw}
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
      {!approved && !asking && d.locations.length > 0 && (!proposed || drafting) && (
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
          <p>{t("conflictIntro", { count: conflicts.length })}</p>
          {conflicts.map((l) => (
            <ConflictCard key={l.location_id} loc={l} chat={chat} request={c.description} />
          ))}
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
      {c.status === "ready_to_submit" && <ReadyToSubmit c={c} locations={d.locations} chat={chat} myUserId={myUserId} />}

      {chat.replies.map((r, i) => (
        <div key={i} className="flex flex-col gap-2">
          <UserBubble>{r.question}</UserBubble>
          <AiBubble label={t("replyLabel")} flat>
            <AiReply text={r.reply} />
          </AiBubble>
        </div>
      ))}
      {c.paused && <PausedBanner paused={c.paused} what={t("pausedWhat")} busy={chat.busy === "resume"} canTopUp={canTopUp} onResume={chat.resume} />}
      {!busy && !c.paused && c.status !== "manual_fix" && chat.canContinue && (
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
