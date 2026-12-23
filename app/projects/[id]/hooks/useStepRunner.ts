"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import { ApiClientError } from "@/lib/api/client";
import { answerStep, cancelRun, getActiveRunState, getRunState, runPhase, runStep, submitGate } from "@/lib/api/pipeline";
import { getSpine } from "@/lib/api/spine";
import { getStepDef, orderedSteps, type LoopSource } from "@/lib/constants/step-registry";
import type {
  ChangeSummary,
  GateAction,
  GateReadyEvent,
  GateResponse,
  Question,
  RunStage,
  RunIntent,
  RunState,
  StepAnswer,
  StepEvent,
} from "@/types/pipeline";

export type RunnerStatus =
  | "idle"
  | "intake"
  | "eliciting"
  | "needs_input"
  | "drafting"
  | "applied"
  | "rendering"
  | "gate_ready"
  | "reconnecting"
  | "interrupted"
  | "error";

export interface RunnerGate {
  actions: GateAction[];
  regenerate_used: number;
  calls_used: number;
  /** Lớp 4 "Bạn vừa có" — nội dung của gate, không chỉ con số (WP-5). */
  payload: GateReadyEvent | null;
  /** Lượt chạy có ghi được op nào không (L11b) — `false` = model trả lô rỗng, accept sẽ không đổi gì. */
  wroteOps: boolean;
  /** Mục step này nuôi mà chạy xong vẫn trống — cờ `section_empty` sẽ còn treo sau khi accept (L11b). */
  emptySections: { section_id: string; title: string }[];
}

export interface RunnerState {
  status: RunnerStatus;
  stepId: string | null;
  /** Sự kiện của lượt (và của các bước trước trong cùng giai đoạn sau reload) — `at` để nhật ký tính thời lượng. */
  events: (StepEvent & { at?: number | string })[];
  elicitText: string;
  questions: Question[];
  gate: RunnerGate | null;
  error: { code: string; message: string; meta?: Record<string, unknown> } | null;
  busy: boolean;
  // ─── tiến trình trực tiếp (03-live-status-flow Lớp 3) ───
  stage: RunStage | null;
  /** Câu mô tả việc đang làm ("AI đang soạn nội dung · lô 1/2"). */
  detail: string | null;
  batch: { i: number; n: number } | null;
  /** Mục tài liệu step đang soạn (stage mới nhất, do BE ánh xạ) — rỗng khi không có mục nào hoặc hết lượt. */
  activeSectionIds: string[];
  /** Thời gian dự kiến của stage hiện tại (`est_ms` BE gửi, nếu có) và mốc stage bắt đầu — để dòng chờ nói "sắp xong". */
  stageEstMs?: number;
  stageStartedAt?: number;
  /** Mốc AI bắt đầu làm (ms) cho đồng hồ: đầu lượt, hoặc lúc nhận câu trả lời gần nhất — không tính lúc chờ người dùng. Component tự đếm. */
  startedAt: number | null;
  /** Lần cuối có tín hiệu thật từ BE — quá lâu ⇒ hiện "chậm hơn thường lệ" rồi "mất kết nối". */
  lastEventAt: number | null;
  /** Nội dung vừa ghi trong lượt này ("Vừa ghi": + FN010 validation …). */
  summary: ChangeSummary[];
  /** AI phải thử lại: nói bằng lời thường, không hiện mã lỗi. */
  retry: { attempt: number; max: number; reason: string } | null;
  // ─── chạy liền theo giai đoạn (02-reduce-stops R2) ───
  /** Giai đoạn đang chạy liền (`S-4`, `S-5@S03`); null ⇒ đang chạy một bước lẻ. */
  phase: string | null;
  /** Vị trí trong chuỗi: bước thứ mấy trên tổng. */
  phaseProgress: { index: number; total: number } | null;
  /** Bước đã tự Accept trong chuỗi này — hiện thành một dòng nhật ký, mở lại được. */
  autoAccepted: { step_id: string; reason_vi: string }[];
  /** Cổng chốt cuối giai đoạn: tóm tắt của cả giai đoạn. */
  phaseGate: Extract<StepEvent, { type: "phase_gate" }> | null;
  /**
   * `live`: đang nghe luồng SSE của lượt. `restored`: state dựng lại từ run-state (reload, BE restart, luồng đóng
   * lúc đang chờ trả lời) — không có SSE nên tiến trình sau khi trả lời phải theo dõi bằng cách hỏi run-state (FLF-222).
   */
  source: "live" | "restored";
  /**
   * BF §3.2 (hai người sửa cùng lúc): bước đang chờ trả lời câu hỏi của lượt do **người khác** khởi động ⇒ tên người đó.
   * Câu hỏi treo ở họ: không hiện thẻ câu hỏi cho mình (BE cũng trả 403 `STEP_NOT_REQUESTER`), chỉ báo ai đang trả lời.
   */
  heldBy: string | null;
  /** P12 (N1): lượt đang chạy do người khác khởi động ⇒ tên người đó (ô chat ghi "<người> đang chạy bước này…"). */
  runBy: string | null;
}

export type RunnerAction =
  | { type: "start"; stepId: string }
  | { type: "startPhase"; phase: string }
  | { type: "event"; event: StepEvent; at?: number }
  | { type: "answered"; count?: number }
  | { type: "busy"; busy: boolean }
  | { type: "failed"; code: string; message: string; meta?: Record<string, unknown> }
  | { type: "restored"; state: RunState; at?: number; me?: string | null }
  /** Sự kiện của các bước trước trong cùng giai đoạn (chạy liền), dựng lại nhật ký sau reload — FLF-221. */
  | { type: "history"; events: (StepEvent & { at?: number | string })[] }
  | { type: "reconnecting" }
  | { type: "interrupted" }
  | { type: "detached" }
  | { type: "reset" };

/**
 * Câu trạng thái FE tự sinh cho `RunnerState.detail`. Reducer thuần (không có `t`) nên lưu mã `@<key>` (kèm `:<số>` khi
 * câu có số); component dịch lúc render bằng `runnerDetailText` với `useTranslations("workspace.runnerDetail")`.
 * `detail` do BE gửi (`detail_vi` / `label_vi`) đi nguyên văn.
 */
const RUNNER_DETAIL_KEYS = ["starting", "startingPhase", "waitingAnswers", "readingAnswers", "readingMessage", "reconnecting", "interrupted"] as const;
export type RunnerDetailKey = (typeof RUNNER_DETAIL_KEYS)[number];

export const runnerDetail = (key: RunnerDetailKey, count?: number): string => (count === undefined ? `@${key}` : `@${key}:${count}`);

export const runnerDetailText = (detail: string, t: (key: RunnerDetailKey, values: { count: number }) => string): string => {
  const match = /^@(\w+)(?::(\d+))?$/.exec(detail);
  const key = match?.[1] as RunnerDetailKey | undefined;
  return key && RUNNER_DETAIL_KEYS.includes(key) ? t(key, { count: Number(match?.[2] ?? 0) }) : detail;
};

