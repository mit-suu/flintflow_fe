"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import Icon from "@/components/ui/Icon";
import Modal from "@/components/ui/Modal";
import { actOnTemplateProposal, chatOnTemplateProposal, getTemplateProposal, type ProposalAction } from "@/lib/api/org-library";
import { userErrorMessage } from "@/lib/api/error-messages";
import type { OrgRole } from "@/types/organization";
import type { TemplateProposal } from "@/types/org-library";
import TemplateProposalDetails from "./template-proposal-details";

interface TemplateProposalCardProps {
  projectId: string;
  orgRole: OrgRole | null;
  /** Đổi giá trị ⇒ đọc lại (baseline / bản phát hành vừa tạo đề xuất, hoặc Lead vừa bấm lưu cấu trúc). */
  refreshToken?: number;
  /** Lead lưu xong ⇒ dự án theo mẫu mới, workspace đọc lại dự án. */
  onSaved?: () => void;
  /** Có ⇒ câu báo kết quả (đã lưu / đã không lưu) đi qua đây (toast) và thẻ biến mất, không để lại dòng báo nằm mãi. */
  onDone?: (message: string) => void;
  className?: string;
}

/**
 * UC-85: dải "Lưu khung của dự án này làm mẫu cho tổ chức?" sau baseline (Xem trước mở hộp chi tiết + sửa đề xuất) - chỉ tác giả baseline thấy (BE lọc). Analyst gửi Lead duyệt,
 * Lead lưu thẳng vào thư viện, ai cũng có thể không lưu. Đã gửi ⇒ còn một dòng "đang chờ Lead duyệt". Không có đề xuất hoặc tải
 * lỗi ⇒ không hiện gì (không làm phiền workspace).
 */
