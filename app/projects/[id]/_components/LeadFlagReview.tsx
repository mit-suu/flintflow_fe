"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import { acknowledgeFlag, listFlagAcknowledgements } from "@/lib/api/flags";
import { fetchMembers } from "@/lib/api/orgs";
import { getActiveOrgId } from "@/lib/api/token-store";
import { userErrorMessage } from "@/lib/api/error-messages";
import type { Flag } from "@/types/spine";
import type { FlagAcknowledgement } from "@/types/flags";
import { isKeptAiRedFlag, isSuspectedBusinessFlag } from "./flag-rules";

/** Ghi chú xác nhận tối đa chừng này ký tự (BE từ chối dài hơn). */
const NOTE_MAX = 1000;

export interface LeadFlagReviewState {
  /** Cờ đỏ do AI đã Giữ nguyên kèm lý do - hết chặn, Lead đọc lý do ở đây. */
  kept: Flag[];
  /** Cờ nghi sai nghiệp vụ còn mở - Lead xác nhận từng cờ. */
  suspected: Flag[];
  /** Xác nhận còn hiệu lực, theo mã cờ. */
  acks: ReadonlyMap<string, FlagAcknowledgement>;
  /** Số cờ nghi sai nghiệp vụ chưa xác nhận: còn > 0 thì chưa duyệt được. */
  pending: number;
  /** Tên người giữ nguyên theo mã người dùng (rỗng nếu chưa tải được danh sách thành viên). */
  memberNames: ReadonlyMap<string, string>;
  busyId: string | null;
  error: string | null;
  acknowledge: (flagId: string, note: string) => Promise<void>;
  /**
   * Hỏi lại BE trạng thái xác nhận. Ký baseline / phát hành dùng hết xác nhận mà tập cờ nghi sai không đổi (cờ vẫn mở), nên
   * hook không tự biết: nơi gọi phải gọi hàm này sau khi ký / phát hành thành công.
   */
  reloadAcknowledgements: () => Promise<void>;
}

/**
 * Trạng thái khối của Lead khi duyệt: cờ đỏ AI đã giữ nguyên + cờ nghi sai nghiệp vụ cần xác nhận từng cờ. Chỉ Lead mới có
 * dữ liệu (vai trò khác ⇒ mọi danh sách rỗng, không gọi API). Không có cờ nghi sai nào ⇒ không gọi `flag-acknowledgements`.
 */
