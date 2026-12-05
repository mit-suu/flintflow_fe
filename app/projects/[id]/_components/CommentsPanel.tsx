"use client";

import { useMemo, useState } from "react";
import FilterSelect from "@/components/ui/FilterSelect";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import EmptyState from "@/components/ui/EmptyState";
import Icon from "@/components/ui/Icon";
import IconButton from "@/components/ui/IconButton";
import Skeleton from "@/components/ui/Skeleton";
import Tabs from "@/components/ui/Tabs";
import {
  AssigneeSelect,
  COMMENT_ACTION,
  COMMENT_CARD,
  COMMENT_TEXTAREA,
  CommentAssignee,
  CommentCardShell,
  CommentPeopleContext,
  CommentCounter,
  CommentError,
  CommentKeepForm,
  CommentReplies,
  CommentReplyBox,
  CommentResolutionNote,
  CommentResolveMenu,
  CommentStatusBadge,
  CommentText,
  useCanHandleComment,
  useMentionCandidates,
  useMentionDraft,
  useResolveNote,
  PANEL_STICKY,
} from "./comment-parts";
import CommentMentionInput from "./comment-mention-input";
import { useOrgMembers } from "../hooks/useOrgMembers";
import { CommentFixPicker } from "./comment-trace";
import { COMMENT_TEXT_MAX, type CommentDraft, type SrsComment, type CommentResolutionInput, type PendingCommentAnchor } from "@/types/comment";

type Filter = "open" | "all";
/** Lọc theo người xử lý: mọi góp ý, góp ý giao cho tôi, góp ý chưa giao ai. */
type AssignFilter = "all" | "mine" | "unassigned";

interface CommentsPanelProps {
  /** Dự án: chọn lượt thay đổi khi "Đã sửa" và mở lượt đó từ comment đã sửa. */
  projectId: string;
  comments: SrsComment[];
  loading: boolean;
  error: string | null;
  busy: boolean;
  /** Lead / Analyst mới xử lý được góp ý (BE chặn bằng `requireRole`, UI chỉ ẩn nút). */
  canResolve: boolean;
  /** Lead: giao người xử lý, kết luận cả comment đã giao cho người khác. */
  isLead: boolean;
  /** Chỗ người dùng vừa bấm "Góp ý" — có thì mở sẵn ô soạn. */
  pendingAnchor: PendingCommentAnchor | null;
  onCancelPending: () => void;
  onSubmit: (draft: CommentDraft) => Promise<void>;
  onResolve: (commentId: string, resolution: CommentResolutionInput) => Promise<void>;
  /** Trả lời trong chuỗi trao đổi của comment; không truyền ⇒ không có ô trả lời. */
  onReply?: (commentId: string, draft: CommentDraft) => Promise<void>;
  /** Lead giao / đổi người xử lý; không truyền ⇒ chỉ hiện người được giao. */
  onAssign?: (commentId: string, assigneeId: string | null) => Promise<void>;
  /** Cuộn tài liệu tới mục được ghim. */
  onShowSection?: (sectionId: string) => void;
  /** FLF-271 (UC-40): nhờ AI sửa theo góp ý — mở ô chat sửa với câu điền sẵn; áp xong comment tự đóng. */
  onFixByChat?: (comment: SrsComment) => void;
  /** Chỉ hiện đúng các mã này (lượt từ chối baseline chuyển sang). */
  focusCommentIds?: readonly string[] | null;
  onClearFocus?: () => void;
  onClose: () => void;
}

/** Ô soạn một góp ý cho chỗ vừa chọn. Không đổi nội dung tài liệu (BR-05) — chỉ ghim lời nhắn. */
function CommentComposer({
  anchor,
  busy,
  canAssign,
  onCancel,
  onSubmit,
}: {
  anchor: PendingCommentAnchor;
  busy: boolean;
  /** Lead giao người xử lý ngay lúc tạo. */
  canAssign: boolean;
  onCancel: () => void;
  onSubmit: (draft: CommentDraft) => Promise<void>;
}) {
  const t = useTranslations("workspace.comments");
  // Workspace luôn là bản nháp ⇒ chỉ gợi ý Lead/Analyst
  const candidates = useMentionCandidates(true);
  const { text, setText, mentions, setMentions, draft } = useMentionDraft();
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const trimmed = text.trim();

  return (
    <section className={`${COMMENT_CARD} ring-2 ring-primary-fixed`}>
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-start gap-1.5 text-caption text-primary min-w-0">
          <Icon name="comment-add" size={13} className="shrink-0 mt-px" />
          <span className="min-w-0 break-words">
            {t.rich("composeTo", { label: anchor.label, b: (chunks) => <span className="font-bold">{chunks}</span> })}
            {anchor.blockIndex !== undefined && <span>{t("paragraph", { n: anchor.blockIndex + 1 })}</span>}
          </span>
        </p>
        <IconButton icon="close" size="sm" label={t("cancelCompose")} onClick={onCancel} />
      </div>
      <CommentMentionInput
        value={text}
        onChange={(next) => setText(next.slice(0, COMMENT_TEXT_MAX))}
        mentions={mentions}
        onMentionsChange={setMentions}
        candidates={candidates}
        rows={3}
        autoFocus
        placeholder={t("placeholder")}
        aria-label={t("textAria")}
        className={COMMENT_TEXTAREA}
      />
      <p className="text-caption text-on-surface-muted -mt-1">{t("mention.hint")}</p>
      {canAssign && <AssigneeSelect value={assigneeId} onChange={setAssigneeId} />}
      <div className="flex items-center justify-between gap-2">
        <CommentCounter length={text.length} />
        <Button
          size="sm"
          loading={busy}
          disabled={trimmed.length === 0}
          onClick={() => void onSubmit({ ...draft(), ...(assigneeId ? { assignee_id: assigneeId } : {}) })}
          className={COMMENT_ACTION}
        >
          {t("pin")}
        </Button>
      </div>
    </section>
  );
}