export default function TemplateProposalCard({ projectId, orgRole, refreshToken = 0, onSaved, onDone, className }: TemplateProposalCardProps) {
  const t = useTranslations("app.org.templateProposal");
  const tc = useTranslations("app.common");
  const [proposal, setProposal] = useState<TemplateProposal | null>(null);
  const [busy, setBusy] = useState<ProposalAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<"saved" | "declined" | null>(null);
  const [message, setMessage] = useState("");
  const [chatting, setChatting] = useState(false);
  const [confirmDecline, setConfirmDecline] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [loadError, setLoadError] = useState(false);
  /** Bấm Thử lại ⇒ tăng số này để effect tải chạy lại */
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getTemplateProposal(projectId)
      .then((p) => {
        if (cancelled) return;
        setProposal(p);
        setDone(null);
        setLoadError(false);
      })
      .catch(() => {
        if (cancelled) return;
        setProposal(null);
        setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [projectId, refreshToken, retryTick]);

  if (done) {
    if (onDone) return null;
    return (
      <p role="status" className={`rounded-card bg-surface-container-low px-3 py-2 text-body text-on-surface ${className ?? ""}`}>
        {done === "saved" ? t("savedNotice") : t("declinedNotice")}
      </p>
    );
  }
  if (!proposal && loadError) {
    return (
      <div role="alert" className={`rounded-card bg-error-container px-3 py-2 flex flex-wrap items-center gap-3 text-body text-on-error-container ${className ?? ""}`}>
        <span className="flex-1 min-w-0">{t("cardLoadFailed")}</span>
        <Button size="sm" variant="secondary" icon="refresh" onClick={() => setRetryTick((n) => n + 1)}>
          {tc("retry")}
        </Button>
      </div>
    );
  }
  if (!proposal) return null;

  const act = async (action: ProposalAction) => {
    setBusy(action);
    setError(null);
    try {
      const next = await actOnTemplateProposal(projectId, action);
      setPreviewOpen(false);
      if (action === "send") setProposal(next);
      else {
        setProposal(null);
        setDone(action === "save" ? "saved" : "declined");
        onDone?.(action === "save" ? t("savedNotice") : t("declinedNotice"));
        if (action === "save") onSaved?.();
      }
    } catch (err) {
      setError(userErrorMessage(err, t("actionFailed")));
    } finally {
      setBusy(null);
    }
  };

  // FLF-466: sửa đề xuất bằng một câu chat (AI sửa lại danh sách chỗ đổi, tốn credit); chỉ Lead / Analyst
  const canEdit = orgRole === "lead" || orgRole === "analyst";
  const sendChat = async () => {
    const text = message.trim();
    if (!text) return;
    setChatting(true);
    setError(null);
    try {
      setProposal(await chatOnTemplateProposal(projectId, text));
      setMessage("");
    } catch (err) {
      setError(userErrorMessage(err, t("chatFailed")));
    } finally {
      setChatting(false);
    }
  };

  if (proposal.status === "sent") {
    return (
      <p role="status" className={`rounded-card bg-surface-container-low px-3 py-2 text-body text-on-surface-muted ${className ?? ""}`}>
        {t("sentNotice")}
      </p>
    );
  }

  const actions = (
    <>
      {orgRole === "lead" && (
        <Button size="sm" loading={busy === "save"} disabled={busy !== null} onClick={() => void act("save")}>
          {t("saveToLibrary")}
        </Button>
      )}
      {orgRole === "analyst" && (
        <Button size="sm" loading={busy === "send"} disabled={busy !== null} onClick={() => void act("send")}>
          {t("sendToLead")}
        </Button>
      )}
      <Button size="sm" variant="ghost" loading={busy === "decline"} disabled={busy !== null} onClick={() => setConfirmDecline(true)}>
        {t("dontSave")}
      </Button>
    </>
  );
  const errorLine = error && (
    <p role="alert" className="text-body text-on-error-container">
      {error}
    </p>
  );

  // Dải gọn trên ô chat: câu hỏi + lợi ích + nút quyết. Chi tiết (chỗ đã đổi, cấu trúc, sửa đề xuất) chỉ mở khi bấm Xem trước,
  // để không có hai ô nhập chồng nhau trên ô chat chính.
  return (
    <section aria-label={t("cardTitle")} className={`rounded-card bg-surface-container-low p-3 flex flex-col gap-2 ${className ?? ""}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Icon name="layers" size={16} className="text-primary shrink-0" />
        <div className="flex-1 min-w-[200px]">
          <h2 className="text-body font-semibold text-on-surface">{t("cardTitle")}</h2>
          <p className="text-caption text-on-surface-muted">{t("stripBody", { count: proposal.replaced_names.length })}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" icon="eye" onClick={() => setPreviewOpen(true)}>
            {t("preview")}
          </Button>
          {actions}
        </div>
      </div>
      {!previewOpen && errorLine}
      <Modal open={previewOpen} onClose={() => setPreviewOpen(false)} title={t("cardTitle")} size="lg">
        <div className="flex flex-col gap-4">
          <p className="text-body text-on-surface-muted leading-[1.6]">{t("cardBody")}</p>
          <TemplateProposalDetails proposal={proposal} />
          {canEdit && (
            <form
              className="flex flex-col gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void sendChat();
              }}
            >
              <label htmlFor="proposal-chat" className="text-caption font-bold text-on-surface-muted">
                {t("chatLabel")}
              </label>
              <textarea
                id="proposal-chat"
                rows={2}
                maxLength={500}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder={t("chatPlaceholder")}
                className="w-full px-3 py-2 rounded-control bg-surface-container-low text-body outline-none resize-none focus:ring-2 focus:ring-primary/15"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-caption text-on-surface-muted">{t("chatCost")}</span>
                <Button type="submit" size="sm" variant="secondary" loading={chatting} disabled={busy !== null || chatting || message.trim().length === 0}>
                  {t("chatSend")}
                </Button>
              </div>
            </form>
          )}
          {errorLine}
          <div className="flex flex-wrap justify-end gap-2">{actions}</div>
        </div>
      </Modal>
      <Modal open={confirmDecline} onClose={() => setConfirmDecline(false)} title={t("declineConfirm.title")}>
        <div className="flex flex-col gap-5">
          <p className="text-body text-on-surface-variant leading-relaxed">{t("declineConfirm.body")}</p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmDecline(false)}>
              {tc("cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                setConfirmDecline(false);
                void act("decline");
              }}
            >
              {t("declineConfirm.confirm")}
            </Button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