export function useLeadFlagReview(projectId: string, flags: readonly Flag[], isLead: boolean): LeadFlagReviewState {
  const kept = useMemo(() => (isLead ? flags.filter(isKeptAiRedFlag) : []), [flags, isLead]);
  const suspected = useMemo(() => (isLead ? flags.filter(isSuspectedBusinessFlag) : []), [flags, isLead]);
  // Đổi tập cờ nghi sai (cờ đóng, cờ mới, một change chạm cờ làm xác nhận hết hiệu lực) ⇒ hỏi lại BE trạng thái xác nhận
  const suspectedKey = suspected.map((f) => f.id).join("|");
  const keptByIds = kept.map((f) => f.kept_by ?? "").join("|");

  const [acks, setAcks] = useState<ReadonlyMap<string, FlagAcknowledgement>>(new Map());
  const [memberNames, setMemberNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const tFailed = useTranslations("workspace.leadReview");
  const loadFailed = tFailed("loadFailed");
  const ackFailed = tFailed("acknowledgeFailed");

  const loadAcks = useCallback(async () => {
    try {
      const res = await listFlagAcknowledgements(projectId);
      setAcks(new Map((res.data ?? []).map((a) => [a.flag_id, a])));
      setError(null);
    } catch (err) {
      setError(userErrorMessage(err, loadFailed));
    }
  }, [projectId, loadFailed]);

  useEffect(() => {
    if (!isLead || suspectedKey === "") return;
    // Tải trạng thái xác nhận từ BE (setState chỉ chạy sau await, nhưng quy tắc không thấy qua hàm bọc)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadAcks();
  }, [isLead, suspectedKey, loadAcks]);

  useEffect(() => {
    const orgId = getActiveOrgId();
    if (!isLead || !orgId || keptByIds.replaceAll("|", "") === "") return;
    let cancelled = false;
    fetchMembers(orgId)
      .then((members) => {
        if (!cancelled) setMemberNames(new Map(members.map((m) => [m.userId, m.name?.trim() || m.email])));
      })
      .catch(() => {
        // Chỉ để hiện tên người giữ: không tải được thì bỏ dòng "bởi ..." chứ không chặn việc duyệt
      });
    return () => {
      cancelled = true;
    };
  }, [isLead, keptByIds]);

  const acknowledge = useCallback(
    async (flagId: string, note: string) => {
      setBusyId(flagId);
      setError(null);
      try {
        await acknowledgeFlag(projectId, flagId, note.trim() || null);
        await loadAcks();
      } catch (err) {
        setError(userErrorMessage(err, ackFailed));
      } finally {
        setBusyId(null);
      }
    },
    [projectId, loadAcks, ackFailed]
  );

  const reloadAcknowledgements = useCallback(async () => {
    if (isLead && suspectedKey !== "") await loadAcks();
  }, [isLead, suspectedKey, loadAcks]);

  const pending = suspected.filter((f) => !acks.has(f.id)).length;
  return { kept, suspected, acks, pending, memberNames, busyId, error, acknowledge, reloadAcknowledgements };
}

interface BlocksProps {
  state: LeadFlagReviewState;
  /** Chuẩn hoá câu của cờ trước khi hiện (vd thay mã mục bằng tên mục). */
  renderMessage?: (message: string) => string;
}

/** "Mâu thuẫn đã giữ nguyên (n)": message + lý do + người giữ. Rỗng thì ẩn. */
export function KeptConflictsBlock({ state, renderMessage = (m) => m }: BlocksProps) {
  const t = useTranslations("workspace.leadReview");
  if (state.kept.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5" aria-label={t("keptTitle", { count: state.kept.length })}>
      <h5 className="text-body font-bold text-on-surface">{t("keptTitle", { count: state.kept.length })}</h5>
      <ul className="flex flex-col gap-1">
        {state.kept.map((flag) => {
          const who = flag.kept_by ? state.memberNames.get(flag.kept_by) : undefined;
          return (
            <li key={flag.id} className="bg-surface-container-lowest rounded-inner px-2.5 py-1.5 flex flex-col gap-0.5">
              <span className="text-body text-on-surface">{renderMessage(flag.message)}</span>
              <span className="text-caption text-on-surface-variant">{t("keptReason", { reason: flag.kept_reason ?? "" })}</span>
              {who && <span className="text-caption text-on-surface-muted">{t("keptBy", { name: who })}</span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function SuspectedRow({ flag, state, message }: { flag: Flag; state: LeadFlagReviewState; message: string }) {
  const t = useTranslations("workspace.leadReview");
  const [note, setNote] = useState("");
  const ack = state.acks.get(flag.id);
  return (
    <li className="bg-surface-container-lowest rounded-inner px-2.5 py-1.5 flex flex-col gap-1.5">
      <span className="text-body text-on-surface">{message}</span>
      {ack ? (
        <span className="text-caption text-success">
          {t("acknowledged")}
          {ack.note ? ` - ${ack.note}` : ""}
        </span>
      ) : (
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={note}
            maxLength={NOTE_MAX}
            onChange={(e) => setNote(e.target.value)}
            aria-label={t("noteLabel")}
            placeholder={t("notePlaceholder")}
            className="flex-1 min-w-0 h-8 px-2.5 rounded-control bg-surface-container text-body outline-none focus:ring-2 focus:ring-primary/30"
          />
          <Button size="sm" variant="secondary" loading={state.busyId === flag.id} disabled={state.busyId !== null} onClick={() => void state.acknowledge(flag.id, note)}>
            {t("acknowledge")}
          </Button>
        </div>
      )}
    </li>
  );
}

/** "Nghi sai nghiệp vụ cần xác nhận (n)": mỗi cờ một nút Xác nhận (+ ghi chú tuỳ chọn), không có nút xác nhận tất cả. */
export function SuspectedFlagsBlock({ state, renderMessage = (m) => m }: BlocksProps) {
  const t = useTranslations("workspace.leadReview");
  if (state.suspected.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5" aria-label={t("suspectedTitle", { count: state.suspected.length })}>
      <h5 className="text-body font-bold text-on-surface">{t("suspectedTitle", { count: state.suspected.length })}</h5>
      <p className="text-caption text-on-surface-variant">{t("suspectedHint")}</p>
      {state.error && (
        <p role="alert" className="text-caption text-error">
          {state.error}
        </p>
      )}
      <ul className="flex flex-col gap-1">
        {state.suspected.map((flag) => (
          <SuspectedRow key={flag.id} flag={flag} state={state} message={renderMessage(flag.message)} />
        ))}
      </ul>
      {state.pending > 0 && <p className="text-caption text-on-surface-variant">{t("pendingLeft", { count: state.pending })}</p>}
    </section>
  );
}
