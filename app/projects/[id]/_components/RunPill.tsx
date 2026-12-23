"use client";

import { useLocale, useTranslations } from "next-intl";
import { runnerDetailText, type RunnerState } from "../hooks/useStepRunner";
import { ElapsedTimer } from "@/components/ui/ai-activity";
import { phaseNavLabel, workspaceStepLabel } from "./phase-labels";

/**
 * Lớp 5 "Chạy nền" (`03-live-status-flow.md`): thu tiến trình thành một pill ở góc màn hình để user đi
 * đọc tài liệu hay sang việc khác, mà vẫn biết **AI còn đang chạy và đã cần tới mình chưa**.
 *
 * Lượt test: user không dám rời máy vì không biết khi nào tới lượt mình. Pill nói đúng hai điều đó —
 * đang làm gì, và có cần bạn không.
 */

interface RunPillProps {
  state: RunnerState;
  onOpen: () => void;
  onCancel?: () => void;
}

export default function RunPill({ state, onOpen, onCancel }: RunPillProps) {
  const t = useTranslations("workspace.runPill");
  const tDetail = useTranslations("workspace.runnerDetail");
  const locale = useLocale();
  if (state.status === "idle") return null;
  const needsUser = state.status === "needs_input" || state.status === "gate_ready" || state.status === "error";
  // Tên giai đoạn đời thường — pill không hiện mã `S-5@S03` / `S-4.2` (FLF-247)
  const phase = state.phase ? (phaseNavLabel(state.phase.split("@")[0], locale) ?? t("currentPhase")) : null;
  const label = phase
    ? state.phaseProgress
      ? t("phaseStep", { phase, index: state.phaseProgress.index, total: state.phaseProgress.total })
      : phase
    : state.stepId
      ? workspaceStepLabel(state.stepId, locale)
      : t("currentPhase");

  const tone = needsUser ? "bg-primary text-on-primary" : "bg-on-surface text-on-primary";

  return (
    <div className={`fixed bottom-5 right-5 z-50 flex items-center rounded-full shadow-lg text-body font-semibold ${tone}`}>
      <button
        type="button"
        onClick={onOpen}
        aria-live="polite"
        className={`flex items-center gap-2 py-2 pl-3.5 rounded-full cursor-pointer ${!needsUser && onCancel ? "pr-2" : "pr-3.5"}`}
      >
        <span aria-hidden className={needsUser ? "" : "ff-spinner w-3 h-3 rounded-full border-2 border-white/40 border-t-white"} />
        <span>
          {label} · {needsUser ? t("yourTurn") : state.detail ? runnerDetailText(state.detail, tDetail) : t("running")}
        </span>
        {!needsUser && state.startedAt && <ElapsedTimer since={state.startedAt} className="font-mono opacity-80" />}
      </button>
      {!needsUser && onCancel && (
        <button
          type="button"
          aria-label={t("cancelAria")}
          onClick={onCancel}
          className="py-2 pr-3.5 pl-1 rounded-full text-caption underline opacity-80 hover:opacity-100 cursor-pointer"
        >
          {t("cancel")}
        </button>
      )}
    </div>
  );
}