export const initialRunnerState: RunnerState = {
  status: "idle",
  stepId: null,
  events: [],
  elicitText: "",
  questions: [],
  gate: null,
  error: null,
  busy: false,
  stage: null,
  detail: null,
  batch: null,
  activeSectionIds: [],
  startedAt: null,
  lastEventAt: null,
  summary: [],
  retry: null,
  phase: null,
  phaseProgress: null,
  autoAccepted: [],
  phaseGate: null,
  source: "live",
  heldBy: null,
  runBy: null,
};

const STATUS_BY_STAGE: Record<RunStage, RunnerStatus> = {
  intake: "intake",
  ask: "eliciting",
  draft: "drafting",
  check: "applied",
  render: "rendering",
  gate: "gate_ready",
};

const STATUS_BY_EVENT: Partial<Record<StepEvent["type"], RunnerStatus>> = {
  intake: "intake",
  elicit: "eliciting",
  answer_needed: "needs_input",
  answer_received: "drafting",
  draft: "drafting",
  ops_applied: "applied",
  render: "rendering",
  flags: "applied",
  gate_ready: "gate_ready",
  error: "error",
};

/** Hết lượt / tới cổng / lỗi / huỷ ⇒ bỏ mục đang quét và ước lượng của stage. */
const IDLE_STAGE_FIELDS = { activeSectionIds: [] as string[], stageEstMs: undefined, stageStartedAt: undefined };

const gateOf = (event: GateReadyEvent): RunnerGate => ({
  actions: event.actions,
  regenerate_used: event.regenerate_used,
  calls_used: event.calls_used,
  payload: event,
  wroteOps: event.wrote_ops ?? true,
  emptySections: event.empty_sections ?? [],
});

/** Sự kiện kết thúc một lời AI: lời `elicit` tới sau nó là tin mới, không phải phần tiếp của tin trước. */
const ELICIT_BOUNDARY = new Set<StepEvent["type"]>(["answer_needed", "answer_received", "draft", "ops_applied", "gate_ready", "auto_accepted", "phase_progress"]);

/** Mốc AI bắt đầu làm của lượt dựng lại từ run-state: câu trả lời gần nhất, chưa có thì đầu lượt. */
const workingSince = (run: RunState): number => {
  const answered = [...(run.events ?? [])].reverse().find((e): e is typeof e & { at: number | string } => e.type === "answer_received" && e.at !== undefined);
  return new Date(answered?.at ?? run.started_at).getTime();
};

/**
 * P13 (E2E P05 #4): chạy cả giai đoạn thì lời AI của nhiều bước (hoặc nhiều lượt hỏi) đổ vào cùng `elicitText` — nối thẳng
 * `delta` làm hai tin dính chữ ("cứ nói tôi nhé.Hiện chưa có mục tiêu…"). Lời của bước khác, hoặc tới sau một sự kiện kết
 * thúc lời trước, mở đoạn mới (`\n\n`) như hai tin riêng sau khi tải lại.
 */
export const appendElicit = (state: Pick<RunnerState, "elicitText" | "events">, event: Extract<StepEvent, { type: "elicit" }>): string => {
  if (!state.elicitText) return event.delta;
  let newMessage = false;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const previous = state.events[i];
    if (previous.type === "elicit") {
      newMessage = previous.step_id !== event.step_id;
      break;
    }
    if (ELICIT_BOUNDARY.has(previous.type)) {
      newMessage = true;
      break;
    }
  }
  if (!newMessage) return state.elicitText + event.delta;
  return `${state.elicitText.trimEnd()}\n\n${event.delta.trimStart()}`;
};