function CommentCard({
  projectId,
  comment,
  canResolve,
  isLead,
  busy,
  onResolve,
  onReply,
  onAssign,
  onShowSection,
  onFixByChat,
}: {
  projectId: string;
  comment: SrsComment;
  canResolve: boolean;
  isLead: boolean;
  busy: boolean;
  onResolve: (commentId: string, resolution: CommentResolutionInput) => Promise<void>;
  onReply?: (commentId: string, draft: CommentDraft) => Promise<void>;
  onAssign?: (commentId: string, assigneeId: string | null) => Promise<void>;
  onShowSection?: (sectionId: string) => void;
  onFixByChat?: (comment: SrsComment) => void;
}) {
  const t = useTranslations("workspace.comments");
  const resolveNote = useResolveNote(comment);
  const [keeping, setKeeping] = useState(false);
  /** "Đã sửa" tay: đang chọn lượt thay đổi đã sửa theo comment. */
  const [fixing, setFixing] = useState(false);
  const open = comment.status === "open";
  // Đã giao cho người khác (mình không phải Lead) ⇒ không thấy nút kết luận
  const canHandle = useCanHandleComment(comment, canResolve, isLead);

  return (
    <CommentCardShell
      as="article"
      ariaLabel={comment.comment_id}
      context={{ label: comment.anchor.label, meta: comment.comment_id, excerpt: comment.anchor.excerpt }}
      author={{ person: comment.author, role: comment.author_role, at: comment.created_at, fallbackName: t("defaultAuthor") }}
      // Workspace chỉ gắn nhãn khi đã đóng: lọc mặc định là "Đang mở", nhãn "Đang mở" trên mọi thẻ là thừa
      badge={<CommentStatusBadge comment={comment} showOpen={false} />}
      headerActions={
        open && canHandle ? (
          <CommentResolveMenu
            note={resolveNote}
            busy={busy}
            onFixByChat={onFixByChat ? () => onFixByChat(comment) : undefined}
            onFixed={() => {
              setKeeping(false);
              setFixing(true);
            }}
            onKeep={() => {
              setFixing(false);
              setKeeping(true);
            }}
          />
        ) : null
      }
      onLocate={onShowSection ? () => onShowSection(comment.anchor.section_id) : undefined}
      locateLabel={t("showInDocument")}
    >
      <CommentAssignee comment={comment} canAssign={isLead} onAssign={onAssign ? (id) => onAssign(comment.comment_id, id) : undefined} />
      <CommentText text={comment.text} mentions={comment.mentions} />
      {/* Đã xử lý rồi thì Lead phải đọc được kết luận — đây là lý do tách hai nhánh ngay từ đầu */}
      <CommentResolutionNote comment={comment} projectId={canResolve ? projectId : undefined} />
      <CommentReplies replies={comment.replies} fallbackName={t("defaultAuthor")} />
      {fixing && (
        <CommentFixPicker
          projectId={projectId}
          commentId={comment.comment_id}
          busy={busy}
          onCancel={() => setFixing(false)}
          onPick={(txn) =>
            onResolve(comment.comment_id, { kind: "fixed", txn })
              .then(() => setFixing(false))
              // Lỗi đã hiện ở đầu panel (state của hook); giữ ô chọn để chọn lại
              .catch(() => {})
          }
          onKeep={() => {
            setFixing(false);
            setKeeping(true);
          }}
        />
      )}
      {keeping && (
        <CommentKeepForm
          id={comment.comment_id}
          busy={busy}
          onCancel={() => setKeeping(false)}
          onSave={(reason) =>
            onResolve(comment.comment_id, { kind: "kept", reason })
              .then(() => setKeeping(false))
              // Lỗi đã hiện ở đầu panel (state của hook); giữ ô lý do để sửa rồi lưu lại
              .catch(() => {})
          }
        />
      )}
      {onReply && <CommentReplyBox draftComment={comment.version.baseline_id === null} onSubmit={(draft) => onReply(comment.comment_id, draft)} />}
    </CommentCardShell>
  );
}

