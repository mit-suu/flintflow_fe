"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { useParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Skeleton from "@/components/ui/Skeleton";
import type { Locale } from "@/lib/i18n";
import { listFixCandidates } from "@/lib/api/comments";
import { listChanges } from "@/lib/api/spine";
import { userErrorMessage } from "@/lib/api/error-messages";
import type { CommentFixCandidate, CommentPerson, SourceComment } from "@/types/comment";
import type { Change } from "@/types/spine";
import { describeChange } from "./describe-change";
import { COMMENT_ACTION, CommentError, formatCommentTime } from "./comment-parts";

/**
 * Truy nguồn giữa comment và lượt thay đổi (theo hai chiều):
 * - từ comment: "Đã sửa" phải chọn một lượt thay đổi thật (`CommentFixPicker`), comment đã sửa mở được đúng lượt đó
 *   (`CommentFixChanges`);
 * - từ thay đổi / CR: dòng "Nguồn: CM-012 của <tên>" (`SourceCommentLine`).
 * Liên kết chỉ lưu trên comment (`resolution.txn`), BE tra ngược khi trả danh sách thay đổi / gói duyệt.
 */

/** Gốc path do hệ thống tự ghi (tiến độ, giả định, bước, cờ…) — không phải nội dung người đọc cần thấy. */
const SYSTEM_ROOTS = new Set(["progress", "assumptions", "steps", "flags", "baselines", "sections", "diagrams"]);
const isContentChange = (change: Pick<Change, "path">): boolean => !SYSTEM_ROOTS.has(change.path.split(/[.[]/, 1)[0]);

const personName = (person: CommentPerson | null, fallback: string): string => person?.name || person?.email || fallback;

/**
 * Bấm "Đã sửa" tay: chọn lượt thay đổi đã sửa theo comment (các lượt ghi sau comment, mới trước). Không có lượt nào ⇒
 * nói rõ và chỉ còn "Giữ nguyên" — không đóng "Đã sửa" khi chưa đổi gì.
 */
export function CommentFixPicker({
  projectId,
  commentId,
  busy,
  onCancel,
  onPick,
  onKeep,
}: {
  projectId: string;
  commentId: string;
  busy: boolean;
  onCancel: () => void;
  onPick: (txn: string) => void;
  onKeep: () => void;
}) {
  const t = useTranslations("workspace.comments");
  const locale = useLocale() as Locale;
  const groupId = useId();
  const [candidates, setCandidates] = useState<CommentFixCandidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  // Chuỗi (ổn định giữa các lần render), không phải `t`: hàm dịch có thể là bản mới mỗi lần render ⇒ effect gọi API lặp
  const loadFailed = t("fixPick.loadFailed");

  useEffect(() => {
    let alive = true;
    listFixCandidates(projectId, commentId)
      .then((res) => {
        if (!alive) return;
        const list = res.data ?? [];
        setCandidates(list);
        // Lượt mới nhất thường là lượt vừa sửa: chọn sẵn, người dùng đổi được
        setPicked(list[0]?.txn ?? null);
      })
      .catch((err: unknown) => {
        if (alive) setError(userErrorMessage(err, loadFailed));
      });
    return () => {
      alive = false;
    };
  }, [projectId, commentId, loadFailed]);

  return (
    <div className="flex flex-col gap-2">
      <p id={groupId} className="text-caption font-bold text-on-surface-variant">
        {t("fixPick.title")}
      </p>
      {error ? (
        <CommentError>{error}</CommentError>
      ) : candidates === null ? (
        <div role="status" aria-busy="true" className="flex flex-col gap-1.5">
          <span className="sr-only">{t("fixPick.loading")}</span>
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      ) : candidates.length === 0 ? (
        <p className="text-caption text-on-surface-variant bg-surface-container-low rounded-inner px-2.5 py-1.5">{t("fixPick.empty")}</p>
      ) : (
        <div role="radiogroup" aria-labelledby={groupId} className="flex flex-col gap-1 max-h-64 overflow-y-auto ff-scroll">
          {candidates.map((c) => {
            const selected = picked === c.txn;
            const first = c.changes[0];
            return (
              <label
                key={c.txn}
                className={`flex items-start gap-2 rounded-inner px-2.5 py-2 cursor-pointer transition-colors ${
                  selected ? "bg-primary-soft" : "bg-surface-container-low hover:bg-surface-container-high"
                }`}
              >
                <input
                  type="radio"
                  name={groupId}
                  value={c.txn}
                  checked={selected}
                  onChange={() => setPicked(c.txn)}
                  className="mt-1 accent-primary shrink-0"
                />
                <span className="min-w-0 flex flex-col gap-0.5">
                  <span className="text-body text-on-surface break-words">
                    {first ? describeChange(first, locale) : ""}
                    {c.count > 1 && <span className="text-on-surface-muted"> {t("fixPick.more", { count: c.count - 1 })}</span>}
                  </span>
                  <span className="text-caption text-on-surface-muted">
                    {t("fixPick.byAt", { name: personName(c.by, t("fixPick.system")), time: formatCommentTime(c.at, locale) })}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      )}
      <div className="flex items-center justify-end gap-2">
        <Button size="sm" variant="ghost" onClick={onCancel} className={COMMENT_ACTION}>
          {t("cancel")}
        </Button>
        {candidates !== null && candidates.length === 0 ? (
          <Button size="sm" onClick={onKeep} className={COMMENT_ACTION}>
            {t("thread.keepEllipsis")}
          </Button>
        ) : (
          <Button size="sm" loading={busy} disabled={!picked} onClick={() => picked && onPick(picked)} className={COMMENT_ACTION}>
            {t("fixPick.confirm")}
          </Button>
        )}
      </div>
    </div>
  );
}

/** "Xem thay đổi" trên comment đã sửa: mở đúng lượt thay đổi đã gắn, viết từng thay đổi thành câu. */
export function CommentFixChanges({ projectId, txn }: { projectId: string; txn: string }) {
  const t = useTranslations("workspace.comments");
  const locale = useLocale() as Locale;
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [changes, setChanges] = useState<Change[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (!next || changes) return;
    setError(null);
    listChanges(projectId, { txn })
      .then((res) => setChanges((res.data ?? []).filter(isContentChange)))
      .catch((err: unknown) => setError(userErrorMessage(err, t("changesFailed"))));
  };

  return (
    <div className="flex flex-col gap-1.5">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={listId}
        className="self-start text-caption font-semibold text-primary hover:underline cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
      >
        {open ? t("hideChanges") : t("viewChanges")}
      </button>
      {open && (
        <div id={listId}>
          {error ? (
            <CommentError>{error}</CommentError>
          ) : changes === null ? (
            <p role="status" className="text-caption text-on-surface-muted italic">
              {t("changesLoading")}
            </p>
          ) : changes.length === 0 ? (
            <p className="text-caption text-on-surface-muted italic">{t("changesEmpty")}</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {changes.map((c) => (
                <li key={c.seq} className="text-caption text-on-surface-variant bg-surface-container-low rounded-inner px-2.5 py-1.5 break-words">
                  {describeChange(c, locale)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** "Nguồn: CM-012 của <tên>: “<trích>”" trên một thay đổi / CR — bấm mở comment ở trang đọc. */
export function SourceCommentLine({ source, projectId }: { source: SourceComment; projectId?: string }) {
  const t = useTranslations("workspace.comments");
  const params = useParams<{ id?: string }>();
  const id = projectId ?? params?.id;
  const text = t("source", { id: source.comment_id, name: personName(source.author, t("defaultAuthor")), excerpt: source.excerpt });
  if (!id) return <span className="text-caption text-on-surface-variant break-words">{text}</span>;
  return (
    <Link
      href={`/projects/${id}/view?comment=${source.comment_id}`}
      title={t("sourceOpen", { id: source.comment_id })}
      className="text-caption text-primary hover:underline break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
    >
      {text}
    </Link>
  );
}