/** Máy trạng thái của một lượt chạy step — thuần để test (03-live-status-flow §4). */
export function stepRunnerReducer(state: RunnerState, action: RunnerAction): RunnerState {
  switch (action.type) {
    case "start": {
      const now = Date.now();
      return { ...initialRunnerState, status: "intake", stepId: action.stepId, busy: true, startedAt: now, lastEventAt: now, detail: runnerDetail("starting") };
    }
    case "startPhase": {
      const now = Date.now();
      return {
        ...initialRunnerState,
        status: "intake",
        phase: action.phase,
        busy: true,
        startedAt: now,
        lastEventAt: now,
        detail: runnerDetail("startingPhase"),
      };
    }
    case "event": {
      const { event } = action;
      const at = action.at ?? Date.now();
      // heartbeat chỉ để biết lượt còn sống — không vào nhật ký, không đổi trạng thái
      if (event.type === "heartbeat") return { ...state, lastEventAt: at, stage: event.stage };

      const next: RunnerState = {
        ...state,
        events: [...state.events, { ...event, at }],
        lastEventAt: at,
        status: STATUS_BY_EVENT[event.type] ?? state.status,
      };
      switch (event.type) {
        case "stage":
          return {
            ...next,
            stage: event.stage,
            status: STATUS_BY_STAGE[event.stage],
            detail: event.detail_vi ?? event.label_vi,
            batch: event.batch ?? null,
            retry: null,
            activeSectionIds: event.section_ids ?? [],
            stageEstMs: event.est_ms,
            stageStartedAt: event.est_ms === undefined ? undefined : at,
          };
        case "elicit":
          return { ...next, elicitText: appendElicit(state, event) };
        case "answer_needed":
          return { ...next, ...IDLE_STAGE_FIELDS, questions: event.questions, busy: false, detail: runnerDetail("waitingAnswers", event.questions.length) };
        case "answer_received":
          return { ...next, questions: [], busy: true, detail: runnerDetail(event.count > 0 ? "readingAnswers" : "readingMessage") };
        case "draft_retry":
          return { ...next, status: "drafting", retry: { attempt: event.attempt, max: event.max, reason: event.reason_vi } };
        case "ops_applied":
          return { ...next, summary: [...state.summary, ...(event.summary ?? [])] };
        case "gate_ready":
          // Bước im: server tự Accept ngay — chỉ vào nhật ký, không dựng thẻ cổng (bấm chip lúc này ăn 409 và làm gãy luồng)
          if (event.auto) return { ...next, ...IDLE_STAGE_FIELDS, status: "drafting", busy: true, stage: null, detail: null, retry: null };
          return { ...next, ...IDLE_STAGE_FIELDS, gate: gateOf(event), busy: false, stage: "gate", detail: null, retry: null };
        case "phase_progress":
          return {
            ...next,
            status: state.status,
            phase: event.phase,
            phaseProgress: { index: event.step_index, total: event.step_total },
            stepId: event.step_id,
            busy: !event.needs_user,
          };
        case "auto_accepted":
          // Bước tự hoàn tất: không phải một cổng chốt phải bấm — bỏ `gate_ready` của nó, chuỗi chạy tiếp (kể cả sang giai
          // đoạn kế trên cùng luồng khi cả giai đoạn tự qua); giữ thẻ lại thì user thấy cổng của một bước đã chốt.
          return { ...next, ...IDLE_STAGE_FIELDS, status: "drafting", stage: null, detail: null, gate: null, busy: true, autoAccepted: [...state.autoAccepted, { step_id: event.step_id, reason_vi: event.reason_vi }] };
        case "phase_gate":
          return { ...next, status: state.status, phaseGate: event };
        case "error":
          return { ...next, ...IDLE_STAGE_FIELDS, error: { code: event.code, message: event.message, ...(event.meta ? { meta: event.meta } : {}) }, busy: false };
        default:
          return next;
      }
    }
    case "answered": {
      // Phản hồi lạc quan: trạng thái đổi ngay khi bấm gửi, không chờ BE (BUG-32)
      const now = Date.now();
      const answeredUnit = state.stepId ?? state.phase;
      return {
        ...state,
        // Nhật ký cũng nói ngay "đọc phản hồi", không quay lại việc trước đó trong lúc chờ sự kiện của BE
        events: answeredUnit ? [...state.events, { type: "answer_received", step_id: answeredUnit, count: action.count ?? 0, at: now }] : state.events,
        questions: [],
        // Lượt chat tự do (FLF-221): AI trả lời lại — lời mới thay lời cũ, không nối vào
        elicitText: "",
        status: "drafting",
        busy: true,
        startedAt: now,
        detail: runnerDetail(action.count ? "readingAnswers" : "readingMessage"),
        lastEventAt: now
      };
    }
    case "busy":
      return { ...state, busy: action.busy };
    case "failed":
      return { ...state, ...IDLE_STAGE_FIELDS, status: "error", error: { code: action.code, message: action.message, ...(action.meta ? { meta: action.meta } : {}) }, busy: false };
    case "reconnecting":
      return { ...state, status: "reconnecting", detail: runnerDetail("reconnecting") };
    case "interrupted":
      return { ...state, ...IDLE_STAGE_FIELDS, status: "interrupted", busy: false, detail: runnerDetail("interrupted") };
    case "restored": {
      const { state: run } = action;
      const at = action.at ?? Date.now();
      const events = run.events ?? [];
      const summary = events.flatMap((e) => (e.type === "ops_applied" ? (e.summary ?? []) : []));
      const base: RunnerState = {
        ...initialRunnerState,
        stepId: run.step_id,
        events,
        summary,
        stage: run.stage,
        detail: run.detail_vi,
        source: "restored",
        batch: run.batch,
        startedAt: workingSince(run),
        lastEventAt: at,
      };
      if (run.status === "gate" && run.gate_payload) return { ...base, status: "gate_ready", gate: gateOf(run.gate_payload), phaseGate: run.phase_gate ?? null };
      if (run.status === "waiting_answer" && run.questions) {
        // Câu hỏi của lượt người khác khởi động ⇒ treo ở họ; mình chỉ thấy ai đang trả lời
        if (run.by && action.me && run.by !== action.me) return { ...base, heldBy: run.by_name || run.by };
        return { ...base, status: "needs_input", questions: run.questions };
      }
      if (run.status === "running" && run.alive) {
        const other = run.by && action.me && run.by !== action.me ? run.by_name || run.by : null;
        // Dựng lại mục đang soạn từ stage mới nhất trong nhật ký của lượt
        const lastStage = [...events].reverse().find((e): e is Extract<StepEvent, { type: "stage" }> => e.type === "stage");
        return { ...base, status: STATUS_BY_STAGE[run.stage], busy: true, runBy: other, activeSectionIds: lastStage?.section_ids ?? [] };
      }
      if (run.status === "interrupted" || (run.status === "running" && !run.alive)) {
        // Lỗi của lượt (vd lượt chạy tiếp ở nền sau khi trả lời) hiện ở khối lỗi kèm nút làm lại
        return { ...base, status: "interrupted", detail: runnerDetail("interrupted"), error: run.error ?? null };
      }
      return initialRunnerState;
    }
    case "history":
      return { ...state, events: [...action.events, ...state.events] };
    case "detached":
      // Luồng đóng lúc đang chờ trả lời (BE hết giờ chờ): câu hỏi vẫn trả lời được, chỉ là không còn SSE nữa
      return { ...state, ...IDLE_STAGE_FIELDS, status: "needs_input", busy: false, source: "restored" };
    case "reset":
      return initialRunnerState;
  }
}

/**
 * Các bước TRƯỚC `stepId` trong cùng đơn vị giai đoạn (phase thường, hoặc một màn của vòng S-5) — khi chạy cả giai đoạn,
 * nhật ký của lượt gồm cả các bước đó (FLF-221).
 */
export const earlierStepsInUnit = (stepId: string, spine: LoopSource): string[] => {
  const def = getStepDef(stepId);
  if (!def) return [];
  const all = orderedSteps(spine);
  const index = all.findIndex((s) => s.id === stepId);
  return all.slice(0, Math.max(0, index)).filter((s) => s.phase === def.phase && s.loop === def.loop).map((s) => s.id);
};

export interface UseStepRunnerOptions {
  projectId: string;
  sessionId: string | null;
  /** `spine_version` hiện tại; đọc lúc gọi nên luôn là giá trị mới nhất. */
  getBaseVersion: () => number | null;
  /**
   * Transaction của step đã ghi (ops_applied) hoặc gate xong — tải lại Spine/tiến độ.
   * `spineVersion` có khi BE báo version mới, để lượt ghi kế tiếp không gửi `base_version` cũ.
   */
  onSpineChanged: (spineVersion?: number) => void;
  onGateDone?: (response: GateResponse) => void;
  /**
   * FLF-489: duyệt xong một bước chạy lại (lượt lẻ, hoặc cổng dựng lại mà BE báo `rerun`) thì quy trình dừng, không tự chạy
   * bước tới lượt. Gọi khi không còn lượt sống nào khác để dựng lại; `nextStep` là bước tới lượt của dự án (null nếu hết).
   */
  onStoppedAfterRerun?: (doneStep: string, nextStep: string | null) => void;
  /** Sau `revision`: lời AI (`message_vi`) nói đã sửa gì — gọi trước khi bước chạy lại. */
  onRevisionMessage?: (message: string, stepId: string) => void;
  /** FLF-482: BE báo lời sửa nằm ngoài mục của bước ⇒ mở Sửa tài liệu với câu user (sau khi thẻ cổng đã dựng lại). */
  onRouteToChange?: (instruction: string, stepId: string) => void;
  /**
   * Không còn SSE (`source: "restored"`): lời AI của lượt chạy ở nền chỉ nằm trong transcript, không tới qua sự kiện `elicit`.
   * Lượt nền đổi trạng thái (hỏi tiếp / tới cổng / gián đoạn) ⇒ gọi để tải lại phiên chat, lời đáp hiện ngay thay vì phải
   * tải lại trang (FLF-393, demo 2026-11-12).
   */
  onTranscriptChanged?: () => void;
  /**
   * FLF-332: cổng cứng credit trước khi Accept ở cổng chốt tự kéo sang đơn vị giai đoạn KHÁC (`next` ≠ `from`). Trả `false` ⇒
   * không chạy tiếp, tiến độ giữ nguyên (người dùng chạy lại từ chat khi muốn). Không hỏi khi chạy tiếp trong cùng đơn vị.
   */
  beforePhaseRun?: (next: string, from: string | null) => Promise<boolean>;
  /**
   * FLF-466: BE chặn `409 CREDIT_ACK_REQUIRED` (sau Approve Brief, sau chốt danh sách màn, sau thêm màn) ⇒ hiện thẻ credit rồi
   * xác nhận với BE. Trả `true` ⇒ chạy lại đúng lượt vừa bị chặn; `false` ⇒ dừng, tiến độ giữ nguyên (không báo lỗi).
   */
  onCreditAckRequired?: () => Promise<boolean>;
  /** BF §3.2: userId người đang mở trang — để biết câu hỏi đang chờ có phải của mình không. */
  myUserId?: string | null;
}