/**
 * Panel "Góp ý" (UC-49) — ghim lời nhắn vào mục / đoạn của tài liệu, xem và đánh dấu đã xử lý. Dùng chung mảnh giao diện
 * với panel comment của trang đọc (`comment-parts.tsx`) để hai nơi nhìn như một tính năng.
 *
 * Ghim theo mục / đoạn, chuỗi trả lời một tầng (dùng chung với trang đọc), xử lý bằng nút ✓ ở đầu thẻ.
 * Lead phải ghim ở đây trước khi từ chối baseline (`POST /baseline/reject` đòi ≥ 1 comment).
 */
export default function CommentsPanel({
  projectId,
  comments,
  loading,
  error,
  busy,
  canResolve,
  isLead,
  pendingAnchor,
  onCancelPending,
  onSubmit,
  onResolve,
  onReply,
  onAssign,
  onShowSection,
  onFixByChat,
  focusCommentIds,
  onClearFocus,
  onClose,
}: CommentsPanelProps) {
  const t = useTranslations("workspace.comments");
  const tThread = useTranslations("workspace.comments.thread");
  const people = useOrgMembers();
  const [filter, setFilter] = useState<Filter>("open");
  const [assignFilter, setAssignFilter] = useState<AssignFilter>("all");

  const shown = useMemo(() => {
    const byFocus = focusCommentIds ? comments.filter((c) => focusCommentIds.includes(c.comment_id)) : comments;
    // Lọc theo mã từ chối baseline thì hiện cả đã xử lý — người dùng cần thấy còn bao nhiêu chưa xong
    const byStatus = focusCommentIds || filter === "all" ? byFocus : byFocus.filter((c) => c.status === "open");
    const byAssignee =
      focusCommentIds || assignFilter === "all"
        ? byStatus
        : byStatus.filter((c) => (assignFilter === "unassigned" ? !c.assignee : !!people.meId && c.assignee?._id === people.meId));
    return [...byAssignee].sort((a, b) => b.created_at.localeCompare(a.created_at));
  }, [comments, filter, assignFilter, focusCommentIds, people.meId]);

  const openCount = comments.filter((c) => c.status === "open").length;

  return (
    <CommentPeopleContext.Provider value={people}>
    <aside className="w-full h-full bg-surface-container overflow-y-auto ff-scroll" aria-label={t("title")}>
      <div className={`${PANEL_STICKY} flex flex-col`}>
        <div className="h-12 pl-4 pr-2 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Icon name="feedback" size={16} className="text-primary" />
            <h3 className="font-bold text-body text-on-surface truncate">{t("title")}</h3>
          </div>
          <IconButton icon="close" size="sm" label={t("close")} onClick={onClose} />
        </div>
        <div className="px-4 pb-2">
          {focusCommentIds ? (
            <div className="flex items-center justify-between gap-2 bg-primary-soft rounded-control pl-3 pr-1 py-1">
              <p className="text-caption font-semibold text-primary-hover">{t("rejectionFocus")}</p>
              {onClearFocus && (
                <Button size="sm" variant="ghost" onClick={onClearFocus} className={COMMENT_ACTION}>
                  {t("showAll")}
                </Button>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Tabs
                label={tThread("filterAria")}
                idBase="workspace-comments"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "open", label: tThread("tabCount", { label: t("filter.open"), count: openCount }) },
                  { value: "all", label: tThread("tabCount", { label: t("filter.all"), count: comments.length }) },
                ]}
              />
              <FilterSelect
                label={t("assignFilter.label")}
                align="start"
                portal
                value={assignFilter}
                onChange={setAssignFilter}
                options={[
                  { value: "all", label: t("assignFilter.all") },
                  { value: "mine", label: t("assignFilter.mine") },
                  { value: "unassigned", label: t("assignFilter.unassigned") },
                ]}
                className="self-start"
              />
            </div>
          )}
        </div>
      </div>

      <div
        {...(focusCommentIds ? {} : { role: "tabpanel", id: "workspace-comments-panel", "aria-labelledby": `workspace-comments-tab-${filter}` })}
        className="px-4 pt-4 pb-4 flex flex-col gap-3"
      >
        {pendingAnchor && <CommentComposer anchor={pendingAnchor} busy={busy} canAssign={isLead} onCancel={onCancelPending} onSubmit={onSubmit} />}

        {error && <CommentError>{error}</CommentError>}

        {loading ? (
          <div role="status" aria-busy="true" className="flex flex-col gap-2.5">
            <span className="sr-only">{t("loading")}</span>
            {[0, 1, 2].map((i) => (
              <div key={i} className={COMMENT_CARD}>
                <Skeleton className="h-4 w-2/5" />
                <Skeleton className="h-3 w-3/5" />
                <Skeleton className="h-3 w-full" />
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            icon="feedback"
            title={filter === "open" && !focusCommentIds ? t("emptyOpen") : t("empty")}
            description={t("emptyHint")}
          />
        ) : (
          shown.map((comment) => (
            <CommentCard
              key={comment.comment_id}
              projectId={projectId}
              comment={comment}
              canResolve={canResolve}
              isLead={isLead}
              busy={busy}
              onResolve={onResolve}
              onReply={onReply}
              onAssign={onAssign}
              onShowSection={onShowSection}
              onFixByChat={onFixByChat}
            />
          ))
        )}
      </div>
    </aside>
    </CommentPeopleContext.Provider>
  );
}
