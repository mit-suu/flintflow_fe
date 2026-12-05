"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import Avatar from "@/components/ui/Avatar";
import Badge from "@/components/ui/Badge";
import Button from "@/components/ui/Button";
import DropdownMenu, { type DropdownMenuItem } from "@/components/ui/DropdownMenu";
import Icon from "@/components/ui/Icon";
import IconButton from "@/components/ui/IconButton";
import FilterSelect from "@/components/ui/FilterSelect";
import { tStep, type Locale } from "@/lib/i18n";
import { COMMENT_TEXT_MAX, KEEP_REASON_MIN_LENGTH, type CommentDraft, type CommentPerson, type SrsComment } from "@/types/comment";
import type { OrgMember } from "@/types/organization";
import CommentMentionInput, { hasMention, type Mention, type MentionCandidate } from "./comment-mention-input";
import { CommentFixChanges } from "./comment-trace";

/**
 * Mảnh giao diện dùng chung của comment ở hai nơi: panel trang đọc (`CommentPanel`) và panel góp ý trong workspace
 * (`CommentsPanel`). Hai panel có luồng xử lý khác nhau nhưng phải nhìn như một tính năng: cùng thẻ, cùng hàng tác giả,
 * cùng nhãn trạng thái, cùng ô soạn. Markup tự viết phẳng, không viền; tách lớp bằng nền.
 */

/**
 * Đầu panel dính trong vùng cuộn của panel (nền xám): cùng kiểu mép dưới mềm với `STICKY_FADE`
 * (`components/ui/sticky-styles.ts`), chỉ khác màu dải = nền panel. Hằng đó tô dải trắng cho trang nền trắng; viết
 * nguyên văn ở đây để Tailwind thấy class. Vùng cuộn không có `pt`: khoảng trống 16px nằm ở nội dung ngay dưới thanh.
 */
export const PANEL_STICKY =
  "sticky top-0 z-10 bg-surface-container after:content-[''] after:absolute after:inset-x-0 after:top-full after:h-4 after:pointer-events-none after:bg-linear-to-b after:from-surface-container after:from-40% after:to-transparent";

/** Khung thẻ comment (chưa có nền) — nền chọn theo trạng thái, đừng ghép hai class nền vào cùng thẻ. */
export const COMMENT_CARD_FRAME = "rounded-card p-3.5 flex flex-col gap-2.5";

/** Thẻ comment: trắng trên nền xám của panel. */
export const COMMENT_CARD = `bg-surface-container-lowest ${COMMENT_CARD_FRAME}`;

/** Ô nhập của ô soạn / trả lời / lý do: nền xám nhạt trong khối trắng, focus ring tím. */
export const COMMENT_TEXTAREA =
  "w-full bg-surface-container-low rounded-inner px-3 py-2 text-body text-on-surface placeholder:text-on-surface-muted resize-y focus:outline-none focus-visible:ring-2 focus-visible:ring-primary";

/** Nút hành động trong thẻ: 32px trên desktop, 40px suốt dải sheet (< 1024px, thường là cảm ứng). */
export const COMMENT_ACTION = "max-lg:h-10";

/**
 * Người liên quan tới comment trong panel: thành viên org (gợi ý `@`, danh sách "Giao cho") và user đang đăng nhập. Panel
 * bọc một lần, thẻ / ô trả lời bên trong đọc lại — khỏi truyền qua từng tầng.
 */
export interface CommentPeople {
  members: OrgMember[];
  meId: string | null;
}

export const CommentPeopleContext = createContext<CommentPeople>({ members: [], meId: null });

const memberName = (m: OrgMember): string => m.name || m.email;

/**
 * Gợi ý `@`: thành viên org, trừ chính người đang viết (tự tag mình không báo cho ai). Comment trên bản nháp (`draftOnly`)
 * chỉ gợi ý Lead/Analyst: Viewer không đọc được comment bản nháp, BE cũng từ chối tag họ.
 */