/** Luồng SSE của `/run` chỉ được đóng sau hai sự kiện này (contract §2). */
export const isTerminalEvent = (event: StepEvent): boolean => (event.type === "gate_ready" && !event.auto) || event.type === "error";

export const STREAM_CLOSED = "STREAM_CLOSED";

/** Không có tín hiệu nào trong ngần này ⇒ coi như mất kết nối, đi hỏi BE lượt còn sống không (03 §3). */
export const HEARTBEAT_TIMEOUT_MS = 30_000;

/**
 * FLF-432: lượt của dự án còn việc cho người dùng (cổng chốt / đang chờ trả lời) hoặc còn chạy ở BE — dùng khi luồng SSE đóng
 * mà không có sự kiện kết thúc. `null` khi không có lượt nào như vậy, hoặc đọc lỗi.
 */
export const liveRunOf = async (projectId: string): Promise<RunState | null> => {
  let run: RunState | null = null;
  try {
    run = (await getActiveRunState(projectId)).data ?? null;
  } catch {
    return null;
  }
  if (!run) return null;
  if (run.status === "gate" || run.status === "waiting_answer") return run;
  return run.status === "running" && run.alive !== false ? run : null;
};
const WATCHDOG_TICK_MS = 5_000;

const toFailure = (err: unknown): { code: string; message: string; meta?: Record<string, unknown> } =>
  err instanceof ApiClientError
    ? { code: err.code, message: err.rawMessage || err.message, ...(err.meta ? { meta: err.meta } : {}) }
    : { code: "UNKNOWN_ERROR", message: err instanceof Error ? err.message : String(err) };

/**
 * Lần chạy trước của chính step này còn dở ở BE (reload trang giữa chừng): BE huỷ lượt gọi model đang bay rồi
 * nhả khoá, nhưng mất một nhịp. Chờ rồi thử lại thay vì ném "đang được xử lý ở một request khác" vào mặt người dùng.
 */
/** `skipped` (FLF-400): lần duyệt trước còn đang gửi ⇒ lần này không gửi gì, nơi gọi không gỡ / thêm tin nào. */
export type GateOutcome = "ok" | "failed" | "skipped";

const isStepBusy = (err: unknown): boolean => err instanceof ApiClientError && err.code === "STEP_NOT_RUNNABLE" && /request khác/.test(err.rawMessage || err.message);
const BUSY_RETRIES = 3;
const BUSY_DELAY_MS = 1500;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * L11: `base_version` của FE đi sau BE mà không phải vì ai đó sửa tài liệu — lượt chạy trước còn render diagram
 * và recompute cờ SAU `ops_applied`, waive cờ hay bật/tắt step cũng tăng version. Đọc lại version rồi chạy lại
 * đúng một lần; lệch thật (tab khác vừa ghi) thì lần hai cũng 409 và lúc đó mới báo lỗi.
 */
const isCreditAckRequired = (err: unknown): boolean => err instanceof ApiClientError && err.code === "CREDIT_ACK_REQUIRED";
const isVersionConflict = (err: unknown): boolean => err instanceof ApiClientError && err.code === "SPINE_VERSION_CONFLICT";

/** Đơn vị giai đoạn (`S-4`, `S-5@S03`) — lượt hỏi gộp đầu giai đoạn; id bước luôn có dấu chấm (`S-4.1`). */
export const isPhaseUnit = (id: string): boolean => !id.split("@")[0].includes(".");

/** Đơn vị giai đoạn của một bước để chạy liền: phase thường; vòng S-5 tính theo từng màn. */
export const unitOfStep = (stepId: string): string | null => {
  const def = getStepDef(stepId);
  if (!def) return null;
  return def.loop ? `${def.phase}@${def.loop}` : def.phase;
};

/** Tin chat khởi động lượt chạy (FLF-221). `onStarted`: luồng đã mở (sự kiện đầu tiên) — lúc này mới xoá ô chat. */
export interface ChatStart {
  message?: string;
  intent?: RunIntent;
  onStarted?: () => void;
}

/** Theo dõi sự kiện chờ trả lời của một luồng: luồng đóng khi còn đang chờ ⇒ tách lượt, không phải lỗi. */
const trackAwaiting = () => {
  let awaiting = false;
  return {
    see: (event: StepEvent) => {
      if (event.type === "answer_needed") awaiting = true;
      else if (event.type === "answer_received" || isTerminalEvent(event)) awaiting = false;
    },
    awaiting: () => awaiting,
  };
};

export function useStepRunner({ projectId, sessionId, getBaseVersion, onSpineChanged, onGateDone, onStoppedAfterRerun, onRevisionMessage, onRouteToChange, beforePhaseRun, onCreditAckRequired, onTranscriptChanged, myUserId = null }: UseStepRunnerOptions) {
  const [state, dispatch] = useReducer(stepRunnerReducer, initialRunnerState);
  const meRef = useRef<string | null>(myUserId);
  useEffect(() => {
    meRef.current = myUserId;
  }, [myUserId]);
  const stepRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  /** Giai đoạn đang chạy liền: còn giá trị ⇒ Accept xong là chạy tiếp phần còn lại, không bắt bấm lại. */
  const phaseRef = useRef<string | null>(null);
  /** Lượt chạy lẻ mở lại một bước cũ (màn để trống, mục đã cũ) — duyệt xong KHÔNG tự chạy tiếp quy trình. */
  const standaloneRef = useRef(false);
  /**
   * FLF-400: khoá đồng bộ ở cửa vào. Chặn bằng state (`busy`) không đủ: hai lần bấm trong cùng một khung render đều
   * đọc thấy "rảnh" và cùng gửi ⇒ bước chạy hai lượt, lượt sau ăn "Bước này đang chạy ở lượt trước". Khoá chạy là token
   * (huỷ / reset nhả khoá ngay để "Huỷ lượt cũ và chạy lại" không phải chờ luồng cũ đóng hẳn); trả lời và duyệt khoá
   * riêng vì lúc bước chờ trả lời thì luồng chạy vẫn mở.
   */
  const runLockRef = useRef<object | null>(null);
  const answerLockRef = useRef(false);
  const gateLockRef = useRef(false);

  const creditAckRef = useRef(onCreditAckRequired);
  useEffect(() => {
    creditAckRef.current = onCreditAckRequired;
  }, [onCreditAckRequired]);
  /** Lượt tự gọi lại sau khi xác nhận credit (ref vì hai hàm tham chiếu chính mình). */
  const turnsRef = useRef<{ step?: (stepId: string, options?: { reopen?: boolean; standalone?: boolean; ackRetried?: boolean } & ChatStart) => Promise<void>; phase?: (phase: string, options?: ChatStart & { ackRetried?: boolean }) => Promise<void> }>({});

  // Callback của trang đổi theo mỗi lần render ⇒ giữ qua ref, không để nó dựng lại bộ canh chừng / `answer`
  const transcriptChangedRef = useRef(onTranscriptChanged);
  useEffect(() => {
    transcriptChangedRef.current = onTranscriptChanged;
  }, [onTranscriptChanged]);

  // Rời trang / đổi project: đóng luồng SSE đang mở
  useEffect(() => () => abortRef.current?.abort(), []);

  const runStepTurn = useCallback(
    async (stepId: string, options: { reopen?: boolean; standalone?: boolean; ackRetried?: boolean } & ChatStart = {}) => {
      let baseVersion = getBaseVersion();
      if (!sessionId || baseVersion === null) {
        dispatch({ type: "failed", code: "NOT_PIPELINE_SESSION", message: "Chưa có phiên pipeline hoặc Spine chưa tải xong" });
        return;
      }
      let versionRetried = false;
      /** Lượt đã tới gate ⇒ `gate_ready` đã đưa version cuối rồi, không tải lại rỗng đè lên (L11). */
      let sawGate = false;
      // Bước im (server tự Accept): luồng đóng ngay sau `gate_ready` mang `auto` — lượt chạy lẻ kết thúc ở đó
      let autoAccepted = false;
      let needsAck = false;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      stepRef.current = stepId;
      if (options.standalone !== undefined) standaloneRef.current = options.standalone;
      // FLF-489: lượt lẻ không thuộc chuỗi đang dừng ở cổng khác — bỏ giai đoạn cũ, kẻo duyệt bước chạy lại lại chạy tiếp chuỗi đó
      if (options.standalone === true) phaseRef.current = null;
      dispatch({ type: "start", stepId });

      try {
        for (let attempt = 0; ; attempt++) {
          let terminated = false;
          const awaiting = trackAwaiting();
          try {
            let started = false;
            const request = {
              session_id: sessionId,
              base_version: baseVersion,
              ...(options.reopen ? { reopen: true } : {}),
              ...(options.message ? { message: options.message } : {}),
              ...(options.intent ? { intent: options.intent } : {}),
            };
            await runStep(projectId, stepId, request, {
              signal: controller.signal,
              onEvent: (event) => {
                // Luồng cũ đã bị huỷ, hoặc sự kiện của step khác: bỏ qua
                if (controller.signal.aborted || event.step_id !== stepId) return;
                if (!started) {
                  started = true;
                  options.onStarted?.();
                }
                if (isTerminalEvent(event)) terminated = true;
                awaiting.see(event);
                dispatch({ type: "event", event, at: Date.now() });
                if (event.type === "ops_applied") onSpineChanged(event.spine_version);
                // gate_ready mang version CUỐI (sau render + recompute cờ) — cao hơn ops_applied. Nhận nó ở đây
                // thì lượt `/run` kế tiếp không còn gửi base_version cũ rồi ăn 409 (L11).
                if (event.type === "gate_ready") {
                  sawGate = true;
                  // Lượt chạy cả giai đoạn có bước kế gỡ trạng thái "đang chạy"; lượt lẻ không có, phải tự về rảnh
                  if (event.auto) {
                    terminated = true;
                    autoAccepted = true;
                  }
                  onSpineChanged(event.spine_version);
                }
                // Bước im chạy lẻ: server tự Accept sau gate_ready `auto` (E2E FAP #19) — nạp lại để tiến độ và cờ khớp
                if (event.type === "auto_accepted") onSpineChanged();
              },
            });
            if (!controller.signal.aborted && autoAccepted) {
              dispatch({ type: "reset" });
            } else if (!controller.signal.aborted && !terminated) {
              if (awaiting.awaiting()) dispatch({ type: "detached" });
              else dispatch({ type: "failed", code: STREAM_CLOSED, message: "Kết nối tới step bị đóng giữa chừng. Vui lòng chạy lại." });
            }
            return;
          } catch (err) {
            if (controller.signal.aborted) return;
            if (isStepBusy(err) && attempt < BUSY_RETRIES) {
              await sleep(BUSY_DELAY_MS);
              if (controller.signal.aborted) return;
              dispatch({ type: "start", stepId });
              continue;
            }
            // L11: version của FE đi sau BE (recompute cờ cuối lượt trước, waive cờ, bật/tắt step, tab khác).
            // Đọc lại version thật rồi chạy lại đúng một lần; lệch thật thì lần hai cũng 409 và mới báo lỗi.
            if (isVersionConflict(err) && !versionRetried) {
              versionRetried = true;
              const fresh = await getSpine(projectId)
                .then((res) => res.data?.spine_version ?? null)
                .catch(() => null);
              if (controller.signal.aborted) return;
              if (fresh !== null && fresh !== baseVersion) {
                baseVersion = fresh;
                onSpineChanged(fresh);
                dispatch({ type: "start", stepId });
                continue;
              }
            }
            // FLF-466: chưa xác nhận credit ⇒ không phải lỗi; hỏi người dùng rồi chạy lại đúng lượt này
            if (isCreditAckRequired(err) && creditAckRef.current && !options.ackRetried) {
              needsAck = true;
              dispatch({ type: "reset" });
              break;
            }
            dispatch({ type: "failed", ...toFailure(err) });
            return;
          }
        }
      } finally {
        // Bước lỗi giữa chừng vẫn có thể đã ghi vài op ⇒ `spine_version` đã đổi. Không tải lại ở đây thì
        // nút "Thử lại" gửi `base_version` cũ và nhận 409 ngay, đúng vòng lặp user gặp ở lượt test.
        // Tới được gate thì bỏ qua: `gate_ready` vừa đưa version CUỐI, gọi rỗng ở đây là đè mất nó (L11).
        if (!sawGate) onSpineChanged();
        if (abortRef.current === controller) abortRef.current = null;
      }
      if (needsAck && (await creditAckRef.current?.())) await turnsRef.current.step?.(stepId, { ...options, ackRetried: true });
    },
    [projectId, sessionId, getBaseVersion, onSpineChanged]
  );

  /**
   * Chạy liền cả giai đoạn (R2): một luồng, bước yên lặng tự Accept, dừng khi cần bạn. Giữ nguyên mọi
   * sự kiện của từng bước nên màn hình tiến trình không phải đổi gì.
   */
  const runPhaseTurn = useCallback(
    async (phase: string, options: ChatStart & { ackRetried?: boolean } = {}) => {
      const baseVersion = getBaseVersion();
      if (!sessionId || baseVersion === null) {
        dispatch({ type: "failed", code: "NOT_PIPELINE_SESSION", message: "Chưa có phiên pipeline hoặc Spine chưa tải xong" });
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      phaseRef.current = phase;
      standaloneRef.current = false;
      // Bấm dừng trước sự kiện đầu tiên ⇒ huỷ đúng lượt hỏi đầu giai đoạn này, không phải bước của lượt trước
      stepRef.current = phase;
      dispatch({ type: "startPhase", phase });

      // Chuỗi dừng ở một cổng chốt ⇒ giữ `phaseRef` để Accept xong chạy tiếp. Chuỗi chạy hết giai đoạn
      // mà không dừng ⇒ quên giai đoạn đi, nếu không Accept của bước lẻ sau đó lại khởi động chuỗi mới.
      let stoppedAtGate = false;
      let failed = false;
      // Sự kiện `error` cũng đóng luồng: giữ lại lỗi để hiện khối lỗi + nút thử lại, không reset về rảnh
      let sawError = false;
      let needsAck = false;
      const awaiting = trackAwaiting();
      let started = false;
      const request = {
        session_id: sessionId,
        base_version: baseVersion,
        ...(options.message ? { message: options.message } : {}),
        ...(options.intent ? { intent: options.intent } : {}),
      };
      try {
        await runPhase(projectId, phase, request, {
          signal: controller.signal,
          onEvent: (event) => {
            if (controller.signal.aborted) return;
            if (!started) {
              started = true;
              options.onStarted?.();
            }
            if (event.type === "error") sawError = true;
            if (event.type === "phase_progress" || event.type === "auto_accepted" || event.type === "phase_gate") stepRef.current = event.step_id;
            else if (event.step_id !== stepRef.current && event.type !== "error") stepRef.current = event.step_id;
            dispatch({ type: "event", event, at: Date.now() });
            awaiting.see(event);
            if (event.type === "ops_applied") onSpineChanged(event.spine_version);
            // P08 (QLHS #5/#11): gate_ready mang version CUỐI của lượt — giữ ngay cho lượt ghi kế tiếp (trả lời thẻ, duyệt,
            // Thử lại) thay vì chờ tải lại Spine rồi gửi `base_version` cũ ăn 409
            if (event.type === "gate_ready") onSpineChanged(event.spine_version);
            if (event.type === "auto_accepted") onSpineChanged();
            if ((event.type === "gate_ready" && !event.auto) || event.type === "phase_gate") stoppedAtGate = true;
            // gate_ready của bước được tự duyệt ngay sau đó không phải chỗ dừng
            if (event.type === "auto_accepted") stoppedAtGate = false;
          },
        });
      } catch (err) {
        failed = true;
        if (controller.signal.aborted) {
          // lượt đã bị huỷ: không báo gì
        } else if (isCreditAckRequired(err) && creditAckRef.current && !options.ackRetried) {
          // FLF-466: chưa xác nhận credit ⇒ không phải lỗi; hỏi người dùng rồi chạy lại đúng lượt này
          needsAck = true;
          dispatch({ type: "reset" });
        } else dispatch({ type: "failed", ...toFailure(err) });
      } finally {
        if (!stoppedAtGate) phaseRef.current = null;
        // Giai đoạn đã xong: luồng đóng mà không có cổng chốt nào. Không trả về "rảnh" ở đây thì màn hình
        // treo ở trạng thái đang chạy — không thẻ tiến trình, không thẻ "Bước này sẽ…", không nút nào.
        if (!stoppedAtGate && !failed && !sawError && !controller.signal.aborted) {
          // FLF-432 (luồng C #9): luồng đóng mà không có cổng — có thể BE đã tới cổng / đang hỏi mà sự kiện không tới (mạng,
          // proxy cắt SSE). Hỏi lượt đang chạy của dự án trước khi coi là rảnh; không thì màn hình đứng ở "đang làm" hoặc mất cổng.
          const live = awaiting.awaiting() ? null : await liveRunOf(projectId);
          if (live) {
            stepRef.current = live.step_id;
            dispatch({ type: "restored", state: live, at: Date.now(), me: meRef.current });
          } else dispatch(awaiting.awaiting() ? { type: "detached" } : { type: "reset" });
        }
        onSpineChanged();
        if (abortRef.current === controller) abortRef.current = null;
      }
      if (needsAck && (await creditAckRef.current?.())) await turnsRef.current.phase?.(phase, { ...options, ackRetried: true });
    },
    [projectId, sessionId, getBaseVersion, onSpineChanged]
  );

  useEffect(() => {
    turnsRef.current = { step: runStepTurn, phase: runPhaseTurn };
  }, [runStepTurn, runPhaseTurn]);

  /** Lối vào từ ngoài: lượt chạy trước (của tab này) chưa xong ⇒ bỏ qua, không mở luồng thứ hai (FLF-400). */
  const withRunLock = useCallback(async (turn: () => Promise<void>) => {
    if (runLockRef.current) return;
    const token = {};
    runLockRef.current = token;
    try {
      await turn();
    } finally {
      if (runLockRef.current === token) runLockRef.current = null;
    }
  }, []);

  const run = useCallback(
    (stepId: string, options: { reopen?: boolean; standalone?: boolean } & ChatStart = {}) => withRunLock(() => runStepTurn(stepId, options)),
    [withRunLock, runStepTurn]
  );

  const runWholePhase = useCallback((phase: string, options: ChatStart = {}) => withRunLock(() => runPhaseTurn(phase, options)), [withRunLock, runPhaseTurn]);

  /**
   * Không còn luồng SSE (state dựng lại từ run-state): BE chạy tiếp lượt ở nền. Bước ⇒ canh chừng hỏi run-state
   * mỗi nhịp tới gate/lỗi. Phỏng vấn đầu giai đoạn ⇒ BE chỉ ghi câu trả lời, FE chạy lại cả giai đoạn (FLF-222).
   */
  /**
   * `message` (FLF-221): user gõ chat thay vì (hoặc kèm) bấm thẻ — AI đọc, chốt câu được trả lời đúng ý, hỏi lại câu
   * còn chờ. Lượt phỏng vấn giai đoạn đã tách kết nối mà vẫn còn câu chờ sau lượt chat ⇒ dựng lại thẻ, chưa chạy lại.
   */
  const answer = useCallback(
    async (answers: StepAnswer[], message?: string) => {
      const stepId = stepRef.current;
      if (!stepId || !sessionId || answerLockRef.current) return;
      answerLockRef.current = true;
      const restored = state.source === "restored";
      dispatch({ type: "answered", count: answers.length });
      try {
        try {
          await answerStep(projectId, stepId, { session_id: sessionId, answers, ...(message ? { message } : {}) });
        } catch (err) {
          dispatch({ type: "failed", ...toFailure(err) });
          return;
        }
        if (!restored || !isPhaseUnit(stepId)) return;
        if (message) {
          const waiting = await getRunState(projectId, stepId).then((r) => r.data).catch(() => null);
          if (waiting?.status === "waiting_answer") {
            dispatch({ type: "restored", state: waiting, at: Date.now(), me: meRef.current });
            transcriptChangedRef.current?.();
            return;
          }
        }
      } finally {
        // Nhả trước khi chạy lại giai đoạn: lượt chạy đó có thể hỏi tiếp, câu trả lời kế phải gửi được
        answerLockRef.current = false;
      }
      await runPhaseTurn(stepId);
    },
    [projectId, sessionId, state.source, runPhaseTurn]
  );

  /**
   * Dựng lại màn hình sau reload/mất mạng (BUG-07): lượt còn sống thì nối lại đúng chỗ, lượt đã chết thì
   * nói rõ là gián đoạn. Không chạy lại step ⇒ không tốn credit.
   */
  const restore = useCallback(
    async (stepId?: string) => {
      try {
        const res = stepId ? await getRunState(projectId, stepId) : await getActiveRunState(projectId);
        const run = res.data;
        // Lượt của step đã rời registry (B-0.4 cũ, FLF-221): không dựng lại cổng của một step không còn chạy được.
        // Đơn vị giai đoạn (`S-4`, `S-5@S03`) không phải step nhưng là lượt phỏng vấn đầu giai đoạn — vẫn dựng lại thẻ hỏi.
        if (!run || (!getStepDef(run.step_id) && !isPhaseUnit(run.step_id))) return null;
        stepRef.current = run.step_id;
        dispatch({ type: "restored", state: run, at: Date.now(), me: meRef.current });
        // Chạy cả giai đoạn: nhật ký gồm các bước trước trong giai đoạn (mỗi bước một run-state). Lỗi đọc ⇒ bỏ qua.
        const spine = await getSpine(projectId).then((r) => r.data).catch(() => null);
        if (spine) {
          const earlier = await Promise.all(
            earlierStepsInUnit(run.step_id, spine).map((id) => getRunState(projectId, id).then((r) => r.data).catch(() => null))
          );
          const history = earlier.flatMap((state) => state?.events ?? []);
          if (history.length > 0) dispatch({ type: "history", events: history });
        }
        return run;
      } catch {
        return null;
      }
    },
    [projectId]
  );

  /**
   * BE nói bước không còn ở cổng chốt (reload/resume đã đưa nó về chờ chạy) — thẻ cổng trên màn hình là cũ. Đó là
   * chuyện của hệ thống, không phải của user: tự đọc lại Spine rồi chạy lại bước đó với đúng lời user vừa nhắn (nếu
   * có), không bắt user gõ lại hay bấm gửi lần nữa.
   */
  /** FLF-332: sang đơn vị giai đoạn khác mới hỏi cổng credit; cùng đơn vị (chuỗi đang chạy dở) đi tiếp ngay. */
  const allowPhaseRun = useCallback(
    async (next: string, from: string | null): Promise<boolean> => (!beforePhaseRun || next === from ? true : beforePhaseRun(next, from)),
    [beforePhaseRun]
  );

  const gate = useCallback(
    async (action: GateAction, note?: string): Promise<GateOutcome> => {
      const stepId = stepRef.current;
      const baseVersion = getBaseVersion();
      if (!stepId || !sessionId || baseVersion === null) return "failed";
      if (gateLockRef.current) return "skipped";
      gateLockRef.current = true;
      dispatch({ type: "busy", busy: true });
      const send = (version: number) =>
        submitGate(projectId, stepId, { session_id: sessionId, action, base_version: version, ...(note ? { note } : {}) });
      try {
        let res;
        try {
          res = await send(baseVersion);
        } catch (err) {
          // P08 (QLHS #5/#11): version của FE đi sau BE vì chính lượt trước của phiên này (render sơ đồ, tính lại cờ sau
          // gate_ready) — đọc version mới nhất rồi gửi lại đúng một lần; lệch thật thì lần hai cũng 409 và rơi xuống báo lỗi
          if (!isVersionConflict(err)) throw err;
          const fresh = await getSpine(projectId)
            .then((r) => r.data?.spine_version ?? null)
            .catch(() => null);
          if (fresh === null || fresh === baseVersion) throw err;
          onSpineChanged(fresh);
          res = await send(fresh);
        }
        onSpineChanged(res.data?.spine_version);
        if (res.data) onGateDone?.(res.data);
        if (action === "revision" && res.data?.message_vi?.trim()) onRevisionMessage?.(res.data.message_vi.trim(), stepId);
        // Từ đây là lượt chạy tiếp theo: nhả khoá duyệt để cổng kế tiếp (và câu hỏi giữa chừng) bấm được
        gateLockRef.current = false;
        // FLF-489: lượt lẻ, hoặc BE báo bước vừa duyệt là bước chạy lại ⇒ không tự chạy tiếp quy trình
        const stopHere = standaloneRef.current || res.data?.rerun === true;
        if (action === "regenerate" || action === "revision") {
          await runStepTurn(stepId);
          const routed = action === "revision" ? res.data?.route_to_change?.instruction?.trim() : undefined;
          if (routed) onRouteToChange?.(routed, stepId);
        } else if (phaseRef.current && !standaloneRef.current) {
          // Đang chạy liền cả giai đoạn: duyệt xong là đi tiếp ngay. Duyệt cổng chốt CUỐI giai đoạn ⇒ tự chạy luôn
          // giai đoạn kế (FLF-221) — trước đây chuỗi chỉ trả "Đã xong giai đoạn" và user phải tự khởi động lại.
          const from = phaseRef.current;
          const nextUnit = (res.data?.next_step ? unitOfStep(res.data.next_step) : null) ?? from;
          dispatch({ type: "reset" });
          if (await allowPhaseRun(nextUnit, from)) await runPhaseTurn(nextUnit);
        } else if (!stopHere && res.data?.next_step && (action === "accept" || action === "accept_as_is")) {
          // Cổng dựng lại sau reload (không còn chuỗi đang chạy): duyệt xong vẫn tự sang bước/giai đoạn kế (FLF-221)
          const nextUnit = unitOfStep(res.data.next_step);
          dispatch({ type: "reset" });
          if (nextUnit && (await allowPhaseRun(nextUnit, unitOfStep(stepId)))) await runPhaseTurn(nextUnit);
        } else {
          phaseRef.current = null;
          dispatch({ type: "reset" });
          // FLF-489: bước chạy lại duyệt xong thì dừng. Còn lượt sống khác của dự án (vd cổng bỏ dở) thì dựng lại; không có thì
          // báo trang hiện thẻ "Tiếp tục".
          if (stopHere && (action === "accept" || action === "accept_as_is")) {
            if (!(await restore())) onStoppedAfterRerun?.(stepId, res.data?.next_step ?? null);
          }
        }
        return "ok";
      } catch (err) {
        gateLockRef.current = false;
        if (err instanceof ApiClientError && err.code === "STEP_NOT_RUNNABLE" && !isStepBusy(err)) {
          phaseRef.current = null;
          // Bước đã được server chốt (tự Accept) và chuỗi vẫn đang chạy ở lượt trước: đừng mở chuỗi mới (sẽ 409 tiếp) — nạp lại
          // Spine rồi bám theo lượt đang chạy bằng run-state; chưa có lượt nào để bám thì rơi xuống chạy lại như bình thường.
          if (/đang chạy ở lượt trước/.test(err.rawMessage || err.message)) {
            onSpineChanged();
            if (await restore()) return "ok";
          }
          const fresh = await getSpine(projectId)
            .then((res) => res.data?.spine_version)
            .catch(() => undefined);
          onSpineChanged(fresh);
          dispatch({ type: "reset" });
          // FLF-411 #20: user nhắn sửa ở thẻ cổng đã cũ ⇒ chạy lại ĐÚNG bước đó với lời nhắn (lượt lẻ luôn dừng ở cổng thật),
          // giữ giai đoạn để duyệt xong chuỗi chạy tiếp. Chạy cả giai đoạn ở đây thì bước vừa sửa thường "im" ⇒ tự Accept, thẻ
          // cổng + thẻ cờ biến mất và quy trình nhảy sang bước kế mà user chưa thấy bản sửa.
          if (note && (action === "revision" || action === "regenerate") && !isPhaseUnit(stepId)) {
            const unit = unitOfStep(stepId);
            await runStepTurn(stepId, { message: note, standalone: false });
            phaseRef.current = unit;
            return "ok";
          }
          await runPhaseTurn(unitOfStep(stepId) ?? stepId, note ? { message: note } : {});
          return "ok";
        }
        // Tài liệu vừa đổi ở bước khác: tải lại Spine rồi để user bấm lại — không tự ghi đè (BUG-06)
        if (err instanceof ApiClientError && err.code === "SPINE_VERSION_CONFLICT") {
          const fresh = await getSpine(projectId)
            .then((res) => res.data?.spine_version)
            .catch(() => undefined);
          onSpineChanged(fresh);
          // BE giữ nguyên thẻ cổng khi gate thất bại ⇒ dựng lại thẻ (đã có version mới) để user bấm lại đúng nút đó. Trước
          // đây khối lỗi thay thẻ, và "Thử lại" chạy lại cả bước thay vì gửi lại lệnh duyệt (E2E FAP #3).
          if (fresh !== undefined && (await restore(stepId))?.status === "gate") return "failed";
        }
        dispatch({ type: "failed", ...toFailure(err) });
        return "failed";
      }
    },
    [projectId, sessionId, getBaseVersion, onSpineChanged, onGateDone, onStoppedAfterRerun, onRevisionMessage, onRouteToChange, runStepTurn, runPhaseTurn, restore, allowPhaseRun]
  );

  /** Huỷ lượt đang chạy: BE nhả khoá và abort request tới model; FE đóng stream (BUG-05). */
  const cancel = useCallback(async () => {
    const stepId = stepRef.current ?? state.stepId;
    if (!stepId) return;
    dispatch({ type: "busy", busy: true });
    try {
      await cancelRun(projectId, stepId);
    } catch {
      // Huỷ thất bại thì khoá vẫn tự hết hạn — không chặn user
    }
    abortRef.current?.abort();
    runLockRef.current = null;
    phaseRef.current = null;
    dispatch({ type: "reset" });
  }, [projectId, state.stepId]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    runLockRef.current = null;
    phaseRef.current = null;
    dispatch({ type: "reset" });
  }, []);

  // ─── canh chừng: không có tín hiệu nào quá lâu ⇒ hỏi BE lượt còn sống không (03 §3) ───
  // Không có SSE (state dựng lại từ run-state) thì run-state là nguồn tin duy nhất: hỏi mỗi nhịp, không chờ quá
  // hạn heartbeat, và không báo "mất kết nối" — đó là cách theo dõi bình thường chứ không phải sự cố (FLF-222).
  // FLF-432: `reconnecting` vẫn là đang chờ — trước đây vào `reconnecting` là tắt luôn nhịp hỏi sau một lần
  const waiting =
    state.busy &&
    (state.status === "drafting" || state.status === "intake" || state.status === "eliciting" || state.status === "applied" || state.status === "rendering" || state.status === "reconnecting");
  const polling = state.source === "restored";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      if (!polling && (state.lastEventAt === null || Date.now() - state.lastEventAt < HEARTBEAT_TIMEOUT_MS)) return;
      if (!polling) dispatch({ type: "reconnecting" });
      // FLF-432: chạy cả giai đoạn mà chưa có `phase_progress` (đang phỏng vấn đầu giai đoạn) thì chưa biết bước ⇒ hỏi lượt đang chạy của dự án
      void (state.stepId ? getRunState(projectId, state.stepId) : getActiveRunState(projectId))
        .then((res) => {
          const run = res.data;
          if (!run) {
            dispatch({ type: "interrupted" });
            return;
          }
          if (!run.alive) {
            // Lượt chết kèm lỗi (vd DRAFT_REJECTED sau khi thử lại hết lần) ⇒ dựng lại để khối lỗi hiện nút thử lại
            if (run.status === "interrupted" || run.status === "running") dispatch({ type: "restored", state: run, at: Date.now(), me: meRef.current });
            else dispatch({ type: "interrupted" });
            if (polling) onSpineChanged();
            if (polling) transcriptChangedRef.current?.();
            return;
          }
          dispatch({ type: "restored", state: run, at: Date.now(), me: meRef.current });
          // Lượt nền đã trả lời / hỏi tiếp / tới cổng: lời AI nằm trong transcript ⇒ tải lại phiên chat
          if (polling && run.status !== "running") transcriptChangedRef.current?.();
          // Lượt nền đã ghi Spine: tải lại tài liệu/tiến độ, và giữ `spine_version` cuối cho lượt ghi kế tiếp
          if (polling && run.status === "gate") onSpineChanged(run.gate_payload?.spine_version);
          else if (polling && run.status === "interrupted") onSpineChanged();
        })
        .catch(() => dispatch({ type: "interrupted" }));
    }, WATCHDOG_TICK_MS);
    return () => clearInterval(timer);
  }, [waiting, polling, state.stepId, state.lastEventAt, projectId, onSpineChanged]);

  /** FLF-400: lối gửi đang giữ khoá — đọc đồng bộ (không chờ render), nơi gọi kiểm trước khi hiện tin tạm. */
  const locked = useCallback(
    (kind: "run" | "answer" | "gate"): boolean => (kind === "run" ? runLockRef.current !== null : kind === "answer" ? answerLockRef.current : gateLockRef.current),
    []
  );

  return { state, run, runWholePhase, answer, gate, cancel, restore, reset, locked };
}