export const useMentionCandidates = (draftOnly: boolean): MentionCandidate[] => {
  const { members, meId } = useContext(CommentPeopleContext);
  return useMemo(
    () =>
      members
        .filter((m) => m.userId !== meId && (!draftOnly || m.role !== "viewer"))
        .map((m) => ({ _id: m.userId, name: memberName(m), email: m.email })),
    [members, meId, draftOnly]
  );
};

/**
 * Ai kết luận được comment: có quyền xử lý (Lead/Analyst) và comment chưa giao, hoặc giao cho chính mình, hoặc mình là
 * Lead. Người khác không thấy nút (BE vẫn chặn 403).
 */
export const useCanHandleComment = (comment: SrsComment, canResolve: boolean, isLead: boolean): boolean => {
  const { meId } = useContext(CommentPeopleContext);
  if (!canResolve) return false;
  return !comment.assignee || isLead || (!!meId && comment.assignee._id === meId);
};

export const formatCommentTime = (iso: string, locale: Locale): string =>
  new Date(iso).toLocaleString(locale === "en" ? "en-US" : "vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const ROLES = ["lead", "analyst", "viewer"] as const;
const isRole = (role: string): role is (typeof ROLES)[number] => (ROLES as readonly string[]).includes(role);

/**
 * Tác giả: avatar + tên đậm + vai trò, giờ mờ. Mặc định avatar 32px, khoảng 12px (thẳng cột với `BODY_INDENT`);
 * `small` cho trả lời: avatar 24px, khoảng 8px (chữ trả lời thụt `pl-8`).
 */
export function CommentAuthor({
  person,
  role,
  at,
  fallbackName,
  small = false,
}: {
  person: CommentPerson | null;
  role: string;
  at: string;
  /** Tên thay khi người viết đã rời dự án / không có tên. */
  fallbackName: string;
  small?: boolean;
}) {
  const t = useTranslations("workspace.comments");
  const locale = useLocale() as Locale;
  const name = person?.name || person?.email || fallbackName;
  return (
    <div className={`flex items-center min-w-0 ${small ? "gap-2" : "gap-3"}`}>
      <Avatar name={person?.name} email={person?.email} className={small ? "w-6! h-6! text-caption!" : undefined} />
      <p className="min-w-0 flex flex-wrap items-baseline gap-x-1.5 leading-snug">
        <span className={`${small ? "text-caption" : "text-body"} font-bold text-on-surface`}>{name}</span>
        <span className="text-caption text-on-surface-variant">{isRole(role) ? t(`role.${role}`) : role}</span>
        <span aria-hidden className="text-caption text-on-surface-muted">
          ·
        </span>
        <time dateTime={at} className="text-caption text-on-surface-muted tabular-nums whitespace-nowrap">
          {formatCommentTime(at, locale)}
        </time>
      </p>
    </div>
  );
}

/** Nhãn trạng thái. Comment đang mở có nhãn ở panel đọc (hai tab trộn trạng thái), workspace chỉ gắn nhãn khi đã đóng. */
export function CommentStatusBadge({ comment, showOpen = true }: { comment: SrsComment; showOpen?: boolean }) {
  const t = useTranslations("workspace.comments.thread");
  if (comment.status === "open")
    return showOpen ? (
      <Badge tone="warning" dot className="shrink-0">
        {t("status.open")}
      </Badge>
    ) : null;
  if (comment.status === "resolved")
    return (
      <Badge tone="success" dot className="shrink-0">
        {t("status.resolved")}
      </Badge>
    );
  return (
    <Badge tone="primary" dot className="shrink-0">
      {comment.cr_id ? t("convertedTo", { cr: comment.cr_id }) : t("status.converted")}
    </Badge>
  );
}

/** Thụt của thân thẻ = avatar 32px + khoảng 12px: nội dung, trả lời, hành động thẳng cột với tên người viết. */
const BODY_INDENT = "pl-11";

/** Click từ phần tử tự có hành động (nút, link, ô nhập) hoặc khi đang bôi chọn chữ thì không tính là bấm thẻ. */
const isOwnAction = (target: EventTarget | null): boolean =>
  target instanceof Element && !!target.closest("button, a, input, textarea, select, label");

/**
 * Dải ngữ cảnh đầu thẻ: comment ghim vào đâu (mục › đoạn) + mã + đoạn trích. Có `onLocate` thì cả dải là nút (bàn phím và
 * trình đọc màn hình vào được); thẻ bọc ngoài cũng bấm được bằng chuột ở bất kỳ chỗ trống nào.
 */
function CommentContext({
  label,
  meta,
  excerpt,
  missing,
  onLocate,
  locateLabel,
}: {
  label: string;
  meta: string;
  excerpt?: string | null;
  missing: boolean;
  onLocate?: () => void;
  locateLabel: string;
}) {
  const t = useTranslations("workspace.comments.thread");
  const body = (
    <>
      <span className="flex items-start gap-1.5 min-w-0">
        <Icon name="file" size={13} className="shrink-0 mt-[3px]" />
        <span className="min-w-0 flex-1 font-semibold break-words">
          <span className="sr-only">{t("pinnedPrefix")} </span>
          {label}
        </span>
        <span className="shrink-0 text-on-surface-muted font-normal tabular-nums">{meta}</span>
      </span>
      {excerpt && <span className="block pl-[19px] text-on-surface-variant italic line-clamp-2">{excerpt}</span>}
      {missing && (
        <span className="flex items-start gap-1.5 text-accent-gold-text">
          <Icon name="warning" size={13} className="shrink-0 mt-[3px]" />
          <span>{t("anchorMissing")}</span>
        </span>
      )}
    </>
  );
  const frame = "w-full flex flex-col gap-1 rounded-inner px-2.5 py-2 text-left text-caption leading-snug bg-surface-container-low";
  return onLocate ? (
    <button
      type="button"
      onClick={onLocate}
      title={locateLabel}
      className={`${frame} text-on-surface-variant cursor-pointer transition-colors group-hover:bg-primary-soft group-hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary`}
    >
      {body}
    </button>
  ) : (
    <div className={`${frame} text-on-surface-variant`}>{body}</div>
  );
}

/**
 * Khung thẻ comment dùng chung, phân tầng từ ngoài vào trong:
 * 1. dải ngữ cảnh (ghim vào đâu) - nhạt, nhỏ;
 * 2. người viết: avatar + tên đậm + vai trò, giờ mờ; nhãn trạng thái bên phải;
 * 3. thân thụt thẳng cột với tên: nội dung, chuỗi trả lời, hành động (`children`).
 *
 * Bấm vào chỗ trống bất kỳ của thẻ ⇒ `onLocate` (cuộn tài liệu tới chỗ ghim); nút, link, ô nhập bên trong giữ hành động
 * riêng, bôi chọn chữ không kích hoạt.
 */
export function CommentCardShell({
  as: Tag = "li",
  id,
  ariaLabel,
  highlighted = false,
  context,
  author,
  badge,
  headerActions,
  onLocate,
  locateLabel,
  children,
}: {
  as?: "li" | "article";
  id?: string;
  ariaLabel: string;
  highlighted?: boolean;
  context: { label: string; meta: string; excerpt?: string | null; missing?: boolean };
  author: { person: CommentPerson | null; role: string; at: string; fallbackName: string };
  badge?: ReactNode;
  /** Nút biểu tượng cạnh nhãn trạng thái (✓ xử lý, ⋯ thêm) — theo vai trò, không có thì để trống. */
  headerActions?: ReactNode;
  /** Không truyền (hoặc chỗ ghim đã mất) ⇒ thẻ không bấm được. */
  onLocate?: () => void;
  locateLabel: string;
  children: ReactNode;
}) {
  const locatable = !!onLocate && !context.missing;
  return (
    <Tag
      id={id}
      aria-label={ariaLabel}
      onClick={
        locatable
          ? (e) => {
              if (isOwnAction(e.target) || window.getSelection()?.toString()) return;
              onLocate();
            }
          : undefined
      }
      className={`group ${COMMENT_CARD_FRAME} scroll-my-4 ${locatable ? "cursor-pointer" : ""} ${
        highlighted ? "bg-primary-soft ring-2 ring-primary" : "bg-surface-container-lowest"
      }`}
    >
      <CommentContext
        label={context.label}
        meta={context.meta}
        excerpt={context.excerpt}
        missing={!!context.missing}
        onLocate={locatable ? onLocate : undefined}
        locateLabel={locateLabel}
      />
      <div className="flex items-center justify-between gap-2 pt-1">
        <CommentAuthor person={author.person} role={author.role} at={author.at} fallbackName={author.fallbackName} />
        <div className="flex items-center gap-1 shrink-0">
          {badge}
          {headerActions}
        </div>
      </div>
      <div className={`${BODY_INDENT} -mt-1.5 flex flex-col gap-2.5 min-w-0`}>{children}</div>
    </Tag>
  );
}

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Tách text thành đoạn thường và đoạn "@Tên" của người được tag (tên dài khớp trước: "@Lan Anh" trước "@Lan"). */
const splitMentions = (text: string, people: readonly CommentPerson[]): { text: string; mention: boolean }[] => {
  const names = [...new Set(people.map((p) => p.name || p.email).filter((n): n is string => !!n))].sort((a, b) => b.length - a.length);
  if (names.length === 0) return [{ text, mention: false }];
  const re = new RegExp(`(@(?:${names.map(escapeRegExp).join("|")}))`, "g");
  // `split` với nhóm bắt: phần tử lẻ là đoạn "@Tên" khớp
  return text
    .split(re)
    .map((part, i) => ({ text: part, mention: i % 2 === 1 }))
    .filter((part) => part.text !== "");
};

/** Nội dung comment / trả lời: chữ thân bài, giữ xuống dòng; "@Tên" của người được tag tô sáng. */
export function CommentText({ text, mentions = [], className }: { text: string; mentions?: readonly CommentPerson[]; className?: string }) {
  return (
    <p className={className ?? "text-body text-on-surface leading-relaxed whitespace-pre-wrap break-words"}>
      {splitMentions(text, mentions).map((part, i) =>
        part.mention ? (
          <span key={i} className="font-semibold text-primary">
            {part.text}
          </span>
        ) : (
          part.text
        )
      )}
    </p>
  );
}

/**
 * Người được giao: Lead đổi được ngay trên thẻ (comment còn mở), người khác chỉ đọc "Giao cho: <tên>". Chưa giao và không
 * phải Lead ⇒ không vẽ gì.
 */
export function CommentAssignee({ comment, canAssign, onAssign }: { comment: SrsComment; canAssign: boolean; onAssign?: (assigneeId: string | null) => Promise<void> }) {
  const t = useTranslations("workspace.comments.assign");
  const [error, setError] = useState<string | null>(null);
  const assignee = comment.assignee ?? null;
  if (canAssign && onAssign && comment.status === "open") {
    return (
      <div className="flex flex-col gap-1">
        <AssigneeSelect
          value={assignee?._id ?? null}
          current={assignee}
          onChange={(value) => {
            setError(null);
            onAssign(value).catch((err: unknown) => setError(err instanceof Error && err.message ? err.message : t("failed")));
          }}
        />
        {error && <CommentError>{error}</CommentError>}
      </div>
    );
  }
  if (!assignee) return null;
  return (
    <p className="flex items-center gap-1.5 text-caption text-on-surface-variant">
      <span>{t("label")}:</span>
      <Avatar name={assignee.name} email={assignee.email} className="w-5! h-5! text-[10px]!" />
      <span className="font-semibold text-on-surface">{assignee.name || assignee.email || t("formerMember")}</span>
    </p>
  );
}

/** "Giao cho: <tên> ▾" (chỉ Lead thấy): "Chưa giao" + Lead/Analyst của org — người kết luận được comment. */
export function AssigneeSelect({ value, current = null, onChange }: { value: string | null; current?: CommentPerson | null; onChange: (assigneeId: string | null) => void }) {
  const t = useTranslations("workspace.comments.assign");
  const { members } = useContext(CommentPeopleContext);
  const options = [
    { value: "", label: t("none") },
    ...members.filter((m) => m.role === "lead" || m.role === "analyst").map((m) => ({ value: m.userId, label: memberName(m) })),
  ];
  // Người đang được giao đã rời org: vẫn hiện tên hiện tại thay vì "Chưa giao"
  if (value && !options.some((o) => o.value === value)) options.push({ value, label: current?.name || current?.email || t("formerMember") });
  return <FilterSelect label={t("label")} align="start" portal value={value ?? ""} options={options} onChange={(v) => onChange(v || null)} className="self-start" />;
}

/** Ô soạn có gợi ý `@`: giữ text + người được tag; `reset` xoá cả hai sau khi gửi. */
export function useMentionDraft() {
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<Mention[]>([]);
  return {
    text,
    setText,
    mentions,
    setMentions,
    /** Bản gửi BE: chỉ id người còn "@Tên" trong text. */
    draft: (): CommentDraft => ({ text: text.trim(), mention_ids: mentions.filter((m) => hasMention(text, m.name)).map((m) => m._id) }),
    reset: () => {
      setText("");
      setMentions([]);
    },
  };
}

/** Chuỗi trả lời: vạch "n trả lời" tách khỏi comment gốc, mỗi trả lời có avatar nhỏ + tên + giờ, chữ thẳng cột với tên. */
export function CommentReplies({
  replies,
  fallbackName,
}: {
  replies: { author: CommentPerson | null; author_role: string; at: string; text: string; mentions?: CommentPerson[] }[];
  fallbackName: string;
}) {
  const t = useTranslations("workspace.comments.thread");
  if (replies.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center gap-2">
        <span className="text-caption font-semibold text-on-surface-variant whitespace-nowrap">{t("replyCount", { count: replies.length })}</span>
        <span aria-hidden className="h-px flex-1 bg-outline-variant" />
      </div>
      <ul className="flex flex-col gap-3" aria-label={t("repliesAria")}>
        {replies.map((r, i) => (
          <li key={i} className="flex flex-col gap-0.5">
            <CommentAuthor person={r.author} role={r.author_role} at={r.at} fallbackName={fallbackName} small />
            <CommentText text={r.text} mentions={r.mentions} className="pl-8 text-body text-on-surface-dark leading-relaxed whitespace-pre-wrap break-words" />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Kiểm như BE (`createCommentSchema`) để khỏi tốn một lượt gọi; trả key để component dịch. */
export const validateCommentText = (text: string): "emptyText" | "tooLong" | null => {
  if (!text.trim()) return "emptyText";
  if (text.trim().length > COMMENT_TEXT_MAX) return "tooLong";
  return null;
};

/**
 * Ô trả lời luôn nằm cuối chuỗi trao đổi (kiểu ClickUp / Google Docs): thu gọn một dòng, bấm vào thì mở ra kèm Gửi / Huỷ.
 * `Ctrl/⌘ + Enter` để gửi, `Esc` để thu lại khi ô trống.
 */
export function CommentReplyBox({ onSubmit, draftComment }: { onSubmit: (draft: CommentDraft) => Promise<void>; draftComment: boolean }) {
  const t = useTranslations("workspace.comments.thread");
  const candidates = useMentionCandidates(draftComment);
  const { text, setText, mentions, setMentions, draft, reset } = useMentionDraft();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const collapse = () => {
    reset();
    setError(null);
    setExpanded(false);
  };
  const submit = async () => {
    const invalid = validateCommentText(text);
    if (invalid) return setError(invalid === "tooLong" ? t("tooLong", { max: COMMENT_TEXT_MAX }) : t("emptyText"));
    setBusy(true);
    setError(null);
    try {
      await onSubmit(draft());
      collapse();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t("sendFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-2"
    >
      <CommentMentionInput
        value={text}
        onChange={setText}
        mentions={mentions}
        onMentionsChange={setMentions}
        candidates={candidates}
        onFocus={() => setExpanded(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void submit();
          } else if (e.key === "Escape" && !text.trim()) {
            e.stopPropagation();
            collapse();
            e.currentTarget.blur();
          }
        }}
        rows={expanded ? 3 : 1}
        maxLength={COMMENT_TEXT_MAX + 100}
        placeholder={t("replyPlaceholder")}
        aria-label={t("replyPlaceholder")}
        aria-invalid={error ? true : undefined}
        className={`${COMMENT_TEXTAREA} ${expanded ? "" : "resize-none! overflow-hidden"}`}
      />
      {expanded && (
        <div className="flex items-center justify-between gap-2">
          <CommentCounter length={text.trim().length} />
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={collapse} className={COMMENT_ACTION}>
              {t("cancel")}
            </Button>
            <Button size="sm" type="submit" loading={busy} className={COMMENT_ACTION}>
              {busy ? t("sending") : t("send")}
            </Button>
          </div>
        </div>
      )}
      {error && <CommentError>{error}</CommentError>}
    </form>
  );
}

/** Câu đầu menu xử lý: comment thuộc bước nào thì nói "Đã sửa" sẽ mở lại bước đó (FLF-271), không thì câu chung. */
export function useResolveNote(comment: SrsComment): string {
  const t = useTranslations("workspace.comments");
  const locale = useLocale() as Locale;
  const steps = comment.step_ids ?? [];
  return steps.length > 0 ? t("ownerStep", { steps: steps.map((id) => tStep(id, locale) || id).join(", ") }) : t("thread.resolveNote");
}

/**
 * Nút ✓ ở đầu thẻ: kết luận comment theo hai nhánh của BE. "Đã sửa" mở lại bước sở hữu mục được ghim nếu bước đó đã
 * duyệt (UC-47) ⇒ đầu menu nói trước điều đó; "Giữ nguyên…" mở ô lý do ngay trong thẻ (bắt buộc, ≥ `KEEP_REASON_MIN_LENGTH`).
 */
export function CommentResolveMenu({
  note,
  busy,
  onFixed,
  onKeep,
  onFixByChat,
}: {
  note: string;
  busy: boolean;
  onFixed: () => void;
  onKeep: () => void;
  /** Workspace (bản nháp, không phải mode 1): nhờ AI sửa qua chat — áp xong comment tự thành "Đã sửa". */
  onFixByChat?: () => void;
}) {
  const t = useTranslations("workspace.comments");
  return (
    <DropdownMenu
      floating
      header={<p className="text-caption text-on-surface-variant leading-snug">{note}</p>}
      items={[
        ...(onFixByChat ? [{ label: t("fixByChat"), icon: "pencil" as const, onSelect: onFixByChat, disabled: busy }] : []),
        { label: t("fixed"), icon: "check", onSelect: onFixed, disabled: busy },
        { label: t("thread.keepEllipsis"), icon: "info", onSelect: onKeep, disabled: busy },
      ]}
      trigger={(props) => (
        <IconButton {...props} icon="check-circle" size="sm" label={t("thread.resolveMenu")} disabled={busy} className="max-lg:w-10 max-lg:h-10" />
      )}
    />
  );
}

/** Menu "⋯" cho thao tác ít dùng (Tạo CR, Nhờ AI sửa). Không có mục nào thì không vẽ. */
export function CommentMoreMenu({ items }: { items: DropdownMenuItem[] }) {
  const t = useTranslations("workspace.comments.thread");
  if (items.length === 0) return null;
  return (
    <DropdownMenu
      floating
      items={items}
      trigger={(props) => <IconButton {...props} icon="more-horizontal" size="sm" label={t("more")} className="max-lg:w-10 max-lg:h-10" />}
    />
  );
}

/** Ô lý do "Giữ nguyên" — lý do là BẮT BUỘC: nó là thứ duy nhất Lead có để hiểu vì sao không sửa. */
export function CommentKeepForm({ id, busy, onCancel, onSave }: { id: string; busy: boolean; onCancel: () => void; onSave: (reason: string) => void }) {
  const t = useTranslations("workspace.comments");
  const [reason, setReason] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={`keep-${id}`} className="text-caption font-bold text-on-surface-variant">
        {t("keepQuestion")}
      </label>
      <textarea
        id={`keep-${id}`}
        value={reason}
        onChange={(e) => setReason(e.target.value.slice(0, COMMENT_TEXT_MAX))}
        rows={2}
        autoFocus
        placeholder={t("keepPlaceholder")}
        className={COMMENT_TEXTAREA}
      />
      <div className="flex items-center justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel} className={COMMENT_ACTION}>
          {t("cancel")}
        </Button>
        <Button size="sm" loading={busy} disabled={reason.trim().length < KEEP_REASON_MIN_LENGTH} onClick={() => onSave(reason.trim())} className={COMMENT_ACTION}>
          {t("saveReason")}
        </Button>
      </div>
    </div>
  );
}

/**
 * Kết luận của comment đã xử lý (đã sửa / giữ nguyên + lý do) — ai mở lại cũng đọc được vì sao comment đóng.
 * "Đã sửa" gắn lượt thay đổi: hiện ai sửa, lúc nào và "Xem thay đổi" mở đúng lượt đó. Comment "Đã sửa" cũ (chưa có liên
 * kết) chỉ hiện câu chung, không có link.
 */
export function CommentResolutionNote({ comment, projectId }: { comment: SrsComment; projectId?: string }) {
  const t = useTranslations("workspace.comments");
  const locale = useLocale() as Locale;
  const resolution = comment.resolution;
  if (!resolution) return null;
  const fixed = resolution.kind === "fixed";
  const by = resolution.changed_by?.name || resolution.changed_by?.email || null;
  const text = !fixed
    ? t("resolvedKept", { reason: resolution.reason ?? "" })
    : by && resolution.changed_at
      ? t("resolvedFixedBy", { name: by, time: formatCommentTime(resolution.changed_at, locale) })
      : t("resolvedFixed");
  return (
    <div className="flex flex-col gap-1.5 text-caption text-on-surface-variant bg-surface-container-low rounded-inner px-2.5 py-1.5">
      <p className="flex items-start gap-1.5">
        <Icon name={fixed ? "check-circle" : "info"} size={13} className="shrink-0 mt-px" />
        <span>{text}</span>
      </p>
      {fixed && resolution.txn && projectId && (
        <div className="pl-[19px]">
          <CommentFixChanges projectId={projectId} txn={resolution.txn} />
        </div>
      )}
    </div>
  );
}

/** Bộ đếm ký tự; vượt trần thì đỏ. */
export function CommentCounter({ length }: { length: number }) {
  return (
    <span className={`text-caption tabular-nums ${length > COMMENT_TEXT_MAX ? "text-error" : "text-on-surface-muted"}`}>
      {length}/{COMMENT_TEXT_MAX}
    </span>
  );
}

/** Dòng lỗi gắn ngay dưới chỗ gây lỗi, đọc lên ngay (`role="alert"`). */
export function CommentError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="flex items-start gap-1.5 text-caption text-error">
      <Icon name="warning" size={13} className="shrink-0 mt-px" />
      <span>{children}</span>
    </p>
  );
}
