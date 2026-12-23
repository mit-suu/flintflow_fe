"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { applyChangesWithRebase, editAssumption, renderDiagram, renderDiagramsBatch } from "@/lib/api/spine";
import { disableScreenMockups, getProject, getScreenMockupSummary, runScreenMockups, setDocumentLanguage, setScreenTheme } from "@/lib/api/projects";
import ScreenMockupRunCard from "./_components/ScreenMockupRunCard";
import { useScreenMockupRun } from "./hooks/useScreenMockupRun";
import ScreenMockupDialog from "@/components/project/ScreenMockupDialog";
import { onProjectModeMaybeChanged, signalProjectModeMaybeChanged } from "@/lib/project-mode-signal";
import { setStepScreenNames } from "@/lib/constants/step-registry";
import { describeConversation, editUseCaseIntent } from "@/lib/use-case-intent";
import { hasPdfFile } from "@/lib/reference-upload";
import { ApiClientError } from "@/lib/api/client";
import Badge, { type BadgeTone } from "@/components/ui/Badge";
import { createBaseline, rejectBaseline, submitBaseline } from "@/lib/api/export";
import { userErrorMessage } from "@/lib/api/error-messages";
import { keepGuidance, removeGuidance, revertGuidanceRemoval } from "@/lib/api/flags";
import GuidanceUndoToast from "./_components/resolve-queue/GuidanceUndoToast";
import { friendlyError, type ErrorAction } from "@/lib/errors";
import { hookErrorText } from "@/lib/hook-errors";
import { workspaceStepLabel as stepLabel } from "./_components/phase-labels";
import { ACCEPT_USER_TEXT, REGENERATE_USER_TEXT } from "./_components/user-text";
import type { ApplyResult, GateAction, Op, PreviewResult, RunIntent, StepAnswer } from "@/types/pipeline";
import type { SrsComment } from "@/types/comment";
import { isGateApproval } from "@/lib/gate-approval";
import type { Diagram, ReviewMode } from "@/types/spine";
import { chatChangePreview } from "@/lib/chat-change-preview";
import type { Project, ScreenMockupSummary } from "@/types/project";
import type { Flag } from "@/types/flags";

import Collapse from "@/components/ui/Collapse";
import IconButton from "@/components/ui/IconButton";
import WorkspaceHeader from "./_components/WorkspaceHeader";
import WorkspaceLoading, { ToolsPanelFrame, ToolsPanelSkeleton } from "./_components/WorkspaceLoading";
import { useWorkspaceBoot } from "../workspace-boot";
import { BRIEF_DEFAULT_WIDTH, BRIEF_MIN, BRIEF_WIDTH_KEY, CHAT_DEFAULT_WIDTH, CHAT_MIN, CHAT_WIDTH_KEY, MODE1_ACTION, PANEL_DEFAULT_WIDTH, PANEL_MIN, PANEL_WIDTH_KEY, PROGRESS_OPEN_KEY, RAIL_DEFAULT_WIDTH, RAIL_MIN, RAIL_WIDTH_KEY, readSavedProgressOpen } from "./_components/workspace-layout";
import { writeWorkspaceMemory, type WorkspaceMemoryPane } from "@/lib/workspace-memory";
import WorkspaceProgressRail from "./_components/WorkspaceProgressRail";
import ChatSessionHistory from "./_components/ChatSessionHistory";
import ChatPane from "./_components/ChatPane";
import ResizeHandle from "./_components/ResizeHandle";
import DocumentPane, { sectionLabel } from "./_components/DocumentPane";
import { RefNamesContext, SectionNamesContext } from "./_components/mode1/i18n";
import { refNames } from "./_components/mode1/spine-labels";
import { sectionLabel as fptSectionLabel } from "@/lib/constants/fpt-sections";
import type { RenderedSection } from "@/types/document";
import VerificationPane from "./_components/VerificationPane";
import BriefPanel, { briefHasData } from "./_components/BriefPanel";
import ChatEditCard, { type AppliedEdit } from "./_components/ChatEditCard";
import DiffPreviewModal from "./_components/DiffPreviewModal";
import { editLockReason } from "./_components/edit-lock";
import { parseRevertIntent } from "./hooks/mode1/revert-intent";
import CreateCrPreviewModal from "./_components/mode1/CreateCrPreviewModal";
import ProjectRecordPanel from "./_components/ProjectRecordPanel";
import ProjectDocumentsButton from "./_components/ProjectDocumentsButton";
import AiSettingsMenu from "./_components/AiSettingsMenu";
import ExplanationStyleChip from "./_components/ExplanationStyleChip";
import AutoPassedChip from "./_components/AutoPassedChip";
import { patchSkipConfirmSections, setReviewMode } from "@/lib/api/review-level";
import { sectionTitleOf } from "@/lib/section-title";
import ExportPanel from "./_components/ExportPanel";
import TemplateProposalCard from "@/components/org-template/template-proposal-card";
import SaveStructureEntry from "@/components/org-template/save-structure-entry";
import TranslateDialog from "@/components/project/TranslateDialog";
import ProjectActionDialogs from "@/components/project/ProjectActionDialogs";
import { isDocumentLanguageLocked, resolvedDocumentLanguage, MODE2_SOURCE_LANGUAGE } from "@/lib/document-language";
import { languageCommandOutcome, parseLanguageCommand, type LanguageCommandOutcome } from "@/lib/document-language-command";
import { getTranslationStatus } from "@/lib/api/translations";
import { ackRunEstimate, getRunEstimate, submitGate } from "@/lib/api/pipeline";
import { estimateActionCost } from "@/lib/api/chat";
import { fetchBalance } from "@/lib/api/billing";
import { isAiErrorCode } from "@/lib/ai-error-codes";
import { useCreditGate, useSharedRequest } from "./hooks/useCreditGate";
import CreditGateCard from "./_components/CreditGateCard";
import { useDocumentVersionGate } from "./hooks/useDocumentVersionGate";
import DocumentVersionCard from "@/components/project/DocumentVersionCard";
import AiErrorBanner from "./_components/AiErrorBanner";
import { DEFAULT_LOCALE, isLocale, tStep } from "@/lib/i18n";
import type { TranslationStatus } from "@/types/document";
import type { DocumentLanguage } from "@/types/project";
import LanguageCommandCard from "./_components/LanguageCommandCard";
import GateCard, { PICKABLE_FIELDS, unsettledAssumptions, type AssumptionDecision, type BlockingFlag, type GateNewFlag } from "./_components/GateCard";
import { isFlagInGateScope } from "./_components/gate-helpers";
import { gateEditRoute } from "./_components/gate-edit-route";
import { formFactorList } from "./_components/brief-labels";
import ElicitPanel, { splitQuestions } from "./_components/ElicitPanel";
import ChatBubble, { knowledgeShapeOf } from "./_components/ChatBubble";
import StepProgress from "./_components/StepProgress";
import ReferenceReadingLine from "./_components/ReferenceReadingLine";
import { useReferenceReading } from "./hooks/useReferenceReading";
import { AiWaitLine } from "@/components/ui/ai-activity";
import ChatOpening from "./_components/ChatOpening";
import RunPill from "./_components/RunPill";
import { recordStepStat } from "@/lib/step-stats";
import CrPrefillCard from "./_components/mode1/CrPrefillCard";
import Mode1CrThread, { CrAskPanel, CrThreadHeader, needsOwnCard } from "./_components/mode1/Mode1CrThread";
import { crAskHasOptions } from "./_components/mode1/ClarifyPanel";
import { ComposerChips, useFlagChip } from "./_components/mode1/composer-chips";
import { useLocShortName } from "./_components/mode1/LocationDisplay";
import CrDocumentDiffView, { crProposalsKey, type CrDocFocus } from "./_components/mode1/CrDocumentDiffView";
import { prefetchCrDocumentDiff } from "./hooks/mode1/useCrDocumentDiff";
import { CrDocumentFigureContext, CrDocumentHoverContext, CrDocumentViewContext } from "./_components/mode1/cr-document-view-context";
import { usePendingSections } from "./hooks/mode1/usePendingSections";
import { usePendingQueue } from "./hooks/usePendingQueue";
import ResolveQueueDock from "./_components/resolve-queue/ResolveQueueDock";
import NoticeTray from "./_components/NoticeTray";
import { useResolveQueue } from "./_components/resolve-queue/useResolveQueue";
import { isFailing, useCrChat } from "./hooks/mode1/useCrChat";
import Mode1WorkspaceTools from "./_components/mode1/Mode1WorkspaceTools";
import type { FlagsFocus } from "./_components/mode1/Mode1FlagsPanel";
import Mode1VersionsMenu from "./_components/mode1/Mode1VersionsMenu";
import { packageStatusView } from "./_components/mode1/review-package-status";
import { useReviewPackage } from "./hooks/mode1/useReviewPackage";
import Mode1Popup from "./_components/mode1/Mode1Popup";
import TemplateUpdateBanner from "./_components/template-migration/TemplateUpdateBanner";
import TemplateChangeEntry from "./_components/template-migration/TemplateChangeEntry";
import { templateMigrationHref } from "./_components/template-migration/href";
import { takeAppliedNotice } from "./_components/template-migration/applied-notice";
import { useTemplateChangeAvailability } from "./_components/template-migration/useTemplateChangeAvailability";
import { crListHref, gapReportHref, readChatCrDraft, reuploadHref, type ChatCrDraft } from "./_components/mode1/prefill";
import { IMPORT_DONE_STATUSES } from "./_components/mode1/labels";
import { setPendingReupload } from "./_components/mode1/pending-reupload";
import SrsAttachmentChip from "./_components/mode1/srs-attachment-chip";
import StructureChangeNotice from "./_components/mode1/structure-change-notice";
import { isFlow2OpeningStep, startsFromFile } from "./_components/flow2-start";
import LayoutPreviewCard from "./_components/mode1/layout-preview-card";
import ImportWorkspace from "./_components/import/import-workspace";
import ReferenceUploadsNote from "./_components/import/reference-uploads-note";
import { clearImportPending } from "@/lib/import-pending";
import { fetchOrganization } from "@/lib/api/orgs";
import { getActiveOrgId } from "@/lib/api/token-store";
import { useWorkspace, type WorkspaceNotice } from "./hooks/useWorkspace";
import { useResizableWidth } from "./hooks/useResizableWidth";
import { useChanges } from "./hooks/useChanges";
import { isRedrawable, issueCounts, readableMessage, type RedrawReport } from "./_components/flag-rules";
import { canShowContinueCard } from "./_components/continue-card";
import { canShowRerunCard } from "./_components/rerun-card";
import { contentChangeCount } from "./_components/change-count";
import { isFlagWaivable, isOpenFlag } from "@/types/flags";
import { listFlags } from "@/lib/api/flags";
import { useSpine } from "./hooks/useSpine";
import { useProgress } from "./hooks/useProgress";
import { useFollowRunningElsewhere } from "./hooks/useFollowRunningElsewhere";
import { isPhaseUnit, unitOfStep, useStepRunner } from "./hooks/useStepRunner";
import { RunOnce } from "./_components/RunOnce";
import { useFlags } from "./hooks/useFlags";
import { useDocument } from "./hooks/useDocument";
import { useDocumentFollow } from "./hooks/useDocumentFollow";
import { useProjectEvents } from "./hooks/useProjectEvents";
import { useLiveActivity } from "./hooks/useLiveActivity";
import WorkspaceNotificationBell from "./_components/WorkspaceNotificationBell";
import { isNotifiableWrite, liveWriteText, type LiveWriteTranslator } from "./_components/live-write-text";
import { emitNotificationsChanged } from "@/lib/api/notifications";
import type { ProjectStreamEvent, SpineWrittenEvent } from "@/types/project-events";
import { useComments } from "./hooks/useComments";
import CommentsPanel from "./_components/CommentsPanel";
import type { CommentDraft, CommentResolutionInput, PendingCommentAnchor } from "@/types/comment";
import { useTurnNotice } from "./hooks/useTurnNotice";
import DocsAssistantPanel from "./_components/google-docs/DocsAssistantPanel";
import { isDocsAssistantEnabled } from "@/lib/google-auth";
import { useSources } from "./hooks/useSources";
import { useChangeTurns } from "./hooks/useChangeTurns";
import OutOfCreditHost from "@/components/credits/out-of-credit-dialog";
import { reportCreditBlock, toCreditBlock } from "@/lib/credit-block";
import { sourcesByPath } from "./_components/SourceChip";
import { ReferenceViewerProvider } from "./_components/reference-viewer/ReferenceViewerProvider";
import type { ReviewOptionKey } from "./_components/review-proposal";
import { showFigureInDocument, showFlagInDocument, showSectionInDocument } from "./_components/scroll-to-section";
import { getFlagRelated } from "@/lib/api/change-requests";

/** Bề rộng cửa sổ — để biết có đủ chỗ cho rail tiến độ + chat + tài liệu + panel phải cùng lúc không. */
const subscribeViewport = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};
const viewportWidth = () => window.innerWidth;

/** Viền nổi bật của section vừa đổi (DocumentPane) tắt sau một nhịp — khớp chú thích UI. */
/** Sơ đồ vẽ chung một lượt khi cùng kind + owner (`screen_flow` nhiều phần, hai cờ cùng một hình). */
const diagramKey = (d: Pick<Diagram, "kind" | "owner_id">): string => `${d.kind}:${d.owner_id ?? ""}`;
/** Toast tự tắt sau khoảng này — trước đây nó ở mãi và che nút Gửi của ô chat. */
const TOAST_MS = 5000;
const NO_TURN_FOCUS = { turnId: null, sinceImport: false, sections: [] as readonly string[] };
/** Nút "Vẽ lại sơ đồ" dưới hình của mỗi mục trong DocumentPane — tạm ẩn; đổi thành `true` để hiện lại. */
const REDRAW_SECTION_ENABLED = false;
/** Tin AI của lượt hỏi trong lịch sử là `{reply, questions}` (BE ghi kèm câu hỏi) hoặc chữ thường — lấy phần lời đáp. */
/**
 * Lệnh đổi ngôn ngữ tài liệu vừa bị chặn trước khi gửi (FLF-265 §3.7) — thẻ trong chat giữ câu gốc và đường gửi ban đầu
 * (ô chat thường hay chip "Sửa tài liệu") để "Gửi như tin nhắn" đi đúng đường cũ, không đổi gì.
 */
interface LanguageCommandState {
  id: number;
  kind: Exclude<LanguageCommandOutcome, "send">;
  text: string;
  target: DocumentLanguage;
  via: "chat" | "edit";
  intent?: RunIntent;
  /** `same`: ước tính dịch của ngôn ngữ hiện tại (đọc sau khi thẻ hiện) — còn mục thiếu thì mời dịch nốt. */
  status: TranslationStatus | null;
  busy: boolean;
  error: string | null;
}

/** Cổng chốt nêu tối đa chừng này cờ mới — nhiều hơn thì user xem tiếp ở panel Kiểm tra. */
const MAX_GATE_FLAGS = 3;

/**
 * Lời đáp của lượt hỏi, lấy từ tin AI trong transcript. `null` ⇒ tin này KHÔNG phải lời đáp của lượt hỏi.
 *
 * Tin tri thức (FLF-279) cũng mang `reply: string`, nên phải loại nó ra: nhận lầm thì tin tri thức bị
 * gộp vào bong bóng câu hỏi của bước và bị `hideTrailingAiMessage` cắt khỏi khung chat — user trả 2
 * credit rồi không thấy gì.
 */
export const replyOfAsk = (content: string): string | null => {
  try {
    const data: unknown = JSON.parse(content);
    if (data && typeof data === "object") {
      if (knowledgeShapeOf(data)) return null;
      if (typeof (data as { reply?: unknown }).reply === "string") return (data as { reply: string }).reply;
    }
  } catch {
    // chữ thường
  }
  return content;
};
/** Cổng chốt trên màn hình đã cũ (BE đưa bước về chờ chạy sau reload/resume) — chữ user đã trả về ô chat. */

const DOC_MIN = 320;
/**
 * Bề rộng pane tài liệu còn **đọc được**, khác `DOC_MIN` là mức tối thiểu kỹ thuật. Dưới mức này header
 * của nó (tên · version · DRAFT · chip vấn đề · Làm mới) hết chỗ và các nhãn chồng lên nhau, nên khi cần
 * nhường chỗ cho panel phải thì ẩn rail tiến độ trước chứ không ép pane xuống `DOC_MIN`.
 *
 * Trần khi **kéo tay** cũng tính theo mức này: user không kéo được tới vùng mà chính bố cục tự động đã
 * tránh. `DOC_MIN` chỉ còn là van an toàn lúc mở panel mà màn hình thật sự không đủ chỗ.
 */
const DOC_COMFORT = 460;
/** Panel phải — mỗi lúc chỉ mở một; mở từ chip trạng thái của tài liệu hoặc nút "Công cụ" trên header. */
type WorkspacePanel = "verification" | "tools" | "comments";




/**
 * Rẽ nhánh theo `project.mode`: mode 2 (`fpt`) ⇒ workspace pipeline. Mode 1 (`import`, upload SRS có sẵn) v2
 * (FLF-185): chưa import xong ⇒ màn đọc khung / tiến trình trong layout workspace (`ImportWorkspace`); import xong ⇒ **cùng workspace** (step theo template người dùng,
 * sửa qua chat tới baseline v1) + công cụ mode 1. Không đọc được project ⇒ workspace mode 2 tự xử lý lỗi/đăng nhập.
 */
/** Trần thời gian cho một lượt vẽ lại cả lô sơ đồ (BE vẽ tuần tự, mỗi hình vài giây). Quá trần ⇒ nhả nút, báo tải lại. */
const REDRAW_TIMEOUT_MS = 5 * 60 * 1000;

export default function WorkspacePage() {
  const projectId = useParams()?.id as string;
  const router = useRouter();
  const t = useTranslations("workspace.page");
  const [project, setProject] = useState<Pick<Project, "mode" | "import_state" | "converted_from"> | null>(null);
  // FLF-318: duyệt baseline / lỗi chỉ mode 1 có ⇒ đọc lại project (dự án tạo SRS vừa chuyển sang mode 1)
  const [reloadKey, setReloadKey] = useState(0);
  const [convertedNotice, setConvertedNotice] = useState<string | null>(null);
  useEffect(() => onProjectModeMaybeChanged(() => setReloadKey((k) => k + 1)), []);
  const reloadProject = useCallback(() => setReloadKey((k) => k + 1), []);

  useEffect(() => {
    let cancelled = false;
    getProject(projectId)
      .then((res) => {
        if (cancelled) return;
        const next = res.data ?? { mode: "fpt" as const, import_state: null };
        setProject((prev) => {
          if (prev && prev.mode !== "import" && next.mode === "import" && next.converted_from === "fpt") setConvertedNotice(t("convertedNotice"));
          return next;
        });
      })
      // Lần đọc lại lỗi giữ nguyên project đang có; lần đầu lỗi ⇒ workspace mode 2 tự xử lý lỗi/đăng nhập
      .catch(() => !cancelled && setProject((prev) => prev ?? { mode: "fpt", import_state: null }));
    return () => {
      cancelled = true;
    };
  }, [projectId, reloadKey]);

  // UC-47: Viewer không vào workspace (Spine, cờ, CR là dữ liệu làm việc — BE trả 403) ⇒ sang trang đọc tài liệu.
  // Lỗi đọc vai trò ⇒ coi như không phải Viewer (BE vẫn chặn).
  const [isViewer, setIsViewer] = useState<boolean | null>(null);
  useEffect(() => {
    let cancelled = false;
    const orgId = getActiveOrgId();
    (orgId ? fetchOrganization(orgId).then((org) => org.role === "viewer") : Promise.resolve(false))
      .catch(() => false)
      .then((viewer) => !cancelled && setIsViewer(viewer));
    return () => {
      cancelled = true;
    };
  }, []);

  const mode1 = project?.mode === "import";
  const importDone = !!project?.import_state && IMPORT_DONE_STATUSES.includes(project.import_state);
  useEffect(() => {
    if (isViewer) router.replace(`/projects/${projectId}/view`);
  }, [isViewer, projectId, router]);

  if (project === null || isViewer !== false) return <WorkspaceLoading projectId={projectId} viewer={isViewer === true} />;
  // Chưa đọc xong file SRS ⇒ màn đọc khung / tiến trình ngay trong layout workspace (không còn trang `/import` riêng)
  if (mode1 && !importDone) return <ImportWorkspace projectId={projectId} onProjectChanged={reloadProject} />;
  // Đổi mode ⇒ dựng lại workspace từ đầu (hook của mode 2 — step, gate — không mang sang mode 1)
  return <FptWorkspace key={mode1 ? "mode1" : "fpt"} mode1={mode1} initialNotice={mode1 ? convertedNotice : null} />;
}



/**
 * Workspace pipeline — mode 2 (template FPT) và mode 1 sau import (`mode1`). Mode 1 v3 (bám BPMN Flow 1 ⇒ 3.1): không
 * chạy step / gate / ký v1 / waive, không ghi Spine thẳng — chỉ xem tài liệu, chat, panel "Sửa tài liệu có xem trước"
 * (⇒ tạo CR), cờ + change request + version & release.
 */
function FptWorkspace({ mode1 = false, initialNotice = null }: { mode1?: boolean; initialNotice?: string | null }) {
  const params = useParams();
  const projectId = params?.id as string;
  const router = useRouter();

  // Đã vào workspace soạn / sửa ⇒ không còn ở màn đọc file
  useEffect(() => clearImportPending(projectId), [projectId]);  // Câu FE gửi thay user cũng theo ngôn ngữ giao diện: BE lấy ngôn ngữ trả lời từ câu đó (FLF-260)
  const t = useTranslations("workspace");
  const tHook = useTranslations("workspace.hookErrors");
  const tLanguage = useTranslations("common.documentLanguage");
  const tTemplate = useTranslations("mode1.templateMigration.entry");
  const tCard = useTranslations("app.projectCard");
  const tPackage = useTranslations("mode1.reviewPackage");
  const tCrChat = useTranslations("mode1.crChat");
  const locale = useLocale();
  /** Lỗi hook lưu mã `@key` khi BE không kèm câu (`lib/hook-errors.ts`) — dịch lúc render. */
  const hookError = (error: string | null) => (error ? hookErrorText(error, tHook) : null);

  // FLF-332: cổng cứng credit — thẻ xác nhận treo trong khung chat, người dùng bấm Chạy mới gọi AI
  const creditGate = useCreditGate();
  const { confirm: confirmCredits } = creditGate;
  const confirmAttachments = useCallback(
    async (files: File[]) => {
      const [cost, balance] = await Promise.all([
        estimateActionCost("summarize_document").then((r) => r.data?.cost ?? null).catch(() => null),
        fetchBalance().then((r) => r.available ?? null).catch(() => null),
      ]);
      // Không ước tính được (mạng, quyền) thì không chặn — BE vẫn giữ credit từng lượt như cũ
      if (cost === null) return true;
      const total = cost * files.length;
      return confirmCredits({
        title: t("creditGate.attachmentsTitle", { count: files.length }),
        lines: files.map((f) => ({ label: f.name, credits: cost })),
        total,
        available: balance,
        // FLF-449 (AC-21.2): PDF cảnh báo trước khi tải - bảng nhiều cột / bản scan
        notes: hasPdfFile(files) ? [t("creditGate.pdfNote")] : undefined,
      });
    },
    [confirmCredits, t]
  );
  // FLF-398: tệp đính kèm có vẻ là bản mới của tài liệu đã có ⇒ thẻ hỏi Thay bản cũ / Giữ cả hai trong khung chat
  const versionGate = useDocumentVersionGate();
  const ws = useWorkspace(projectId, { attachmentOnlyText: t("session.attachmentOnly"), confirmAttachments, chooseDocumentVersion: versionGate.choose });
  /** Mode 1 v3 phase 8: change request chạy trong khung chat bên trái. */
  // `onSpineChanged` khai báo phía dưới (cần hook Spine) ⇒ ref giữ bản mới nhất cho callback của chat CR
  const onSpineChangedRef = useRef<(spineVersion?: number) => void>(() => undefined);
  // CR vừa ghi bản nháp (1.1, 1.2…) ⇒ khung phải tải lại tài liệu, version và gói thay đổi
  const crChat = useCrChat(
    projectId,
    mode1,
    (crId, flagIds) => {
      onSpineChangedRef.current();
      // FLF-445: CR tạo từ nhóm cờ đã ghi ⇒ báo trong chat còn mấy cờ của nhóm chưa xong (chúng quay lại hàng việc chờ quyết)
      if (flagIds.length === 0) return;
      void listFlags(projectId)
        .then((res) => {
          const left = (res.data ?? []).filter((f) => flagIds.includes(f.id) && isOpenFlag(f)).length;
          ws.appendLocalMessage(t("resolveQueue.mode1.writtenLine", { crId, count: left }), null, "ai");
        })
        .catch(() => undefined);
    },
    ws.user?.id ?? null
  );
  // FLF-495: chế độ "Xem CR trên tài liệu" - pane tài liệu tô đề xuất của CR đang mở; `focus` = chỗ vừa bấm trong khung chat
  const [crDocView, setCrDocView] = useState<{ crId: string; focus: CrDocFocus | null } | null>(null);
  const crDocNonce = useRef(0);
  const openCrId = crChat.detail?.change_request.cr_id ?? null;
  /** Đề xuất đang được rê chuột trong khung chat ⇒ pane tài liệu giữ viền tím ở chỗ đó. */
  const [crHoverLoc, setCrHoverLoc] = useState<string | null>(null);
  const viewCrOnDocument = useCallback(
    (locationId: string | null) => {
      if (!openCrId) return;
      crDocNonce.current += 1;
      const nonce = crDocNonce.current;
      setCrDocView({ crId: openCrId, focus: locationId ? { locationId, nonce } : null });
    },
    [openCrId],
  );
  /** Hình gốc AI giữ nguyên: thoát chế độ xem CR (nếu đang bật) để pane hiện tài liệu thường, rồi cuộn tới hình. */
  const showCrFigure = useCallback((sectionId: string, captions: readonly string[]) => {
    setCrDocView(null);
    // Chờ pane tài liệu thường vẽ lại thay cho khung xem CR (hai khung hình: commit + layout)
    requestAnimationFrame(() => requestAnimationFrame(() => showFigureInDocument(sectionId, captions)));
  }, []);
  // CR đóng / đổi ⇒ thoát chế độ xem (không để tô đề xuất của CR cũ lên tài liệu)
  useEffect(() => {
    setCrDocView(null);
  }, [openCrId]);
  // Đề xuất vừa viết xong ⇒ tự mở khung xem trên tài liệu, một lần cho mỗi lượt đề xuất (lệnh sửa gộp thêm = lượt mới).
  // Nhớ trong sessionStorage: tải lại trang, quay lại CR, hay đã bấm Thoát thì không tự mở nữa - mở lại bằng nút trong chat.
  const crDetail = crChat.detail;
  const crAutoOpenKey = (() => {
    if (!mode1 || !crDetail) return null;
    const c = crDetail.change_request;
    const drafting = crDetail.locations.some((l) => !l.manual && l.conclusion === null);
    const hasProposal = crDetail.locations.some((l) => l.conclusion === "edit" && !!l.proposal);
    return c.status === "proposing" && !c.paused && !drafting && hasProposal ? `ff-cr-docview:${projectId}:${c.cr_id}:${c.amendments.length}` : null;
  })();
  useEffect(() => {
    if (!crAutoOpenKey || sessionStorage.getItem(crAutoOpenKey)) return;
    sessionStorage.setItem(crAutoOpenKey, "1");
    viewCrOnDocument(null);
  }, [crAutoOpenKey, viewCrOnDocument]);
  // E2E 24/11 #3: "Mở trong khung chat" ở trang một CR ⇒ `?openCr=CR-007` ⇒ khung chat mở đúng CR đó (nếu là CR đang mở của mình)
  // Theo dõi query (không chỉ lúc mount): Link trong cùng route không mount lại trang.
  const { reloadOpen } = crChat;
  const openCrParams = useSearchParams();
  const wantedCr = openCrParams?.get("openCr") ?? null;
  useEffect(() => {
    if (!wantedCr) return;
    reloadOpen(wantedCr);
    const url = new URL(window.location.href);
    url.searchParams.delete("openCr");
    router.replace(`${url.pathname}${url.search}`, { scroll: false });
  }, [wantedCr, reloadOpen, router]);
  // FLF-411 U2-4: dự án mode 1 (import) không có step ⇒ BE từ chối `POST /resume` (409); chỉ đọc Spine, không gọi resume
  const spineState = useSpine(projectId, ws.ready, ws.canEdit && !mode1);
  const { progress, steps, reload: reloadProgress } = useProgress(projectId, spineState.version);
  // Nguồn duy nhất cho cờ mở — trước đây `VerificationPane` tự gọi `useFlags` nội bộ và
  // `DocumentPane` không nhận `flags` nên nút "xem tại step" chết; nâng lên đây, truyền xuống cả hai.
  const {
    flags,
    loading: flagsLoading,
    error: flagsError,
    busy: flagsBusy,
    waive: waiveFlagFn,
    keep: keepFlagFn,
    recompute: recomputeFlagsFn,
  } = useFlags(projectId, spineState.version);
  // Góp ý ghim vào nội dung (UC-49) — nguồn duy nhất cho cả `DocumentPane` (chấm số) lẫn panel, như `useFlags`
  const comments = useComments(projectId, spineState.version);
  // FLF-443: nguồn tài liệu tải một lần cho chip "Nguồn" (tài liệu + Hồ sơ). Viewer không đọc được nguồn (403) ⇒ không tải
  const requirementSources = useSources(projectId, ws.ready && ws.canEdit ? spineState.version : null);
  const sourceMap = useMemo(() => sourcesByPath(requirementSources.sources), [requirementSources.sources]);
  // UC-93: trước baseline đầu tiên Lead / Analyst xem lượt thay đổi; chọn lượt ⇒ tài liệu tô các mục của lượt đó
  const draftChangesEnabled = ws.ready && ws.canEdit && spineState.spine !== null && spineState.spine.baselines.length === 0;
  // Chỉ tải khi tab Lịch sử đang mở: mỗi lần tài liệu đổi là một lượt đọc cả nhật ký thay đổi
  const [draftChangesOpen, setDraftChangesOpen] = useState(false);
  const changeTurnsActive = draftChangesEnabled && draftChangesOpen;
  const changeTurns = useChangeTurns(projectId, changeTurnsActive ? spineState.version : null, changeTurnsActive);
  const [turnFocus, setTurnFocus] = useState<{ turnId: string | null; sinceImport: boolean; sections: readonly string[] }>(NO_TURN_FOCUS);
  const selectTurn = useCallback((turnId: string | null, sections: readonly string[]) => setTurnFocus({ turnId, sinceImport: false, sections }), []);
  const toggleSinceImport = useCallback((on: boolean, sections: readonly string[]) => setTurnFocus(on ? { turnId: null, sinceImport: true, sections } : NO_TURN_FOCUS), []);

  // Panel phải: mỗi lúc một (rail icon). Mode 1 mở sẵn cột cờ & version.
  const [rightPanel, setRightPanel] = useState<WorkspacePanel | null>(mode1 ? "tools" : null);
  const togglePanel = (panel: WorkspacePanel) => setRightPanel((current) => (current === panel ? null : panel));
  /** Tên mục (`§2.2.2 Actors`) theo `section_id` — từ tài liệu đang hiển thị, để panel kiểm tra khỏi hiện mã nội bộ. */
  const [sectionLabels, setSectionLabels] = useState<ReadonlyMap<string, string>>(new Map());
  /** Tên mục cho nhãn của panel mode 1 (cờ, CR, gap report): như nhãn mục của tài liệu, bỏ ký hiệu "§". */
  const panelSectionNames = useMemo<ReadonlyMap<string, string>>(
    () => new Map([...sectionLabels].map(([id, label]) => [id, label.replace(/^§/, "")])),
    [sectionLabels]
  );
  /** Chưa có trong tài liệu đang hiển thị (vừa đổi mẫu, chưa đọc lại) ⇒ tên theo danh mục mục, không bao giờ mã thô. */
  const panelSectionName = (id: string): string => panelSectionNames.get(id) ?? fptSectionLabel(id, isLocale(locale) ? locale : DEFAULT_LOCALE);
  const handleSectionsLoaded = useCallback(
    (sections: readonly RenderedSection[]) => setSectionLabels(new Map(sections.map((section) => [section.id, sectionLabel(section)]))),
    []
  );
  /** Panel kiểm tra đang lọc theo một mục (bấm chấm số trên tài liệu). */
  const [issueSectionId, setIssueSectionId] = useState<string | null>(null);
  const openIssues = (sectionId: string | null = null) => {
    setIssueSectionId(sectionId);
    setRightPanel("verification");
  };
  const showSection = showSectionInDocument;
  // Panel đang vẽ: giữ panel cuối trong lúc chạy hiệu ứng đóng (rightPanel đã về null)
  const [shownPanel, setShownPanel] = useState<WorkspacePanel | null>(rightPanel);
  if (rightPanel && rightPanel !== shownPanel) setShownPanel(rightPanel);
  const [progressOpen, setProgressOpen] = useState<boolean>(readSavedProgressOpen);
  // Màn hẹp + đang mở panel phải ⇒ tạm ẩn rail tiến độ để tài liệu và panel nằm cạnh nhau, không bị ép/cắt.
  // Chỉ là hiển thị: lựa chọn đã lưu (`progressOpen`) giữ nguyên, đóng panel là rail về lại.
  const mainRef = useRef<HTMLElement>(null);
  const mainWidth = () => mainRef.current?.getBoundingClientRect().width ?? 0;
  const rail = useResizableWidth({
    storageKey: RAIL_WIDTH_KEY,
    defaultWidth: RAIL_DEFAULT_WIDTH,
    min: RAIL_MIN,
    max: () => 440,
    measure: (x) => {
      const el = document.getElementById("workspace-progress");
      return el ? x - el.getBoundingClientRect().left : null;
    },
  });
  const panel = useResizableWidth({
    storageKey: PANEL_WIDTH_KEY,
    defaultWidth: PANEL_DEFAULT_WIDTH,
    min: PANEL_MIN,
    // Chừa chỗ cho chat + pane tài liệu ở bề rộng còn ĐỌC ĐƯỢC, không phải mức tối thiểu kỹ thuật:
    // kéo tay cũng phải tôn trọng đúng ngưỡng mà bố cục tự động đã dùng để quyết định ẩn rail.
    max: () => Math.min(640, mainWidth() - CHAT_MIN - DOC_COMFORT),
    measure: (x) => {
      const el = document.getElementById("workspace-right-panel");
      return el ? el.getBoundingClientRect().right - x : null;
    },
  });
  // Pha Brief: chat co giãn, cột tóm tắt cố định ⇒ tay kéo đổi cỡ CỘT TÓM TẮT, đo từ mép phải của nó
  const brief = useResizableWidth({
    storageKey: BRIEF_WIDTH_KEY,
    defaultWidth: BRIEF_DEFAULT_WIDTH,
    min: BRIEF_MIN,
    max: () => Math.min(620, mainWidth() - CHAT_MIN),
    measure: (x) => {
      const el = document.getElementById("workspace-brief-panel");
      return el ? el.getBoundingClientRect().right - x : null;
    },
  });
  const viewport = useSyncExternalStore(subscribeViewport, viewportWidth, () => Number.POSITIVE_INFINITY);
  /**
   * Mở panel phải mà thiếu chỗ ⇒ **ẩn rail tiến độ trước**, chưa co pane nội dung vội.
   *
   * Thứ tự hi sinh này có lý do: rail bật lại bằng một nút và không mất thông tin nào, còn pane tài liệu
   * co quá thì header của nó (tên · version · DRAFT · chip vấn đề · Làm mới) không đủ chỗ và chữ chồng
   * lên nhau. Nên tính chỗ cho rail theo bề rộng **đủ đọc** của pane giữa (`DOC_COMFORT`), không phải
   * bề rộng tối thiểu kỹ thuật.
   */
  const narrow = rightPanel !== null && viewport - panel.width - CHAT_MIN - DOC_COMFORT < rail.width;
  const railShown = progressOpen && !(narrow && rightPanel !== null);
  const toggleProgress = () => {
    // Rail đang bị tạm ẩn vì panel ⇒ "Hiện tiến độ" = đóng panel, không lật lựa chọn đã lưu
    if (progressOpen && !railShown) {
      setRightPanel(null);
      return;
    }
    const next = !progressOpen;
    setProgressOpen(next);
    try {
      localStorage.setItem(PROGRESS_OPEN_KEY, next ? "1" : "0");
    } catch {}
  };
  // Phóng to tài liệu: khung tài liệu chiếm cả màn (ẩn header, rail tiến độ, khung chat); bật/tắt bằng nút ở header
  // tài liệu hoặc Esc. Panel phải (comment, kiểm tra) vẫn mở được để review khi đang phóng to.
  const [focusMode, setFocusMode] = useState(false);
  useEffect(() => {
    if (!focusMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) setFocusMode(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focusMode]);
  const [exportOpen, setExportOpen] = useState(false);
  const [docsAssistantOpen, setDocsAssistantOpen] = useState(false);
  /**
   * Hộp "Dịch tài liệu" (FLF-265): mở từ cảnh báo "N mục chưa dịch" trên tài liệu; lệnh chat "dịch sang tiếng …" (§3.7)
   * cũng mở bằng chính state này. Mode 1 không dịch (D3).
   */
  const [translateOpen, setTranslateOpen] = useState(false);
  /** Ước tính đã đọc sẵn (lệnh chat vừa đổi ngôn ngữ / thẻ "Dịch N mục còn thiếu") ⇒ hộp dịch khỏi đọc lại lần đầu. */
  const [translateStatus, setTranslateStatus] = useState<TranslationStatus | undefined>(undefined);
  /** FLF-334 B: hộp dịch mở từ lần tải theo ngôn ngữ khác — dịch sang ngôn ngữ đó, không phải ngôn ngữ tài liệu. */
  const [translateLocale, setTranslateLocale] = useState<DocumentLanguage | undefined>(undefined);
  /** …và đích snapshot của lần tải đó (`baselineId` mode 2 / `version` mode 1) — hộp dịch đếm / dịch đúng snapshot ấy. */
  const [translateTarget, setTranslateTarget] = useState<{ baselineId?: string; version?: string } | undefined>(undefined);
  /** Thẻ lệnh đổi ngôn ngữ tài liệu trong chat (§3.7); `languageCommandSeq` bỏ kết quả về trễ của thẻ đã thay. */
  const [languageCommand, setLanguageCommand] = useState<LanguageCommandState | null>(null);
  const languageCommandSeq = useRef(0);
  /**
   * Bước đang xem, kèm số lần chọn. Chọn lại đúng bước đang xem là thao tác có nghĩa ("cho tôi xem lại
   * kết quả"), nhưng nếu chỉ giữ id thì state không đổi và React bỏ qua — user bấm mà màn hình đứng im.
   * `nonce` tăng mỗi lần chọn để phần cuộn-và-nháy bên dưới chạy lại kể cả khi id không đổi.
   */
  const [selection, setSelection] = useState<{ id: string | null; nonce: number }>({ id: null, nonce: 0 });
  const selectedStepId = selection.id;
  const setSelectedStepId = useCallback((id: string | null) => setSelection((s) => ({ id, nonce: s.nonce + 1 })), []);
  /**
   * Kết quả của mục vừa chọn nằm trong khung chat, mà khung chat có thể đang cuộn ở chỗ khác — và chọn lại
   * mục cũ thì chẳng có gì đổi để user nhận ra. Mỗi lần chọn: cuộn tới thẻ rồi nháy viền một lượt. Gắn/gỡ
   * class thẳng trên DOM thay vì qua state để khỏi set state trong effect.
   */
  const staleCardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = staleCardRef.current;
    if (!el || selection.nonce === 0) return;
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    el.classList.remove("ff-flash");
    void el.offsetWidth; // ép trình duyệt tính lại, nếu không animation cũ không chạy lại
    el.classList.add("ff-flash");
  }, [selection.nonce]);
  /**
   * Ý định sửa một lần, do nút sửa rõ ràng đặt ("Sửa mục này", sửa theo góp ý / cờ, gợi ý lỗi "sửa bằng lệnh"): tin gửi kế tiếp đi
   * đường lệnh sửa rồi tự tắt. Không còn nút bật / tắt chế độ sửa trên ô chat - tin gõ thường do BE / luật phân loại hỏi hay sửa.
   */
  const [editMode, setEditMode] = useState(false);
  /**
   * Chip "Hỏi kiến thức BA" (FLF-279): bật ⇒ câu gửi đi là câu hỏi tri thức (`knowledge: true`), trả lời
   * có trích dẫn. Loại trừ với `editMode` — hai chế độ đi hai đường gửi khác nhau, trộn vào một biến là
   * mở đường cho lỗi gửi lầm.
   */
  const [knowledgeMode, setKnowledgeMode] = useState(false);
  const [savingChange, setSavingChange] = useState(false);
  /** Lỗi của lượt ghi op thuần (panel Tên riêng, hàng đợi màn, quyết định giả định) — nói bằng tiếng Việt. */
  const [saveError, setSaveError] = useState<string | null>(null);
  /** Thông báo ngắn sau một việc đã xong ("Đã áp dụng 3 thay đổi") — BUG-27. */
  const [toast, setToast] = useState<string | null>(initialNotice);
  /** Lần Xoá đoạn này vừa xong (cờ đoạn nghi chữ hướng dẫn) ⇒ toast Hoàn tác vài giây. */
  const [guidanceUndo, setGuidanceUndo] = useState<{ recordId: string; busy: boolean } | null>(null);
  const closeGuidanceUndo = useCallback(() => setGuidanceUndo(null), []);
  /** "Giữ nguyên, duyệt lại" đang gửi (E2E FAP #20). */
  const [keepingStep, setKeepingStep] = useState(false);
  useEffect(() => {
    if (toast === null) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);
  // Vừa áp dụng mẫu ở trang đổi mẫu ⇒ báo kết quả + mở panel Công cụ (mục thiếu cần viết, Hoàn tác lần đổi mẫu)
  useEffect(() => {
    const notice = takeAppliedNotice(projectId);
    if (notice === null) return;
    setToast(notice);
    setRightPanel("tools");
  }, [projectId]);
  /** Lớp 5: thu tiến trình thành một pill ở góc để đi làm việc khác trong lúc AI soạn. */
  const [background, setBackground] = useState(false);

  // ─── version hiện tại cho mọi lượt ghi ─────────────────────────
  // Chỉ tăng: một response GET về trễ không được kéo base_version lùi lại (gây 409 giả)
  const versionRef = useRef<number | null>(null);
  const bumpVersion = useCallback((version: number | null | undefined) => {
    if (version === null || version === undefined) return;
    if (versionRef.current === null || version > versionRef.current) versionRef.current = version;
  }, []);
  useEffect(() => bumpVersion(spineState.version), [bumpVersion, spineState.version]);
  const getBaseVersion = useCallback(() => versionRef.current, []);
  // `latestSeq` cho "Lịch sử sửa" (20 dòng gần nhất) — lấy từ `max(steps[].last_seq)` của
  // Spine hiện tại, không phải `spine_version` (seq của change và version step là hai trục khác nhau).
  const getLatestSeq = useCallback(() => {
    const currentSpine = spineState.spine;
    if (!currentSpine) return null;
    const seqs = currentSpine.steps.map((s) => s.last_seq).filter((n): n is number => typeof n === "number");
    return seqs.length ? Math.max(...seqs) : null;
  }, [spineState.spine]);

  const { reload: reloadSpine, replace: replaceSpine } = spineState;

  // Waive / Giữ nguyên ghi `flags[]` vào Spine ⇒ `spine_version` tăng, nhưng response chỉ trả cờ. Nâng `versionRef` ngay từ
  // kết quả đọc lại Spine (chỉ trông vào effect theo `spineState.version` thì lệnh ghi kế tiếp, vd Chốt baseline, chạy
  // trước effect ⇒ `base_version` cũ hơn một bậc ⇒ 409 SPINE_VERSION_CONFLICT).
  const handleFlagWaive = useCallback(
    async (flagId: string, reason: string) => {
      await waiveFlagFn(flagId, reason);
      bumpVersion(await reloadSpine());
      void reloadProgress();
    },
    [waiveFlagFn, reloadSpine, bumpVersion, reloadProgress]
  );
  /** FLF-329/528: "Giữ nguyên + lý do" ghi Spine, và cờ đỏ AI đã giữ thì hết chặn ⇒ Lead ký ngay, cần `base_version` mới. */
  const handleFlagKeep = useCallback(
    async (flagId: string, reason: string) => {
      await keepFlagFn(flagId, reason);
      bumpVersion(await reloadSpine());
      void reloadProgress();
    },
    [keepFlagFn, reloadSpine, bumpVersion, reloadProgress]
  );

  const handleFlagRecompute = useCallback(async () => {
    // Lỗi tính lại cờ đã nằm ở `flagsError` của panel; vẫn đọc lại Spine như trước
    await recomputeFlagsFn().catch(() => undefined);
    // Recompute GHI cờ ⇒ `spine_version` đổi. Không đọc lại thì lần chạy step ngay sau đó gửi phiên bản
    // cũ và ăn 409 — đúng chuỗi thao tác "tính lại cờ rồi chạy lại bước đang bị cờ chỉ tới".
    // Nâng `versionRef` ngay từ kết quả đọc: chỉ trông vào effect theo `spineState.version` thì nó chạy SAU lệnh kế tiếp
    // (Duyệt cổng gọi `/gate` ngay khi hàm này trả về) ⇒ `base_version` cũ hơn một bậc ⇒ 409 SPINE_VERSION_CONFLICT.
    bumpVersion(await reloadSpine());
    void reloadProgress();
  }, [recomputeFlagsFn, reloadProgress, reloadSpine, bumpVersion]);

  const { refreshUser } = ws;

  const [documentRefreshToken, setDocumentRefreshToken] = useState(0);
  // UC-85: Lead vừa bấm "Lưu cấu trúc thành mẫu" ⇒ thẻ đề xuất đọc lại
  const [proposalRefresh, setProposalRefresh] = useState(0);
  // FLF-265: ngôn ngữ tài liệu client đã biết. FLF-480 (ChoViet #14): dự án mode 1 chưa lưu field riêng thì dùng
  // ngôn ngữ BE đã suy (`document_language`, cùng lượt tải project — không gọi thêm BE), không rơi về "en".
  const documentLanguage = resolvedDocumentLanguage(ws.project);
  /**
   * Nguồn duy nhất của tài liệu (một lời gọi `GET /document` mỗi lượt tải): `DocumentPane` nhận qua prop, nên trang thấy được
   * lúc bản mới về để đánh dấu mục đang / vừa cập nhật. `ExportPanel` giữ instance riêng (xuất bản chốt / bản nháp).
   * Chưa `ws.ready` thì chưa tải (projectId rỗng ⇒ hook đứng yên).
   */
  const doc = useDocument(ws.ready ? projectId : "", "draft", undefined, documentRefreshToken, documentLanguage);
  // FLF-495: đề xuất đổi (Sửa lại, Bỏ, Đồng ý, AI soạn lại) hoặc tài liệu đổi ở phiên khác ⇒ tải lại phần tô đề xuất của CR
  const crDocRefreshKey = `${crProposalsKey(crChat.detail?.locations ?? [])}|${doc.meta?.spine_version ?? ""}`;
  // CR vừa có đề xuất ⇒ tải trước bản tô lên tài liệu (BE dựng vài giây), bấm vào một phần là tài liệu hiện ngay
  const crHasProposal = (crChat.detail?.locations ?? []).some((l) => l.conclusion === "edit" && !!l.proposal);
  useEffect(() => {
    if (mode1 && openCrId && crHasProposal && doc.meta) prefetchCrDocumentDiff(projectId, openCrId, crDocRefreshKey);
  }, [mode1, openCrId, crHasProposal, doc.meta, projectId, crDocRefreshKey]);
  // BF §3.2: mục đang có bản sửa chưa xác nhận của người khác (mode 1)
  // BF §3.2: sau baseline = CR chưa đóng; trước baseline = bản xem trước sửa qua chat chưa áp của người khác
  const pendingSections = usePendingSections(projectId, ws.ready, documentRefreshToken, mode1 ? "cr" : "preview");
  const { markPending: markDocumentPending, clearPending: clearDocumentPending } = doc;

  /**
   * Vẽ lại các sơ đồ bằng MỘT request cho cả lô (FLF-493 #33: trước đây mỗi cặp kind + owner một lời gọi, mà BE vẽ lại cả bộ
   * mỗi lần nên 8 cờ = 8 lượt vẽ nối tiếp), có trần thời gian, rồi tải lại tài liệu MỘT lần — ảnh trong tài liệu là PNG BE nhúng
   * lúc trả, phải đọc lại mới thấy hình mới. BE tự tính lại cờ và trả kèm; BE cũ chưa có route (404) ⇒ lùi về cách cũ nhưng gửi
   * tuần tự, từng loại một. Hết trần thời gian ⇒ nhả nút, báo "tải lại để xem kết quả" và vẫn đọc lại cờ + Spine (version tăng
   * sau mỗi lần vẽ ⇒ `base_version` phải theo kịp, nếu không lệnh sửa kế tiếp ăn 409).
   * Trả kết quả từng sơ đồ (`error` = câu tiếng người, `null` = vẽ xong) và cờ sau khi tính lại (`null` = tính lại lỗi).
   */
  const runRedraw = useCallback(
    async (diagrams: readonly Diagram[]) => {
      const targets = [...new Map(diagrams.map((d) => [diagramKey(d), d])).values()];
      // Mục có sơ đồ đang vẽ báo "đang cập nhật" ngay từ lúc bắt đầu ghi, tới khi tài liệu mới về
      markDocumentPending(targets.map((d) => d.section));
      const results = new Map<string, string | null>();
      const failAll = (message: string) => targets.forEach((d) => results.set(diagramKey(d), message));
      const errorText = (err: unknown) => {
        const code = err instanceof ApiClientError ? err.code : "UNKNOWN_ERROR";
        return friendlyError(code, err instanceof ApiClientError ? err.rawMessage : "", locale).message;
      };
      // Đo nhẹ để lượt E2E sau biết thời gian vẽ và dựng lại tài liệu (FLF-493 #33, chưa chống treo theo giả thuyết)
      const mark = (name: string) => {
        try {
          performance.mark(name);
        } catch {
          // môi trường không có Performance API
        }
      };
      mark("ff-redraw-start");
      let flagsAfter: Flag[] | null = null;
      let flagsFromBatch = false;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REDRAW_TIMEOUT_MS);
      try {
        const res = await renderDiagramsBatch(projectId, diagrams.map((d) => d.id), controller.signal);
        const skipped = new Set(res.data?.skipped ?? []);
        for (const d of targets) results.set(diagramKey(d), skipped.has(d.id) ? t("page.redrawSkipped") : null);
        if (Array.isArray(res.data?.flags)) {
          flagsAfter = res.data.flags;
          flagsFromBatch = true;
        }
      } catch (err) {
        if (controller.signal.aborted) {
          failAll(t("page.redrawTimeout"));
        } else if (err instanceof ApiClientError && err.status === 404) {
          // BE cũ chưa có route theo danh sách ⇒ từng loại một, tuần tự (không song song để khỏi chồng nhiều lượt vẽ cả bộ)
          for (const d of targets) {
            try {
              await renderDiagram(projectId, d.kind, d.owner_id);
              results.set(diagramKey(d), null);
            } catch (inner) {
              results.set(diagramKey(d), errorText(inner));
            }
          }
        } else {
          failAll(errorText(err));
        }
      } finally {
        clearTimeout(timer);
      }
      mark("ff-redraw-api-done");
      const timedOut = controller.signal.aborted;
      const drawn = timedOut || [...results.values()].some((error) => error === null);
      if (drawn) {
        if (!flagsFromBatch) flagsAfter = await recomputeFlagsFn().catch(() => null);
        bumpVersion(await reloadSpine());
        void reloadProgress();
        setDocumentRefreshToken((v) => v + 1);
        mark("ff-redraw-doc-reload-requested");
      } else {
        // Không sơ đồ nào vẽ được ⇒ không có bản mới nào về để tự xoá vùng chờ
        clearDocumentPending();
      }
      return { results, flagsAfter };
    },
    [projectId, recomputeFlagsFn, reloadSpine, reloadProgress, bumpVersion, locale, markDocumentPending, clearDocumentPending, t]
  );

  /** Vẽ lại từ nút trên tài liệu (theo mục / khung lỗi). Ném lỗi bằng câu tiếng Việt nếu có sơ đồ không vẽ được. */
  const redrawDiagrams = useCallback(
    async (diagrams: readonly Diagram[]) => {
      if (diagrams.length === 0) throw new Error(t("page.redrawNotFound"));
      const { results } = await runRedraw(diagrams);
      const failure = [...results.values()].find((error) => error !== null);
      if (failure) throw new Error(failure);
      setToast(t("toasts.redrawn"));
    },
    [runRedraw, t]
  );

  const diagramsOfSection = useCallback(
    (sectionId: string) => spineState.spine?.diagrams.filter((d) => d.section === sectionId) ?? [],
    [spineState.spine]
  );

  // ─── FLF-410: ảnh gốc màn (dự án import) ⇒ vẽ lại bằng mockup / dùng ảnh gốc ─────────
  const [mockupSummary, setMockupSummary] = useState<ScreenMockupSummary | null>(null);
  /** Màn đang mở hộp "Vẽ lại bằng mockup". */
  const [mockupScreenId, setMockupScreenId] = useState<string | null>(null);
  const loadMockupSummary = useCallback(
    () => getScreenMockupSummary(projectId).then((res) => setMockupSummary(res.data), () => undefined),
    [projectId]
  );
  useEffect(() => {
    if (mode1 && ws.ready && ws.canEdit) void loadMockupSummary();
  }, [mode1, ws.ready, ws.canEdit, loadMockupSummary]);
  /** Sau khi đổi mockup: Spine (version) + tài liệu + tóm tắt mới. */
  const afterMockupChange = useCallback(async () => {
    bumpVersion(await reloadSpine());
    setDocumentRefreshToken((v) => v + 1);
    void loadMockupSummary();
  }, [bumpVersion, reloadSpine, loadMockupSummary]);
  // Lượt vẽ chạy nền: mỗi màn xong ⇒ tải lại để màn đó hiện mockup ngay
  const mockupRun = useScreenMockupRun(projectId, mode1 && ws.ready && ws.canEdit, () => void afterMockupChange());
  const mockupNameOf = (screenId: string) => mockupSummary?.originals.find((o) => o.screen_id === screenId)?.name ?? screenId;
  const originalOfSection = (sectionId: string) => mockupSummary?.originals.find((o) => o.section_id === sectionId);
  const screenMockupOf = (sectionId: string) => {
    const original = originalOfSection(sectionId);
    if (!original) return undefined;
    return {
      enabled: mockupSummary?.screens.some((s) => s.screen_id === original.screen_id && s.enabled) ?? false,
      pending: mockupRun.run?.pending.includes(original.screen_id) ?? false,
    };
  };
  /** Thử lại các màn lỗi: một lượt mới, mỗi màn giữ kiểu đã chọn lần trước (thiếu ⇒ chuẩn). */
  const retryMockups = async (screenIds: string[]) => {
    const mode = mockupSummary?.screens.find((s) => screenIds.includes(s.screen_id))?.mode ?? "system";
    const res = await runScreenMockups(projectId, mode, "screen", screenIds);
    if (res.data) mockupRun.started(res.data);
  };
  const handleScreenMockup = async (sectionId: string, action: "redraw" | "original") => {
    const original = originalOfSection(sectionId);
    if (!original) return;
    if (action === "redraw") {
      setMockupScreenId(original.screen_id);
      return;
    }
    await disableScreenMockups(projectId, "screen", original.screen_id);
    await afterMockupChange();
  };

  /**
   * BUG-17: cờ `diagram_stale` / `render_error` có nút "Vẽ lại" — `target_id` của cờ là id sơ đồ. Cả nhóm vẽ MỘT lượt; báo cáo
   * nói sơ đồ nào không vẽ được và sơ đồ nào vẽ xong mà cờ vẫn còn (lấy từ lượt tính lại cờ, không từ `flags` cũ trong closure).
   */
  const handleRedrawDiagrams = useCallback(
    async (targets: Flag[]): Promise<RedrawReport> => {
      const byId = new Map((spineState.spine?.diagrams ?? []).map((d) => [d.id, d]));
      const diagrams = targets.flatMap((flag) => byId.get(flag.target_id ?? "") ?? []);
      const unknown = targets.filter((flag) => !byId.has(flag.target_id ?? ""));
      if (diagrams.length === 0) return { failed: targets, stillBroken: [], flagsCheckFailed: false, error: t("page.redrawNotFound") };
      const { results, flagsAfter } = await runRedraw(diagrams);
      const errorOf = (flag: Flag) => {
        const diagram = byId.get(flag.target_id ?? "");
        return diagram ? results.get(diagramKey(diagram)) ?? null : null;
      };
      const failed = [...unknown, ...targets.filter((flag) => errorOf(flag) !== null)];
      const drawnKeys = new Set([...results].filter(([, error]) => error === null).map(([key]) => key));
      const stillBroken = (flagsAfter ?? []).filter((flag) => {
        const diagram = byId.get(flag.target_id ?? "");
        return isOpenFlag(flag) && isRedrawable(flag) && diagram !== undefined && drawnKeys.has(diagramKey(diagram));
      });
      const flagsCheckFailed = drawnKeys.size > 0 && flagsAfter === null;
      if (failed.length === 0 && stillBroken.length === 0 && !flagsCheckFailed) setToast(t("toasts.redrawn"));
      return { failed, stillBroken, flagsCheckFailed, error: [...results.values()].find((error) => error !== null) ?? undefined };
    },
    [spineState.spine, runRedraw, t]
  );
  const onSpineChanged = useCallback(
    (spineVersion?: number) => {
      bumpVersion(spineVersion);
      void reloadSpine();
      void reloadProgress();
      refreshUser();
      setDocumentRefreshToken((v) => v + 1);
    },
    [bumpVersion, reloadSpine, reloadProgress, refreshUser]
  );
  useEffect(() => {
    onSpineChangedRef.current = onSpineChanged;
  }, [onSpineChanged]);

  /** Đổi mẫu / hoàn tác xong: mẫu, ngôn ngữ và `template_update` của project đổi theo — đọc lại ngoài Spine. */
  const { replaceProject } = ws;
  /** Hộp cài đặt sơ đồ đang mở (dùng lại hộp thoại của thẻ dự án). */
  const [diagramSetting, setDiagramSetting] = useState<"erdNotation" | "sequenceLevel" | "screenTheme" | null>(null);
  const handleTemplateChanged = useCallback(() => {
    onSpineChanged();
    void getProject(projectId)
      .then((res) => res.data && replaceProject(res.data))
      .catch(() => undefined);
  }, [projectId, replaceProject, onSpineChanged]);
  // Đổi mẫu mở được không và vì sao — dùng chung cho mục "Đổi mẫu" ở menu ⋯ của header và thẻ trạng thái trong panel
  // Dự án AI soạn chỉ đổi mẫu được sau baseline (cùng điều kiện `canChangeTemplate` bên dưới) ⇒ trước đó không gọi BE
  const templateAvailability = useTemplateChangeAvailability(projectId, ws.orgRole, documentRefreshToken, {
    enabled: mode1 || (spineState.spine?.baselines.length ?? 0) > 0,
    checkPackage: mode1,
  });
  // Mode 1: gói thay đổi cho pill trạng thái ở thanh đầu tài liệu
  const reviewPackage = useReviewPackage(projectId, mode1, documentRefreshToken);

  /**
   * Vòng dịch xong / dừng giữa chừng (FLF-265): chữ dịch nằm ở lớp bản dịch, Spine và `spine_version` không đổi ⇒ chỉ
   * tải lại tài liệu và số dư credit.
   */
  const handleTranslated = useCallback(() => {
    setDocumentRefreshToken((v) => v + 1);
    refreshUser();
  }, [refreshUser]);

  const rememberStat = useCallback((stepId: string | null, payload: { duration_ms?: number; credits_used?: number } | null | undefined) => {
    if (!stepId || payload?.duration_ms === undefined) return;
    recordStepStat(stepId, { duration_ms: payload.duration_ms, credits: payload.credits_used ?? 0 });
  }, []);

  /** AI đọc tài liệu tham khảo ngay trong request xác nhận credit: dòng chờ trong chat, khoá ô chat tới khi xong. */
  const { reading: referenceReading, track: trackReferenceReading } = useReferenceReading(projectId);

  /**
   * FLF-466: thẻ credit theo lần báo BE đang chờ (`ack_required`, lưu ở BE nên reload vẫn có). Không có gì chờ ⇒ `true` ngay.
   * Bấm Chạy ⇒ xác nhận với BE rồi chạy tiếp; Huỷ ⇒ `false`, không trừ credit, tiến độ giữ nguyên. Sau Approve Brief số màn
   * mới là dải ước tính (số chốt có ở bước chốt danh sách màn).
   */
  const askCreditAck = useCallback(async (): Promise<boolean> => {
    const est = await getRunEstimate(projectId)
      .then((r) => r.data)
      .catch(() => null);
    const ack = est?.ack_required;
    if (!est || !ack) return true;
    const range = est.screen_range && est.screen_range.max > 0 ? est.screen_range : null;
    // BE cũ (không có `basis`): tổng chưa gồm phần vòng màn hình ⇒ cộng thêm ở đây
    const rangeInTotal = range?.basis !== undefined;
    const min = (est.credits_min ?? est.credits_total) + (range && !rangeInTotal ? range.credits_min : 0);
    const max = (est.credits_max ?? est.credits_total) + (range && !rangeInTotal ? range.credits_max : 0);
    const unitHasRange = est.units.some((u) => u.screens);
    const lines = est.units.map((u) =>
      u.screens
        ? { label: t("creditGate.screenRangeLine", { min: u.screens.min, max: u.screens.max }), credits: u.credits_min ?? u.credits, creditsMax: u.credits_max ?? u.credits }
        : { label: t("creditGate.unitLine", { name: u.label ?? t("creditGate.unitFallback", { unit: u.unit }), steps: u.steps }), credits: u.credits },
    );
    // Dòng phần màn là một dòng như các giai đoạn khác (FLF-485 #9), không chỉ là chú thích
    if (range && !unitHasRange) lines.push({ label: t("creditGate.screenRangeLine", { min: range.min, max: range.max }), credits: range.credits_min, creditsMax: range.credits_max });
    const ok = await confirmCredits({
      title: t(`creditGate.scope.${ack.scope}`),
      lines:
        ack.scope === "reference_documents"
          ? [{ label: t("creditGate.referenceLine", { count: ack.documents ?? 0 }), credits: ack.credits }]
          : lines,
      total: min,
      totalMax: max,
      available: est.available_credits,
      notes: range || unitHasRange ? [t(range?.basis === "scale_note" ? "creditGate.screenRangeNoteScale" : "creditGate.screenRangeNote")] : undefined,
    });
    if (!ok) return false;
    try {
      // #19: ack ghi Spine và trả phiên bản mới ⇒ nâng base version trước khi chạy, tránh 409 SPINE_VERSION_CONFLICT
      const acked =
        ack.scope === "reference_documents"
          ? await trackReferenceReading(() => ackRunEstimate(projectId), (count) => setToast(t("toasts.referencesUnreadable", { count })))
          : await ackRunEstimate(projectId);
      if (acked.data?.spine_version !== undefined) onSpineChanged(acked.data.spine_version);
      return true;
    } catch (err) {
      // Hết credit đã có hộp riêng (tầng API tự báo) ⇒ không báo hai lần
      if (!(err instanceof ApiClientError && toCreditBlock(err))) {
        setToast(userErrorMessage(err, t(ack.scope === "reference_documents" ? "toasts.referencesFailed" : "toasts.creditAckFailed")));
      }
      return false;
    }
  }, [projectId, confirmCredits, trackReferenceReading, t]);
  const confirmCreditAck = useSharedRequest(askCreditAck);

  /** FLF-489: vừa duyệt xong bước chạy lại, quy trình dừng ở bước tới lượt — thẻ "Tiếp tục: <bước>" */
  const [afterRerun, setAfterRerun] = useState<{ done: string; next: string } | null>(null);

  // FLF-482: `submitEditInstruction` khai báo sau runner ⇒ đi qua ref
  const routeToChangeRef = useRef<(instruction: string) => void>(() => {});

  const runner = useStepRunner({
    projectId,
    // FLF-244: quy trình chạy ở phiên chính dù user đang xem phiên phụ (dữ liệu cũ thiếu cờ ⇒ phiên đang mở)
    sessionId: ws.pipelineSession?._id ?? (ws.isPipelineActive ? (ws.activeSession?._id ?? null) : null),
    getBaseVersion,
    onSpineChanged,
    onGateDone: (res) => setSelectedStepId(res.next_step),
    onStoppedAfterRerun: (done, next) => setAfterRerun(next ? { done, next } : null),
    myUserId: ws.user?.id ?? null,
    // Lời AI xác nhận việc vừa sửa hiện ngay như một tin của AI, trước khi bước chạy lại
    onRevisionMessage: (message, stepId) => {
      if (ws.isPipelineActive) ws.appendLocalMessage(message, stepId, "ai");
    },
    // FLF-482: BE báo lời sửa nằm ngoài mục của bước ⇒ mở Sửa tài liệu với đúng câu user (bản xem trước + Áp dụng)
    onRouteToChange: (instruction) => routeToChangeRef.current(instruction),
    // FLF-393: lượt chạy ở nền (không còn SSE) — lời AI chỉ có trong transcript ⇒ tải lại phiên đang mở để nó hiện ngay
    onTranscriptChanged: () => {
      if (ws.activeSession?._id) void ws.reloadActiveSession(ws.activeSession._id);
    },
    // FLF-466: BE quyết lần báo credit (sau Approve Brief, sau chốt danh sách màn, sau thêm màn) và lưu `ack_required`;
    // FE chỉ hiện thẻ khi BE đang chờ xác nhận, không tự suy theo ranh giới giai đoạn
    beforePhaseRun: () => confirmCreditAck(),
    onCreditAckRequired: () => confirmCreditAck(),
  });

  // Lượt chạy bước dừng vì hết credit (luồng SSE hoặc mở lại trang thấy lượt tạm dừng) ⇒ hộp hết credit, phần đã viết giữ
  // Chỉ báo lúc lỗi chuyển sang hết credit: thăm dò dựng lại cùng lượt tạm dừng không bật lại hộp người dùng vừa đóng
  const runnerError = runner.state.error;
  const lastCreditError = useRef(false);
  useEffect(() => {
    const block = toCreditBlock(runnerError, true);
    if (block && !lastCreditError.current) reportCreditBlock(block);
    lastCreditError.current = block !== null;
  }, [runnerError]);

  // Lớp 5: tới lượt user mà tab đang ẩn thì đổi tiêu đề tab (và báo, nếu user đã cho phép)
  useTurnNotice(runner.state.status === "needs_input" || runner.state.status === "gate_ready", {
    detail: runner.state.status === "needs_input" ? t("page.turnNeedsInput") : t("page.turnGateReady"),
    title: t("turnNotice.title"),
    notification: t("turnNotice.notification"),
  });

  // FLF-489: có lượt mới chạy (hoặc đang chờ) ⇒ thẻ "Tiếp tục" sau bước chạy lại hết nhiệm vụ
  useEffect(() => {
    if (runner.state.status !== "idle") setAfterRerun(null);
  }, [runner.state.status]);

  // Thời gian và credit THẬT của bước vừa xong — dùng lại làm ước lượng cho lần sau (03 §6)
  useEffect(() => {
    if (runner.state.status !== "gate_ready") return;
    rememberStat(runner.state.stepId, runner.state.gate?.payload);
  }, [runner.state.status, runner.state.stepId, runner.state.gate, rememberStat]);


  const spine = spineState.spine;
  // FLF-466: reload / mở lại trang giữa lúc BE còn chờ xác nhận credit ⇒ hiện lại thẻ (lần báo lưu ở BE), không âm thầm bỏ
  const creditAckPending = !!spine?.progress.credit_ack_required;
  const ackPromptedRef = useRef(false);
  useEffect(() => {
    if (!ws.ready || mode1 || !creditAckPending || ackPromptedRef.current) return;
    ackPromptedRef.current = true;
    void confirmCreditAck();
  }, [ws.ready, mode1, creditAckPending, confirmCreditAck]);
  // P06: nhãn bước vòng S-5 dùng tên màn ("Hàng đợi màn · Book Appointment"), nạp trước khi thành phần con dựng nhãn
  const screenNames = useMemo(() => new Map((spine?.screens ?? []).map((sc) => [sc.id, sc.name] as const)), [spine?.screens]);
  setStepScreenNames(screenNames);
  // P06: tên phần tử cho dòng so sánh giá trị (mã màn trong `flow_to` ⇒ tên màn)
  const elementNames = useMemo(() => refNames(spine), [spine]);
  const currentStep = progress?.progress.current_step ?? steps?.current_step ?? spine?.progress.current_step ?? null;

  // Reload / mất mạng giữa chừng: dựng lại đúng chỗ đang dở (BUG-07) — không chạy lại, không tốn credit.
  const { restore: restoreRunner } = runner;
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!ws.ready || restoredRef.current || currentStep === null) return;
    restoredRef.current = true;
    // `/run-state/active` bỏ qua lượt đã gián đoạn (BE restart, mất kết nối) ⇒ hỏi thêm run-state của bước hiện tại để
    // còn dải "Chạy lại" sau reload (E2E FAP #2). Lượt đã xong thì reducer trả về rảnh như cũ.
    void restoreRunner().then((run) => (run === null ? restoreRunner(currentStep) : run));
  }, [ws.ready, restoreRunner, currentStep]);
  const currentPhase = progress?.progress.current_phase ?? steps?.current_phase ?? spine?.progress.current_phase ?? null;
  // Giai đoạn hiển thị theo bước đang làm: `current_phase` còn là phase vừa xong khi `current_step` đã sang phase kế
  const shownPhase = steps?.steps.find((s) => s.id === currentStep)?.phase ?? currentPhase;
  const runnerStep = runner.state.stepId;
  /**
   * FLF-411 #22: bước đang xem bám theo bước hiện tại. Chọn bước (thẻ chốt vừa qua chọn `next_step`, hoặc user bấm đúng bước
   * đang làm) rồi bước hiện tại tự sang bước kế (chat "đi tiếp" ở cổng) thì lựa chọn cũ không được giữ lại — nếu không chip
   * bước đầu chat vẫn ghi bước cũ và nút "Về …" hiện dù người dùng chưa đi đâu. Đổi state ngay khi render (không qua effect).
   */
  const [followedStep, setFollowedStep] = useState<string | null>(currentStep);
  if (currentStep !== followedStep) {
    setFollowedStep(currentStep);
    if (selectedStepId !== null && (selectedStepId === followedStep || selectedStepId === currentStep)) {
      setSelection((s) => ({ id: null, nonce: s.nonce }));
    }
  }
  const viewedStep = selectedStepId ?? currentStep;
  const viewedSummary = steps?.steps.find((s) => s.id === viewedStep);

  // ─── ghi op thuần (Panel Tên riêng, [C], placeholder) ──────────
  /**
   * Hàng đợi ghi: mỗi lượt ghi đổi `spine_version`, nên hai lần bấm liên tiếp (xác nhận từng giả định ở
   * bảng cờ, đánh dấu placeholder cho nhiều màn) mà chạy song song thì lượt sau cầm phiên bản cũ và ăn
   * 409. Nối đuôi nhau thì lượt sau luôn thấy phiên bản mới nhất.
   */
  const submitOpsNow = useCallback(
    async (ops: Op[]): Promise<boolean> => {
      const baseVersion = versionRef.current;
      if (baseVersion === null) return false;
      setSavingChange(true);
      try {
        // Sau baseline v1 mọi lô ghi phải kèm lý do ở cấp transaction (change.service `post_baseline`),
        // nếu không BE trả 400 và cả workspace thành read-only. Op ở đây đều do gate/panel sinh ra kèm sẵn
        // một câu mô tả — dùng luôn câu đó làm lý do vào Record of Changes, không bắt user gõ thêm.
        const reason = ops.find((op) => op.reason)?.reason ?? "Chỉnh sửa trong workspace";
        // BUG-06: Spine vừa đổi ở bước khác thì tự đọc lại phiên bản mới và gửi lại một lần
        const { result } = await applyChangesWithRebase(projectId, { base_version: baseVersion, ops, reason });
        bumpVersion(result.spine_version);
        replaceSpine(result.spine);
        void reloadProgress();
        return true;
      } catch (err) {
        const code = err instanceof ApiClientError ? err.code : "UNKNOWN_ERROR";
        const raw = err instanceof ApiClientError ? err.rawMessage : err instanceof Error ? err.message : "";
        setSaveError(friendlyError(code, raw, locale).message);
        if (code === "SPINE_VERSION_CONFLICT") void reloadSpine();
        return false;
      } finally {
        setSavingChange(false);
      }
    },
    [projectId, bumpVersion, replaceSpine, reloadProgress, reloadSpine, locale]
  );

  const writeQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  /** Xem chú thích ở `submitOpsNow`: nối đuôi để lượt ghi sau luôn cầm `spine_version` mới nhất. */
  const submitOps = useCallback(
    (ops: Op[]) => {
      const run = writeQueueRef.current.catch(() => undefined).then(() => submitOpsNow(ops));
      writeQueueRef.current = run;
      return run;
    },
    [submitOpsNow]
  );

  /**
   * R5 / FLF-337: đổi mức duyệt — có hiệu lực ngay ở bước (hoặc CR) kế tiếp. Đi endpoint riêng để mode 1 sau baseline cũng
   * đổi được (`/changes` bị chặn `CHANGE_REQUIRES_CR`).
   */
  const changeReviewMode = async (mode: ReviewMode) => {
    try {
      const res = await setReviewMode(projectId, mode);
      onSpineChanged(res.data?.spine_version);
    } catch (err) {
      setToast(userErrorMessage(err, t("aiSettings.changeFailed")));
    }
  };

  /** FLF-337: "Chấp nhận, không hỏi lại phần này" / bật lại trong cài đặt. */
  const patchSkipSections = async (body: { add?: string[]; remove?: string[] }) => {
    try {
      const res = await patchSkipConfirmSections(projectId, body);
      onSpineChanged(res.data?.spine_version);
    } catch (err) {
      setToast(userErrorMessage(err, t("aiSettings.skipSections.failed")));
    }
  };
  const skipSections = useMemo(
    () => (spine?.project.skip_confirm_sections ?? []).map((id) => ({ id, title: sectionTitleOf(id, locale) })),
    [spine?.project.skip_confirm_sections, locale]
  );

  /**
   * Giả định mới hiện ngay ở gate với ba nút Đúng / Sửa / Bỏ (BUG-13). `confirmed_at` do đây ghi — model
   * không được phép đặt nó (BE chặn), nên ngày xác nhận luôn là lúc user thật sự bấm.
   */
  const applyAssumptionDecision = useCallback(
    (decision: AssumptionDecision) => {
      const path = `assumptions[id=${decision.id}]`;
      if (decision.kind === "confirm") {
        return submitOps([
          { op: "set", path: `${path}.status`, value: "confirmed", reason: "User xác nhận giả định ở cổng chốt" },
          { op: "set", path: `${path}.confirmed_at`, value: new Date().toISOString() },
        ]);
      }
      if (decision.kind === "reject") {
        return submitOps([{ op: "set", path: `${path}.status`, value: "rejected", reason: "User bác bỏ giả định ở cổng chốt" }]);
      }
      // Giả định về nền tảng / mức độ quan trọng: đổi luôn trường thật và xác nhận giả định trong một lượt ghi — câu
      // giả định dựng từ nhãn user chọn, không gọi AI dịch (không tốn credit).
      if (decision.kind === "pick") {
        const { title, titleEn } = PICKABLE_FIELDS[decision.path];
        // Nền tảng là mảng (FLF-237): nền tảng vừa chọn thành nền tảng chính, các nền tảng khác đã có giữ nguyên phía sau
        const pickedValue =
          decision.path === "project.form_factor"
            ? [decision.value, ...formFactorList(spineState.spine?.project.form_factor).filter((v) => v !== decision.value)]
            : decision.value;
        return submitOps([
          { op: "set", path: decision.path, value: pickedValue, reason: "User sửa giả định ở cổng chốt" },
          { op: "set", path: `${path}.statement`, value: `${titleEn}: ${decision.value.replace(/_/g, " ")}` },
          { op: "set", path: `${path}.statement_vi`, value: `${title}: ${decision.label}` },
          { op: "set", path: `${path}.status`, value: "confirmed" },
          { op: "set", path: `${path}.confirmed_at`, value: new Date().toISOString() },
        ]);
      }
      // FLF-221: user sửa bằng ngôn ngữ của mình ⇒ BE gọi AI dịch sang EN và ghi cả hai bản (tốn một lượt credit).
      // Nối vào hàng đợi ghi để cầm `spine_version` mới nhất; lỗi ⇒ `false` để thẻ giữ chữ user đã gõ.
      const run = writeQueueRef.current.catch(() => undefined).then(async (): Promise<boolean> => {
        const baseVersion = versionRef.current;
        if (baseVersion === null) return false;
        setSavingChange(true);
        try {
          const res = await editAssumption(projectId, decision.id, { statement_vi: decision.statement, base_version: baseVersion });
          if (res.data) {
            bumpVersion(res.data.spine_version);
            replaceSpine(res.data.spine);
          }
          void reloadProgress();
          refreshUser();
          setToast(t("toasts.assumptionEdited"));
          return true;
        } catch (err) {
          const code = err instanceof ApiClientError ? err.code : "UNKNOWN_ERROR";
          setToast(t("toasts.assumptionEditFailed", { error: friendlyError(code, err instanceof ApiClientError ? err.rawMessage : "", locale).message }));
          if (code === "SPINE_VERSION_CONFLICT") void reloadSpine();
          return false;
        } finally {
          setSavingChange(false);
        }
      });
      writeQueueRef.current = run;
      return run;
    },
    [submitOps, projectId, bumpVersion, replaceSpine, reloadProgress, reloadSpine, refreshUser, t, locale]
  );

  /**
   * "Đúng hết": một lô op cho mọi giả định còn treo, rồi tính lại cờ. Xác nhận từng cái là từng lượt ghi
   * và từng lần đổi `spine_version` — với vài chục giả định thì vừa lâu vừa dễ đụng nhau.
   */
  const confirmAllAssumptions = useCallback(
    async (ids: string[]) => {
      const now = new Date().toISOString();
      await submitOps(
        ids.flatMap((id) => [
          { op: "set" as const, path: `assumptions[id=${id}].status`, value: "confirmed", reason: "User xác nhận cả loạt giả định" },
          { op: "set" as const, path: `assumptions[id=${id}].confirmed_at`, value: now },
        ])
      );
      await handleFlagRecompute();
    },
    [submitOps, handleFlagRecompute]
  );

  /** Việc làm được với mỗi loại lỗi (bảng ở `lib/errors.ts`). */
  const handleErrorAction = useCallback(
    async (action: ErrorAction) => {
      const stepId = runner.state.stepId;
      // Lượt chạy cả giai đoạn lỗi trước khi tới bước nào thì `stepId` rỗng — "Thử lại" từng không làm gì (E2E FAP #3);
      // lượt phỏng vấn đầu giai đoạn (`S-5@S05`) chạy lại bằng đường giai đoạn, không phải `/steps/:id/run`.
      const unit = stepId !== null && isPhaseUnit(stepId) ? stepId : stepId === null ? runner.state.phase : null;
      const rerun = async () => {
        if (unit) await runner.runWholePhase(unit);
        else if (stepId) await runner.run(stepId);
      };
      switch (action.kind) {
        case "cancel_and_rerun":
          await runner.cancel();
          await rerun();
          return;
        case "retry":
          runner.reset();
          await rerun();
          return;
        case "goto_step":
          runner.reset();
          if (action.stepId) setSelectedStepId(action.stepId);
          return;
        case "reload_spine":
          onSpineChanged();
          runner.reset();
          return;
        case "edit_command":
          // Lỗi gợi ý "sửa bằng lệnh": bật chip Sửa tài liệu trên ô chat (runner.reset gỡ luôn lý do khoá chip)
          runner.reset();
          setEditMode(true);
          return;
        default:
          runner.reset();
      }
    },
    [runner, onSpineChanged, setSelectedStepId]
  );

  /** Pha Brief và S-1: ba panel Brief chỉ có nghĩa ở đây (Phases §5). */
  const inBriefPhase = (spine?.progress.current_phase ?? "").startsWith("B-") || spine?.progress.current_phase === "S-1";
  // Badge trên nút "Hồ sơ" — cùng con số với tab "Chờ bạn quyết" của panel
  /**
   * Khung phải ở B-0…B-2 là Brief panel, không phải SRS pane (FLF-221): SRS chưa có nội dung trước S-1, và một trang
   * tài liệu trống làm user tưởng phải viết SRS ngay. Theo giai đoạn của bước đang làm; S-1 trở đi là SRS pane như cũ.
   */
  const phaseUnknown = !mode1 && shownPhase === null;
  // Chưa biết giai đoạn (tiến độ chưa về) ⇒ giữ đúng khung phải của lần trước (bản nhớ, như khung đang tải) thay vì bỏ
  // trống rồi bật Brief / tài liệu ra sau một nhịp. Không có bản nhớ ⇒ chưa dựng khung phải (khung chat chiếm hết chỗ).
  const boot = useWorkspaceBoot();
  const rememberedPane = boot.memory?.id === projectId ? boot.memory.pane : "none";
  // AI đang soạn mục tài liệu (bước ngoài Brief) ⇒ khung phải là tài liệu để thấy dải quét, dù bước đang xem là Brief
  const writingDocument = runner.state.busy && runner.state.activeSectionIds.length > 0;
  const briefPane = !mode1 && !writingDocument && (phaseUnknown ? rememberedPane === "brief" : (shownPhase ?? "").startsWith("B-"));
  // Đang pha Brief mà Brief chưa có gì ⇒ không dựng khung phải
  const briefHidden = phaseUnknown ? rememberedPane === "none" : briefPane && spine !== null && !briefHasData(spine);
  // Khung phải đang hiện — nhớ cho lần vào sau (khung đang tải giữ đúng bố cục, xem `lib/workspace-memory`)
  const shownPane: WorkspaceMemoryPane = briefHidden ? "none" : briefPane ? "brief" : "document";
  // Nhớ bố cục cho lần tải sau (`WorkspaceLoading` dựng đúng ngay từ HTML đầu). Chưa biết giai đoạn / chưa có tên thì chưa ghi.
  const projectName = ws.project?.name;
  const knownReviewMode = spine?.project.review_mode ?? null;
  useEffect(() => {
    if (!projectName || (!mode1 && phaseUnknown)) return;
    writeWorkspaceMemory({
      id: projectId,
      mode: mode1 ? "import" : "fpt",
      name: projectName,
      phase: shownPhase,
      pane: shownPane,
      review: knownReviewMode,
    });
  }, [projectId, mode1, projectName, phaseUnknown, shownPhase, shownPane, knownReviewMode]);

  const markPlaceholder = (screenId: string) =>
    submitOps([{ op: "set", path: `screens[id=${screenId}].detail_status`, value: "placeholder", reason: "Để lại màn ở vòng một" }]);

  // ─── Lệnh sửa trong chat áp lô đã có preview (UC 6.8) — Spine mới đã có sẵn, khỏi reloadSpine ────
  const handleChangeApplied = useCallback(
    (result: ApplyResult, impactedSectionIds?: string[]) => {
      // BUG-27: áp xong phải có phản hồi — trước đây panel đóng lặng lẽ, user không biết đã ghi hay chưa
      // FLF-431: chỉ đếm thay đổi nội dung — "Xác nhận không đổi" chỉ ghi mốc duyệt, không được báo "Đã áp dụng 44 thay đổi"
      const contentCount = contentChangeCount(result.changes);
      setToast(contentCount > 0 ? t("toasts.changesApplied", { count: contentCount }) : t("toasts.noChange"));
      bumpVersion(result.spine_version);
      replaceSpine(result.spine);
      void reloadProgress();
      // Mục bị ảnh hưởng báo "đang cập nhật" tới khi tài liệu mới về (thay cho viền nổi bật tắt theo timer)
      markDocumentPending(impactedSectionIds ?? []);
      setDocumentRefreshToken((v) => v + 1);
    },
    [bumpVersion, replaceSpine, reloadProgress, t, markDocumentPending]
  );

  // ─── sửa tài liệu ngay trong chat (chip "Sửa tài liệu") ──────────
  /** Thẻ sửa đang hiện trong chat (đang xem trước / chờ quyết / vừa áp). */
  const [editCardOpen, setEditCardOpen] = useState(false);
  const [editDetailOpen, setEditDetailOpen] = useState(false);
  const [appliedEdit, setAppliedEdit] = useState<AppliedEdit | null>(null);
  /** Câu đang chọn trên thẻ hỏi, theo lượt hỏi — để Enter ở ô chat gửi kèm. */
  const [cardAnswers, setCardAnswers] = useState<{ key: string; answers: StepAnswer[] }>({ key: "", answers: [] });
  /** Việc vừa gửi lên `/changes` — để biết kết quả trả về là của lệnh sửa, lượt cập nhật mục cũ hay hoàn tác. */
  const editActionRef = useRef<"instruction" | "outdated" | "undo" | null>(null);
  const pendingInstructionRef = useRef("");
  /**
   * FLF-400: khoá đồng bộ của ô chat. `aiWorking` / `sending` là state — hai lần bấm Gửi (Enter) trong cùng một khung
   * render đều thấy "rảnh" và cùng gửi. Khoá chat nhả ngay khi lượt chạy bước đã mở (runner tự khoá tiếp), để câu hỏi
   * giữa lượt vẫn trả lời được ở ô chat.
   */
  const chatSendLockRef = useRef<object | null>(null);
  const editSendLockRef = useRef(false);
  /** FLF-318 (mode 1): lệnh thêm / xoá use case + các câu trả lời làm rõ của nó, theo thứ tự — `null` khi không ở vòng đó. */
  const useCaseTurnsRef = useRef<string[] | null>(null);
  /**
   * Lệnh sửa là một lượt hội thoại của phiên đang mở: BE đọc các tin trước (trả lời câu hỏi làm rõ không mất yêu cầu
   * gốc) và ghi lệnh + kết quả vào phiên. FE hiện tạm tin user, xong lượt thì tải lại phiên để thấy đúng transcript.
   */
  const activeSessionId = ws.activeSession?._id ?? null;
  const lastMessageStep = ws.activeSession?.messages.at(-1)?.step ?? null;
  const { appendLocalMessage, dropLocalMessage, reloadActiveSession } = ws;
  const getSessionId = useCallback(() => activeSessionId, [activeSessionId]);
  const onChangesApplied = useCallback(
    (result: ApplyResult, impactedSectionIds?: string[]) => {
      handleChangeApplied(result, impactedSectionIds);
      const action = editActionRef.current;
      editActionRef.current = null;
      if (action === "undo") {
        setToast(t("toasts.undone"));
        setAppliedEdit(null);
        setEditCardOpen(false);
      } else if (action === "instruction") {
        setEditDetailOpen(false);
        // Lệnh sửa đã ghi ⇒ ô chat về trả lời bước; muốn sửa tiếp thì bật lại chip (E2E FAP: kẹt "Mô tả chỗ cần sửa…")
        setEditMode(false);
        setAppliedEdit({ instruction: pendingInstructionRef.current, count: result.changes.length, version: result.spine_version });
        // BE đã ghi tin "Đã áp dụng …" vào phiên
        if (activeSessionId) void reloadActiveSession(activeSessionId);
      } else {
        // Lần áp khác (cập nhật mục cũ) đè lên ⇒ thẻ cũ không còn là lần mới nhất, thôi hoàn tác
        setAppliedEdit(null);
      }
    },
    [handleChangeApplied, activeSessionId, reloadActiveSession, t]
  );
  // ─── Cổng đồng bộ trước khi gửi sửa (tài liệu tự bám bản mới — `useDocumentFollow` phía dưới) ────────────────
  /** Tab đã biết Spine / tài liệu ở BE mới hơn bản đang giữ (cập nhật từ `useDocumentFollow`). */
  const behindRef = useRef(false);
  const { reload: reloadDocument } = doc;
  /**
   * Kéo Spine + tiến độ + tài liệu về bản BE đang có. `base_version` chỉ nâng bằng Spine THẬT vừa đọc — không bao giờ bằng số
   * `/version`: gửi lô op dựng trên Spine cũ với `base_version` mới sẽ đè mất sửa của nơi khác.
   */
  const resyncFromServer = useCallback(async () => {
    bumpVersion(await reloadSpine());
    void reloadProgress();
    await reloadDocument();
  }, [bumpVersion, reloadSpine, reloadProgress, reloadDocument]);
  const syncBeforeSend = useCallback(async () => {
    if (!behindRef.current) return false;
    behindRef.current = false;
    await resyncFromServer();
    return true;
  }, [resyncFromServer]);
  /** `409 SPINE_VERSION_CONFLICT`: tải lại Spine + tài liệu; câu báo "xem lại rồi gửi lại" do `useChanges` đặt, không tự gửi lại. */
  const onChangeConflict = useCallback(() => void resyncFromServer(), [resyncFromServer]);
  /**
   * Mức duyệt cho tự ghi: BE đã ghi lệnh, không có thẻ xác nhận. Kéo Spine + tài liệu + số "Chưa xem" về bản mới (AutoPassedChip
   * tải lại theo `spineState.version`) rồi hiện thẻ "Đã áp dụng" có Hoàn tác.
   */
  const onAutoApplied = useCallback(
    async (preview: PreviewResult, instruction: string) => {
      await resyncFromServer();
      setToast(t("toasts.changesApplied", { count: preview.changes.length }));
      markDocumentPending(preview.impact?.sections.map((s) => s.id) ?? []);
      setDocumentRefreshToken((v) => v + 1);
      pendingInstructionRef.current = instruction;
      setEditMode(false);
      setEditDetailOpen(false);
      setAppliedEdit({ instruction, count: preview.changes.length, version: preview.applied_version ?? 0, auto: true });
      setEditCardOpen(true);
    },
    [resyncFromServer, markDocumentPending, t]
  );
  const changes = useChanges(projectId, getBaseVersion, getLatestSeq, onChangesApplied, getSessionId, {
    syncBeforeSend,
    onConflict: onChangeConflict,
    onAutoApplied,
  });
  const outdatedSections = mode1 ? 0 : (progress?.readiness.stale ?? 0);
  // FLF-248: cờ "rỗng" của bước đã chốt là vấn đề thật (chặn ký baseline), không phải "sẽ điền ở bước sau"
  const acceptedSteps = new Set((steps?.steps ?? []).filter((s) => s.status === "accepted").map((s) => s.id));
  const documentIssues = issueCounts(flags, outdatedSections, acceptedSteps);

  // ── Góp ý + chốt baseline (UC-45/46/47) ──────────────────────────
  /** Chỗ người dùng vừa bấm "Góp ý" — panel mở sẵn ô soạn cho chỗ đó. */
  const [pendingComment, setPendingComment] = useState<PendingCommentAnchor | null>(null);
  /** Panel góp ý đang lọc theo mã của lượt Lead từ chối baseline. */
  const [focusCommentIds, setFocusCommentIds] = useState<readonly string[] | null>(null);
  // ── Tài liệu tự bám bản mới nhất (thay đổi từ tab khác / thành viên khác / việc nền ở BE) ──
  /** Luồng SSE đang mở ở tab này (chạy step, chat): không hỏi `/version`, không thay tài liệu giữa chừng. */
  const followStreaming = runner.state.busy || ws.streamingMessage !== null;
  /**
   * Mode 1: đang có CR trong khung chat (đang mở / đang chọn nguồn / có cờ đính kèm chờ gửi) ⇒ tin gõ vào CR đó - BE phân loại câu
   * hỏi (trả lời), hướng sửa cho phần đang chọn (soạn lại), lệnh sửa mới (gộp vào CR). Không có CR ⇒ chat thường, BE nhận lệnh sửa
   * thì trả bản xem trước có "Tạo change request".
   */
  const crThreadActive = mode1 && (crChat.detail !== null || crChat.pending !== null || (crChat.prefill?.flags?.length ?? 0) > 0);
  /** CR đang chờ người dùng trả lời câu hỏi làm rõ: thẻ cờ không hỏi chen vào (một người hỏi mỗi lúc). */
  const crAsking = mode1 && crChat.detail?.change_request.status === "awaiting_answers" && (crChat.detail?.pending_questions.length ?? 0) > 0;
  // FLF-551: câu hỏi không có lựa chọn nằm trong luồng tin, không dựng thẻ hỏi
  const crAskCardOpen = crAsking && !crChat.answering && crChat.detail !== null && crAskHasOptions(crChat.detail.change_request);
  const sendAsEdit = crThreadActive || editMode;
  /** User đang thao tác dở trên tài liệu: xem trước sửa, chọn chỗ góp ý, ô chat có chữ kèm chip "Sửa tài liệu". */
  const followBusy =
    changes.preview !== null ||
    changes.previewing ||
    changes.applying ||
    pendingComment !== null ||
    (sendAsEdit && ws.inputMessage.trim() !== "");
  /** Chỉ Spine đổi (tính lại cờ / waive…): đọc lại Spine — tiến độ, cờ tự tải theo `spine_version` — không tải lại tài liệu. */
  const onFollowSpineOnly = useCallback(() => {
    void reloadSpine().then(bumpVersion);
  }, [reloadSpine, bumpVersion]);
  const follow = useDocumentFollow({
    projectId,
    enabled: ws.ready,
    shownRevision: doc.meta?.document_revision ?? null,
    knownSpineVersion: spineState.version,
    busy: followBusy,
    streaming: followStreaming,
    documentReloading: doc.loading || doc.refreshing,
    onApply: onSpineChanged,
    onSpineOnly: onFollowSpineOnly,
  });
  useEffect(() => {
    behindRef.current = follow.behind;
  }, [follow.behind]);

  // ── FLF-487: luồng SSE báo có người vừa ghi + thông báo app mới (polling ở trên vẫn là lưới an toàn) ──
  const tLive = useTranslations("workspace.liveWrite") as unknown as LiveWriteTranslator;
  const liveActivity = useLiveActivity();
  /** Lần ghi của người khác vào đúng mục người dùng đang thao tác dở — thay câu của dải "có bản mới" trên tài liệu. */
  const [staleWrite, setStaleWrite] = useState<{ event: SpineWrittenEvent; revision: string | null } | null>(null);
  const shownRevision = doc.meta?.document_revision ?? null;
  // Tài liệu đã đổi sang bản khác (đã áp bản mới) ⇒ câu báo đó hết hiệu lực
  if (staleWrite && staleWrite.revision !== shownRevision) setStaleWrite(null);
  /** Mục đang thao tác dở: bản xem trước sửa đang mở, chỗ đang soạn góp ý. */
  const busySectionIds = [...(changes.preview?.impact?.sections.map((s) => s.id) ?? []), ...(pendingComment ? [pendingComment.sectionId] : [])];
  const onProjectEvent = (event: ProjectStreamEvent) => {
    if (event.type === "notification_created") {
      emitNotificationsChanged();
      return;
    }
    // `ready` sau khi nối lại: có thể đã lỡ sự kiện trong lúc rớt ⇒ hỏi /version luôn
    if (event.type === "ready") {
      follow.pollNow();
      return;
    }
    if (event.type !== "spine_written") return;
    follow.pollNow();
    if (!isNotifiableWrite(event, ws.user?.id ?? null)) return;
    liveActivity.push(event);
    if (followBusy && event.sections.some((id) => busySectionIds.includes(id))) setStaleWrite({ event, revision: shownRevision });
    else setToast(liveWriteText(event, panelSectionName, tLive));
  };
  useProjectEvents({ projectId, enabled: ws.ready, onEvent: onProjectEvent });
  const staleWriteMessage = staleWrite ? t("liveWrite.staleBanner", { name: staleWrite.event.actor_name || t("liveWrite.someone") }) : undefined;
  const applyNewer = () => {
    setStaleWrite(null);
    follow.apply();
  };
  // P12 (BF §3.2, chốt câu 8): Spine mới hơn bản xem trước KHÔNG còn là lý do bỏ bản xem trước — lúc Áp dụng BE kiểm lại
  // theo nội dung từng chỗ (người kia sửa chỗ khác ⇒ vẫn ghi; đúng chữ ⇒ màn so sánh 3 cột trong thẻ sửa).
  // "Viết lại" vừa ghi các mục khác, mục bị người khác sửa giữa hai lượt đang được AI soạn lại (chốt câu 9)
  const { redraftSections } = changes;
  useEffect(() => {
    if (!redraftSections?.length) return;
    setToast(t("page.reconcileRedraft", { sections: redraftSections.map(panelSectionName).join(", ") }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ báo một lần mỗi lượt
  }, [redraftSections]);

  const openComments = (commentIds?: readonly string[]) => {
    setFocusCommentIds(commentIds ?? null);
    setRightPanel("comments");
  };
  const startComment = (anchor: PendingCommentAnchor) => {
    setPendingComment(anchor);
    setFocusCommentIds(null);
    setRightPanel("comments");
  };
  const submitComment = async (draft: CommentDraft) => {
    if (!pendingComment) return;
    await comments.create({
      version: { source: "draft" },
      anchor: {
        section_id: pendingComment.sectionId,
        ...(pendingComment.blockIndex !== undefined ? { block_index: pendingComment.blockIndex } : {}),
      },
      ...draft,
    });
    setPendingComment(null);
  };
  /** Xử lý góp ý mở lại bước sở hữu mục ở BE (UC-47) ⇒ phải đọc lại Spine để tiến độ hiện đúng. */
  const resolveComment = async (commentId: string, resolution: CommentResolutionInput) => {
    await comments.resolve(commentId, resolution);
    await spineState.reload();
  };
  /** FLF-271 (UC-40): comment đang được nhờ AI sửa — lượt áp kế tiếp gửi `comment_id` để BE tự đóng. */
  const [fixingCommentId, setFixingCommentId] = useState<string | null>(null);
  const fixCommentByChat = (comment: SrsComment) => {
    setFixingCommentId(comment.comment_id);
    setRightPanel(null);
    startEditing(t("userText.fixComment", { label: comment.anchor.label, text: comment.text }));
  };

  const [baselineBusy, setBaselineBusy] = useState(false);
  const [baselineError, setBaselineError] = useState<string | null>(null);
  /** Cờ đỏ chặn lượt nộp/ký gần nhất, lấy từ `meta.flags[]` của 422 — xem `runBaselineAction`. */
  const [baselineBlockingFlags, setBaselineBlockingFlags] = useState<BlockingFlag[]>([]);

  /**
   * Chip trạng thái chốt bản (thanh đầu tài liệu). Nói theo vai trò người đang xem: Lead cần biết "có bản chờ
   * mình duyệt", Analyst cần biết "bản mình gửi đang ở đâu". Chưa nộp gì và chưa ký gì ⇒ không có chip.
   */
  const baselineStatus = ((): { label: string; tone: BadgeTone } | null => {
    if (mode1) return null; // mode 1 chốt bản qua release gói CR, không đi đường nộp/duyệt baseline
    const submission = spine?.baseline_submission ?? null;
    const isLead = ws.orgRole === "lead";
    if (submission?.status === "pending") {
      return isLead ? { label: t("page.baselinePendingLead"), tone: "warning" } : { label: t("page.baselinePending"), tone: "info" };
    }
    if (submission?.status === "rejected") {
      const open = submission.rejection_comment_ids.filter(
        (id) => comments.comments.find((c) => c.comment_id === id)?.status === "open"
      ).length;
      return { label: open > 0 ? t("page.baselineRejectedComments", { count: open }) : t("page.baselineRejected"), tone: "danger" };
    }
    const version = spine?.baselines.at(-1)?.version;
    return version ? { label: t("page.baselineVersion", { version }), tone: "success" } : null;
  })();
  /** Pill trạng thái ở thanh đầu tài liệu: mode 1 = gói thay đổi gửi Lead; dự án AI soạn = baseline (nộp / duyệt / đã ký). */
  const statusPill = mode1 ? packageStatusView(reviewPackage, tPackage) : baselineStatus;
  /**
   * Mọi điều kiện thật do BE kiểm. Lỗi `BASELINE_BLOCKED` / `REJECTION_COMMENTS_OPEN` mang `meta` chỉ
   * đúng chỗ phải xử lý, nên đẩy người dùng sang panel tương ứng thay vì chỉ hiện câu lỗi.
   */
  const runBaselineAction = async (action: (baseVersion: number) => Promise<unknown>) => {
    const baseVersion = getBaseVersion();
    if (baseVersion === null) {
      setBaselineError(t("page.baselineNotLoaded"));
      return;
    }
    setBaselineBusy(true);
    setBaselineError(null);
    setBaselineBlockingFlags([]);
    try {
      await action(baseVersion);
      await Promise.all([spineState.reload(), comments.reload()]);
      // FLF-318: duyệt baseline ⇒ dự án có thể đã sang mode 1
      signalProjectModeMaybeChanged();
    } catch (err) {
      setBaselineError(userErrorMessage(err, t("page.baselineFailed")));
      if (err instanceof ApiClientError && err.code === "BASELINE_BLOCKED") {
        // Lượt quét ở mức ký (`at_baseline`) của BE vừa MỞ RA cờ mới và ghi vào Spine. Không tải lại thì
        // panel vẫn hiện danh sách cờ cũ (thường là rỗng) trong khi câu lỗi nói "còn cờ đỏ" — nhìn như app
        // nói dối. `meta.flags[]` là nguồn chuẩn cho đúng lượt này nên giữ luôn để hiện ngay tên việc phải làm.
        setBaselineBlockingFlags((err.meta as { flags?: BlockingFlag[] } | undefined)?.flags ?? []);
        await spineState.reload();
        openIssues();
      }
      if (err instanceof ApiClientError && err.code === "SUSPECTED_FLAGS_UNACKNOWLEDGED") {
        // Lead chưa xác nhận hết cờ nghi sai nghiệp vụ (danh sách thật nằm ở khối xác nhận trong panel Kiểm tra) ⇒ tải lại cờ rồi mở panel
        await spineState.reload();
        openIssues();
      }
      if (err instanceof ApiClientError && err.code === "REJECTION_COMMENTS_OPEN") {
        openComments((err.meta as { comment_ids?: string[] } | undefined)?.comment_ids);
      }
    } finally {
      setBaselineBusy(false);
    }
  };
  /** Bản nộp baseline hoặc gói duyệt đang chờ Lead (cùng `baseline_submission`; mode 1 đọc qua gói duyệt). */
  const waitingLead = spine?.baseline_submission?.status === "pending" || reviewPackage?.status === "pending";
  const editLockKey = editLockReason({
    mode1,
    submission: spine?.baseline_submission,
    runnerBusy: runner.state.busy,
    runnerNeedsInput: runner.state.status === "needs_input",
  });
  const editDisabledReason = editLockKey ? t(`editLock.${editLockKey}`) : null;
  const { requestPreview, cancelPreview } = changes;
  const submitEditInstruction = useCallback(
    (instruction: string) => {
      if (!instruction.trim()) return;
      pendingInstructionRef.current = instruction.trim();
      setAppliedEdit(null);
      setEditDetailOpen(false);
      setEditCardOpen(true);
      const sessionId = activeSessionId;
      if (sessionId) appendLocalMessage(instruction.trim(), lastMessageStep);
      void requestPreview(instruction).then((outcome) => {
        if (!sessionId) return;
        // Chưa gửi đi đâu ⇒ không để tin "ma" trong khung chat
        if (outcome === "skipped") return dropLocalMessage(instruction.trim());
        void reloadActiveSession(sessionId);
        // Câu hỏi làm rõ đã thành một tin trong chat — đóng thẻ, chip sửa vẫn bật để user trả lời ngay ở ô chat
        if (outcome === "clarification") {
          cancelPreview();
          setEditCardOpen(false);
        }
      });
    },
    [requestPreview, cancelPreview, activeSessionId, lastMessageStep, appendLocalMessage, dropLocalMessage, reloadActiveSession]
  );
  routeToChangeRef.current = submitEditInstruction;
  const closeEditCard = () => {
    // Bỏ bản xem trước ⇒ kết thúc vòng hỏi đáp thêm / xoá use case (lệnh sau mở lại từ đầu)
    useCaseTurnsRef.current = null;
    cancelPreview();
    setEditCardOpen(false);
    setEditDetailOpen(false);
    setAppliedEdit(null);
    setEditMode(false);
  };

  /**
   * Mode 1: "Tạo change request" từ bản xem trước — một đường duy nhất cho nút trên thẻ chat và nút trong hộp xem chi tiết:
   * mở thẻ chọn nguồn + người yêu cầu ngay trong chat, CR mang bản xem trước. Lệnh thêm / xoá use case (FLF-318) mang cả
   * đoạn hỏi đáp làm mô tả. Giữ bản xem trước ở BE (`handOffPreview`) để CR đọc được nó.
   */
  const createCrFromPreview = (previewId: string | null) => {
    const turns = useCaseTurnsRef.current;
    const instruction = turns?.[0] ?? changes.pendingInstruction;
    crChat.startFromPreview(instruction, turns ? describeConversation(turns) : instruction, previewId);
    useCaseTurnsRef.current = null;
    changes.handOffPreview();
    setEditCardOpen(false);
    setEditDetailOpen(false);
  };
  /** Bật chip sửa và đưa con trỏ vào ô chat — `prefill` điền sẵn chỗ cần sửa (nút "Sửa mục này" trên tài liệu). */
  const startEditing = (prefill?: string) => {
    if (editDisabledReason) {
      setToast(editDisabledReason);
      return;
    }
    setEditMode(true);
    setKnowledgeMode(false);
    if (prefill !== undefined) ws.setInputMessage(prefill);
    focusInputAtEnd();
  };
  /**
   * FLF-453: gửi nguyên văn đề xuất / phương án của AI như một lệnh sửa qua chat. Không ghi thẳng tài liệu: BE soạn bản xem
   * trước, người dùng xác nhận như mọi lần sửa.
   */
  const acceptReviewProposal = (label: string, issue: string, proposal: string, option?: ReviewOptionKey) => {
    if (editDisabledReason) {
      setToast(editDisabledReason);
      return;
    }
    setEditMode(true);
    setKnowledgeMode(false);
    setRightPanel(null);
    const text = option ? t("userText.pickReviewOption", { label, issue, key: option, proposal }) : t("userText.acceptProposal", { label, issue, proposal });
    void sendEditInstruction(text);
  };
  /** Đợi ô nhập render lại (chip đổi, chữ điền sẵn) rồi mới focus, con trỏ về cuối dòng. */
  const focusInputAtEnd = () => {
    setTimeout(() => {
      const input = document.getElementById("flintflow-chat-input") as HTMLTextAreaElement | null;
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    }, 0);
  };
  /** Câu hỏi mở ở Hồ sơ: điền sẵn câu trả lời vào ô chat — là câu trả lời, không phải lệnh sửa ⇒ tắt chip Sửa tài liệu. */
  const answerInChat = (prefill: string) => {
    setEditMode(false);
    setKnowledgeMode(false);
    ws.setInputMessage(prefill);
    focusInputAtEnd();
  };

  // FLF-375 — CR chỉ tạo bằng chat (BF C-1): link từ gap report / comment / cờ / bản xem trước (`crPrefillHref`) đặt câu yêu
  // cầu vào ô chat và nhớ nguồn cho thẻ chọn nguồn; người dùng đọc / sửa câu rồi gửi. Đọc lại mỗi khi link đổi: bấm "Tạo CR"
  // ngay trong dự án chỉ đổi query (không mở lại trang), đọc một lần lúc mở trang thì link đó không làm gì.
  const searchParams = useSearchParams();
  const flagChip = useFlagChip();
  const locShortName = useLocShortName();
  // Người dùng chủ động chọn một phần (dòng đề xuất, chỗ đổi trên tài liệu, "Sửa lại") ⇒ con trỏ vào ô chat, nơi có chip
  // "Đang trả lời". Phần tự chọn (chỉ còn một đề xuất) không giành focus.
  useEffect(() => {
    if (crChat.pickNonce > 0) focusInputAtEnd();
  }, [crChat.pickNonce]);
  const crDraftQuery = searchParams.get("crdraft") === "1" || searchParams.get("new") === "1" ? searchParams.toString() : null;
  // FLF-480 (B12): tách phần áp dụng draft để "Tạo CR" trong hộp xem trước gọi trực tiếp, không phải vòng qua URL
  // (router.push về chính trang đang mở không mount lại trang nên effect đọc URL không chạy).
  const applyChatCrDraft = (draft: ChatCrDraft) => {
    // FLF-519: cờ thành chip trong ô chat (mang `flag_ids` khi tạo CR), ô gõ để trống cho hướng sửa của người dùng
    const flagChips = (draft.flag_ids ?? []).map((id) => flagChip(id, flags));
    // Đang có CR mở: chip chỉ dành cho CR sắp tạo ⇒ dán nội dung cờ vào ô gõ như trước (gửi đi là bổ sung CR đang mở)
    if (crChat.detail && flagChips.length) {
      startEditing(flagChips.map((f) => f.text ?? f.title).join("\n"));
      return;
    }
    crChat.setPrefill({ kind: draft.source, ref: draft.ref, requester: draft.requester, previewId: draft.preview_id, commentId: draft.comment_id, ...(flagChips.length ? { flags: flagChips } : {}) });
    startEditing(flagChips.length ? "" : draft.text);
  };
  /**
   * FLF-530: "Tạo change request" trên thẻ hiện sau lệnh sửa vừa gõ trong chat ⇒ chạy luôn lệnh đó như gửi với chip "Sửa tài
   * liệu" (mở bước tạo CR với nguồn + `ref` gợi ý). Trước đây nút đặt lại câu vào ô chat, người dùng phải bấm Gửi lần nữa.
   */
  const createCrFromChatPrefill = (source: ChatCrDraft["source"], ref: string | undefined) => {
    const instruction = ws.crPrefill?.instruction.trim();
    if (!instruction) return;
    if (editDisabledReason) {
      setToast(editDisabledReason);
      return;
    }
    ws.dismissCrPrefill();
    setKnowledgeMode(false);
    crChat.setPrefill({ kind: source, ref });
    void sendEditInstruction(instruction);
  };
  useEffect(() => {
    if (!mode1 || !ws.ready || !crDraftQuery) return;
    const draft = readChatCrDraft(new URLSearchParams(crDraftQuery));
    if (!draft) return;
    applyChatCrDraft(draft);
    router.replace(`/projects/${projectId}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy khi link điền sẵn đổi (router.replace xoá query ngay sau)
  }, [mode1, ws.ready, crDraftQuery]);

  /** "Tôi muốn sửa" ở cổng chốt: chỉ đưa con trỏ vào ô chat — gõ xong gửi đi là yêu cầu sửa của cổng, không bật chip sửa tài liệu. */
  const focusChatInput = () => {
    document.getElementById("flintflow-chat-input")?.focus();
  };

  // ─── resize chat pane ─────────────────────────────────────────
  const chat = useResizableWidth({
    storageKey: CHAT_WIDTH_KEY,
    defaultWidth: CHAT_DEFAULT_WIDTH,
    min: CHAT_MIN,
    // Chừa chỗ cho tài liệu ở bề rộng còn đọc được + panel phải đang mở
    max: () => Math.min(1000, mainWidth() - (rightPanel ? panel.width : 0) - DOC_COMFORT),
    measure: (x) => {
      const el = document.getElementById("flintflow-chat-pane");
      return el ? x - el.getBoundingClientRect().left : null;
    },
  });

  /**
   * Mở panel phải thì **co bớt khung kéo được** để lấy chỗ, thay vì đẩy nội dung ra khỏi màn hình.
   *
   * Khung chat đã tự co (`shrink min-w-[320px]`), nhưng cột Brief và panel phải đều `shrink-0` nên trên
   * màn hẹp tổng bề rộng vượt viewport và phần thừa bị cắt mất — trước đây người dùng phải tự zoom
   * trình duyệt mới đọc được panel.
   *
   * Trần này **tạm thời**: đóng panel là bề rộng user đã kéo quay lại nguyên vẹn, không ghi đè lựa chọn
   * của họ trong localStorage.
   */
  useEffect(() => {
    if (rightPanel === null) {
      chat.capTo(null);
      brief.capTo(null);
      panel.capTo(null);
      return;
    }
    // Rail chỉ chiếm chỗ khi thật sự hiện (mode 1 / phóng to không có rail dù `railShown`)
    const railTaken = !mode1 && !focusMode && railShown ? rail.width : 0;
    /*
     * Khung chat đã co tới `CHAT_MIN` mà vẫn thiếu chỗ (màn ~940px) ⇒ panel phải cũng phải nhường, nếu không
     * `main` (`overflow-hidden`) cắt mất mép phải của panel. Trần không phụ thuộc `panel.width` nên không dao động:
     * panel đang hẹp hơn trần thì trần không có tác dụng — ở màn rộng (≥1280) bố cục giữ nguyên.
     * Tay kéo `ResizeHandle` có `-mx-[5px]` nên không chiếm bề ngang, không cần trừ.
     */
    const flexMin = briefHidden ? 0 : briefPane ? BRIEF_MIN : DOC_MIN;
    panel.capTo(Math.max(PANEL_MIN, viewport - railTaken - (focusMode ? 0 : CHAT_MIN) - flexMin));
    const taken = railTaken + panel.width;
    if (briefPane && !briefHidden) {
      // Pha Brief: chat co giãn (flex-1), cột tóm tắt mới là cái cố định ⇒ co nó
      brief.capTo(viewport - taken - CHAT_MIN);
      chat.capTo(null);
    } else {
      // Pha tài liệu: pane tài liệu co giãn, khung chat cố định ⇒ co khung chat
      chat.capTo(viewport - taken - DOC_MIN);
      brief.capTo(null);
    }
  }, [rightPanel, viewport, mode1, focusMode, railShown, rail.width, panel, briefPane, briefHidden, chat, brief]);

  // Chỉ tính "đang chạy ở nơi khác" khi tab này không giữ lượt nào: lượt của chính tab (đang ở cổng, đang chờ trả lời)
  // cũng làm `running` bật nhưng ô chat vẫn phải dùng được để yêu cầu sửa / trả lời.
  const stepRunningElsewhere = runner.state.status === "idle" && (steps?.steps.some((s) => s.id === viewedStep && s.running) ?? false);
  // Tab mở giữa lượt chạy ở nơi khác: theo dõi run-state tới khi BE xong rồi dựng lại / tải lại — không chờ user tải trang (FLF-235)
  useFollowRunningElsewhere({ active: stepRunningElsewhere, projectId, restore: restoreRunner, onSettled: onSpineChanged });

  // ─── Hàng việc chờ quyết (FLF-443): dải + thẻ giải quyết lần lượt ở vùng ô nhập. Chỉ nối handler có sẵn, không logic. ───
  // Chế độ 1 (FLF-445): thẻ là một nhóm cờ, sửa qua change request; Viewer / phiên phụ không có.
  const pendingQueueEnabled = ws.ready && ws.canEdit && ws.isPipelineActive;
  const pendingQueue = usePendingQueue(projectId, spineState.version, pendingQueueEnabled);
  const gateAssumptionIds = new Set(
    (runner.state.phaseGate ? runner.state.phaseGate.new_assumptions : runner.state.gate?.payload?.new_assumptions)?.map((a) => a.id) ?? []
  );
  /** Keep / waive cờ đi qua hàng ghi (như ghi op) rồi đọc lại Spine: hai lượt ghi liền nhau không ăn 409. */
  const queueFlagWrite = (write: () => Promise<void>): Promise<void> => {
    const run = writeQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        await write();
        bumpVersion(await reloadSpine());
      });
    writeQueueRef.current = run;
    return run;
  };
  // AI đang chạy (bước của tab này, bước người khác đang chạy, đang đọc file đính kèm) ⇒ thẻ quyết khoá theo cùng điều kiện
  const runOrUploadActive = runner.state.busy || stepRunningElsewhere || ws.uploadingAttachments;
  const aiWorking = runOrUploadActive || referenceReading !== null;
  const tFlagMenu = useTranslations("workspace.document.flagMenu");
  /** Popup nút cờ (dự án import): vì sao chưa giải quyết lần lượt được - AI đang chạy, hoặc CR đang chờ trả lời câu hỏi. */
  const queueBlockedReason = aiWorking || crChat.busy !== null ? tFlagMenu("aiBusy") : crAsking ? tFlagMenu("asking") : null;
  /** Dự án import: bấm nút cờ ở đầu tài liệu ⇒ mở Kiểm & chốt, cuộn tới phần cờ màu đó (`at` đổi mỗi lần bấm). */
  const [flagsFocus, setFlagsFocus] = useState<FlagsFocus | null>(null);
  const openFlags = (level: FlagsFocus["level"], sectionId?: string) => {
    setRightPanel("tools");
    setFlagsFocus({ level, at: Date.now(), ...(sectionId ? { sectionId } : {}) });
  };
  /** Số cờ ở tiêu đề một mục (mode 1): mục có cờ đỏ đang mở ⇒ tới phần cờ đỏ, không thì mở đúng nhóm mục đó ở cờ vàng. */
  const openSectionFlags = (sectionId: string) => {
    const hasRed = (spine?.flags ?? []).some((f) => f.section_id === sectionId && f.level === "red" && !f.resolved_at && !f.waived_by_user);
    openFlags(hasRed ? "red" : "yellow", sectionId);
  };
  /**
   * Bấm một cờ ở Kiểm & chốt: bôi ngay phần tử bị cờ, rồi hỏi BE các chỗ nhắc tới nó (cùng cách tìm của bước tìm vị trí CR,
   * không credit) để bôi thêm. Trả số chỗ nhắc tới ngoài chính phần tử; lỗi ⇒ `null` (vẫn giữ phần đã bôi).
   */
  const showFlag = async (flag: { id: string; target_id?: string | null; section_id?: string | null }): Promise<number | null> => {
    showFlagInDocument(flag);
    try {
      const res = await getFlagRelated(projectId, flag.id);
      const data = res.data;
      if (!data) return null;
      showFlagInDocument(flag, data.locations.map((l) => l.path));
      return data.locations.filter((l) => !l.is_target).length;
    } catch {
      return null;
    }
  };
  const resolveQueue = useResolveQueue({
    projectId,
    queue: pendingQueue.queue,
    loading: pendingQueue.loading,
    reloadQueue: pendingQueue.reload,
    spine,
    flags,
    enabled: pendingQueueEnabled,
    // Chế độ 1: AI đang chạy bước của change request (làm rõ, đề xuất, kiểm) hoặc CR đang chờ trả lời câu hỏi cũng khoá thẻ
    locked: aiWorking || (mode1 && (crChat.busy !== null || crAsking)),
    mode1,
    // Một CR chạy một lúc: CR của mình chưa xong (kể cả đang chờ chọn nguồn) hoặc gói chờ Lead ⇒ chưa tạo CR mới
    crLock: !mode1
      ? null
      : crChat.draftLocked
        ? { reason: "package" }
        : // Còn đang tải CR mở của mình thì chưa biết có CR chạy không ⇒ khoá tới khi biết
          crChat.loading || crChat.detail || crChat.pending !== null
          ? { reason: "running", crId: crChat.detail?.change_request.cr_id ?? null }
          : null,
    requester: ws.user?.name?.trim() || ws.user?.email || "",
    yielded: runner.state.status === "needs_input" || runner.state.status === "gate_ready",
    excludeIds: gateAssumptionIds,
    sectionName: panelSectionName,
    handlers: {
      submitOps,
      decideAssumption: applyAssumptionDecision,
      markPlaceholder,
      keepFlag: (flagId, reason) => queueFlagWrite(() => handleFlagKeep(flagId, reason)),
      waiveFlag: (flagId, reason) => queueFlagWrite(() => handleFlagWaive(flagId, reason)),
      // Cờ đoạn nghi chữ hướng dẫn của mẫu: xoá đoạn đổi nội dung tài liệu ⇒ đọc lại Spine (bản làm việc / cờ theo version mới)
      removeGuidance: (flagId) =>
        queueFlagWrite(async () => {
          const res = await removeGuidance(projectId, flagId);
          if (res.data?.record_id) setGuidanceUndo({ recordId: res.data.record_id, busy: false });
          void reloadProgress();
          // Đoạn bị xoá khỏi bản làm việc ⇒ tải lại pane tài liệu (đọc Spine không tự tải lại tài liệu)
          setDocumentRefreshToken((v) => v + 1);
        }),
      keepGuidance: (flagId) =>
        queueFlagWrite(async () => {
          await keepGuidance(projectId, flagId);
          void reloadProgress();
        }),
      startEditing: (prefill) => {
        if (editDisabledReason) {
          setToast(editDisabledReason);
          return false;
        }
        startEditing(prefill);
        return true;
      },
      postChatLine: (text) => ws.appendLocalMessage(text, viewedStep ?? null, "ai"),
      showSection,
      // FLF-519: nhóm cờ thành chip trong ô chat (như "Tạo CR" ở panel cờ); người dùng gõ hướng sửa hoặc để trống rồi gửi
      createCrFromFlags: mode1
        ? (req) => {
            if (editDisabledReason) {
              setToast(editDisabledReason);
              return false;
            }
            const chips = req.flag_ids.map((id) => flagChip(id, flags, req.flag_messages?.[id]));
            // Đang có CR mở: chip chỉ dành cho CR sắp tạo ⇒ dán nội dung cờ vào ô gõ (gửi đi là bổ sung CR đang mở)
            if (crChat.detail) {
              startEditing(chips.map((f) => f.text ?? f.title).join("\n"));
              return true;
            }
            crChat.startFromFlags(chips, req.requester);
            startEditing(req.text);
            return true;
          }
        : undefined,
    },
  });
  /** Còn nhóm cờ vàng trong hàng và không bị khoá (AI chạy / CR đang hỏi) ⇒ có nút "Giải quyết lần lượt" ở Kiểm & chốt. */
  const yellowResolvable = mode1 && ws.canEdit && resolveQueue.levelGroups.yellow > 0 && queueBlockedReason === null;
  const redResolvable = mode1 && ws.canEdit && resolveQueue.levelGroups.red > 0 && queueBlockedReason === null;

  if (!ws.ready) return <WorkspaceLoading projectId={projectId} />;

  // FLF-519: chip trong ô chat - cờ của CR sắp tạo (chỉ trước khi gửi) và "Đang trả lời" khi soạn lại một đề xuất
  const redraftLoc = crChat.redraftFor ? crChat.detail?.locations.find((l) => l.location_id === crChat.redraftFor) : undefined;
  const beforeSend = crChat.detail === null && crChat.pending === null;
  const composerChips = (
    <ComposerChips
      flags={beforeSend ? (crChat.prefill?.flags ?? []) : []}
      onRemoveFlag={crChat.removePrefillFlag}
      removedAll={beforeSend && !!crChat.prefill?.flagsRemoved}
      reply={redraftLoc ? { title: locShortName(redraftLoc), onCancel: crChat.cancelRedraft } : null}
    />
  );

  /** FLF-244: phiên phụ chỉ hỏi đáp + lệnh sửa — thẻ hỏi, thẻ cổng, tiến trình bước chỉ hiện ở phiên chính. */
  const onPipelineSession = ws.isPipelineActive;
  /** FLF-244: Viewer chỉ đọc — ẩn ô nhập, thẻ hỏi, thẻ cổng và mọi nút chạy bước (BE cũng chặn 403). */
  const canEdit = ws.canEdit;
  /** "Quyết trong chat" ở tab Chờ quyết: mở thẻ đúng việc; panel đang chiếm chỗ của khung chat (màn hẹp) thì đóng lại. */
  const decideInChat = (key: string) => {
    resolveQueue.openItem(key);
    if (narrow) setRightPanel(null);
  };
  /** Đổi mẫu cần baseline: mode 1, hoặc dự án mode 2 đã có baseline (chưa kịp chuyển mode / đang chờ Lead duyệt). */
  const canChangeTemplate = mode1 || (spine?.baselines.length ?? 0) > 0;
  /** FLF-278: dự án theo mẫu bắt buộc (FLF-335) — mục riêng của mẫu còn trống có nút "Nhờ AI soạn". */
  const requiredTemplate = ws.project?.template_intent === "fixed";
  const gate = onPipelineSession && runner.state.status === "gate_ready" ? runner.state.gate : null;
  const reviewMode: ReviewMode = spine?.project.review_mode ?? "balanced";
  /**
   * BUG-30: panel SRS và bản xuất phải mang TÊN HỆ THỐNG tiếng Anh đã chốt (`system_name`), không phải
   * tên dự án tiếng Việt user gõ lúc tạo. Chưa chốt tên thì mới rơi về tên dự án.
   */
  const documentName = spine?.project.system_name?.trim() || ws.project?.name;
  /**
   * BUG-03: vòng S-5 của màn đang để trống — panel Tiến độ mở lại được, thay vì khoá cứng 5 bước.
   * Chỉ S-5.1 là chỗ vào: chạy nó đưa màn về `in_progress` và các bước còn lại tự tới lượt.
   */
  const reopenableStepIds = new Set([
    ...(spine?.screens ?? []).filter((screen) => screen.detail_status === "placeholder").map((screen) => `S-5.1@${screen.id}`),
    // Section đã cũ: cờ chỉ về step sở hữu, và step đó chạy lại được dù đã chốt (BE cho phép). Không mở
    // đường này thì cờ đỏ chặn baseline chỉ còn nước Waive.
    ...flags
      .filter((f) => !f.resolved_at && (f.rule_id === "section_stale_at_baseline" || f.rule_id === "section_awaiting_reaccept"))
      .map((f) => f.remediation_step)
  ]);
  const reopenable = viewedStep !== null && reopenableStepIds.has(viewedStep);
  /**
   * Mục đã cũ mà bước đang xem phải làm mới. Bấm › ở panel "Cần bạn duyệt lại" chỉ đổi bước đang xem — không có
   * thẻ này thì khung chat vẫn là lịch sử cũ, không nói phải làm gì, và chip "Sửa tài liệu" đang bật còn biến câu
   * gõ vào thành lệnh sửa thay vì chạy lại bước.
   */
  const staleSectionsOfViewed = [
    ...new Set(
      flags
        .filter(
          (f) =>
            !f.resolved_at &&
            f.remediation_step === viewedStep &&
            (f.rule_id === "section_stale_at_baseline" || f.rule_id === "section_awaiting_reaccept")
        )
        .map((f) => f.section_id)
    ),
  ];
  // "Đúng rồi, đi tiếp" chỉ xác nhận giả định mà tin của cổng này đã nói; phần còn lại dành cho danh sách rà (B-2.1 / S-9.1)
  const spokenAssumptions = runner.state.phaseGate ? runner.state.phaseGate.new_assumptions : gate?.payload?.new_assumptions;
  const settledAssumptionIds = new Set((spine?.assumptions ?? []).filter((a) => a.status !== "unconfirmed").map((a) => a.id));

  /**
   * Thao tác ở cổng duyệt như một lượt của user trong lịch sử. Đồng ý / làm lại giữ đúng câu BE ghi transcript (hiện ra
   * theo ngôn ngữ giao diện qua `displayUserText`); câu thay cho ghi chú trống theo ngôn ngữ giao diện.
   */
  const gateActionText = (action: GateAction, note?: string): string => {
    const text = (note ?? "").trim();
    switch (action) {
      case "accept":
        return ACCEPT_USER_TEXT;
      case "regenerate":
        return REGENERATE_USER_TEXT;
      case "revision":
        return text || t("userText.wantEdit");
      case "accept_as_is":
        return text ? t("userText.acceptAsIs", { note: text }) : t("userText.acceptAsIsEmpty");
    }
  };

  /**
   * Gửi một lệnh của cổng chốt. Dùng chung cho chip trên thẻ cổng và cho một tiếng "ừ" gõ ở ô chat — hai lối
   * phải ghi cùng một dấu vết vào khung chat, nếu không đọc lại lịch sử sẽ thấy hai kiểu khác nhau cho cùng
   * một hành động.
   *
   * Hiện ngay như một lượt của user (gate có thể chờ cả chuỗi bước sau chạy xong mới trả về); không thành thì gỡ.
   * Thẻ cổng dựng từ lượt chạy đang sống nên chốt xong là biến mất: tin cổng phải ở lại khung chat ngay trước
   * thao tác vừa bấm, đúng thứ tự BE ghi transcript — thiếu nó thì đọc lại chỉ thấy "Đúng rồi, đi tiếp" một mình.
   */
  const submitGateAction = (action: GateAction, note?: string): void => {
    // FLF-400: lần duyệt trước còn đang gửi ⇒ bấm lại không hiện thêm tin, không gửi lần hai
    if (runner.locked("gate")) return;
    const spoken = runner.state.phaseGate ? runner.state.phaseGate.message_vi : gate?.payload?.message_vi;
    const said = gateActionText(action, note);
    if (spoken) ws.appendLocalMessage(spoken, runnerStep, "ai");
    ws.appendLocalMessage(said, runnerStep);
    void runner.gate(action, note).then((outcome) => {
      if (outcome === "ok") {
        // FLF-318: Accept S-9.5 là ký baseline ⇒ dự án có thể đã sang mode 1
        if (runnerStep?.startsWith("S-9.5")) signalProjectModeMaybeChanged();
        return;
      }
      ws.dropLocalMessage(said);
      if (spoken) ws.dropLocalMessage(spoken, "ai");
    });
  };

  // 422 BASELINE_BLOCKED khi Accept ở S-9.5: danh sách cờ đang chặn đi kèm trong `meta.flags` (BUG-01)
  const blockingFlags: BlockingFlag[] | undefined =
    runner.state.error?.code === "BASELINE_BLOCKED" && Array.isArray(runner.state.error.meta?.flags)
      ? (runner.state.error.meta.flags as BlockingFlag[])
      : undefined;
  // 422 SUSPECTED_FLAGS_UNACKNOWLEDGED khi Lead Accept ở S-9.5: cờ nghi sai nghiệp vụ chưa xác nhận đi kèm trong `meta.flags`
  const suspectedFlags: BlockingFlag[] | undefined =
    runner.state.error?.code === "SUSPECTED_FLAGS_UNACKNOWLEDGED" && Array.isArray(runner.state.error.meta?.flags)
      ? (runner.state.error.meta.flags as BlockingFlag[])
      : undefined;
  // Cờ MỚI của lượt này: BE chỉ báo số cờ đỏ/vàng tăng thêm (`red_delta`/`yellow_delta`), nên lấy chừng ấy cờ mở mới nhất.
  // Giả định chưa xác nhận đã có chip "Đúng rồi, đi tiếp" lo, không nêu lần hai ở đây.
  const gateFlagDelta = runner.state.phaseGate?.flags ?? gate?.payload?.flags;
  // FLF-411 #19: chỉ cờ của mục mà bước (hoặc giai đoạn) của cổng sở hữu — không lấy cờ mới nhất của cả tài liệu
  const gateScope = {
    stepId: runner.state.phaseGate?.step_id ?? runnerStep,
    phase: runner.state.phaseGate?.phase ?? null,
    stepIds: runner.state.phaseGate?.steps.map((s) => s.step_id),
  };
  const newestOpenFlags = (level: "red" | "yellow", count: number) =>
    flags
      .filter(
        (f) =>
          f.level === level &&
          !f.resolved_at &&
          (level === "red" || !f.waived_by_user) &&
          f.rule_id !== "unconfirmed_assumption" &&
          isFlagInGateScope(f, gateScope)
      )
      .sort((a, b) => b.opened_at_version - a.opened_at_version)
      .slice(0, Math.max(0, count));
  const newGateFlags: GateNewFlag[] =
    mode1 || !gate || !gateFlagDelta
      ? []
      : [...newestOpenFlags("red", gateFlagDelta.red_delta), ...newestOpenFlags("yellow", gateFlagDelta.yellow_delta)]
          .slice(0, MAX_GATE_FLAGS)
          .map((f) => ({
            id: f.id,
            level: f.level === "red" ? "red" : "yellow",
            message: readableMessage(f.message, f.section_id, panelSectionNames.get(f.section_id)),
            waivable: isFlagWaivable(f.rule_id),
          }));
  const viewingAccepted = viewedSummary?.status === "accepted" && viewedStep !== runnerStep && !reopenable;
  // Lượt hỏi: câu mở trả lời bằng ô chat, câu có lựa chọn ở thẻ. Id Q1… lặp lại giữa các step nên khoá gồm cả step.
  const questionSetKey = `${runner.state.stepId ?? ""}|${runner.state.questions.map((q) => `${q.id}:${q.text}`).join("|")}`;
  // FLF-398: đang tải tệp đính kèm cũng là đang bận — gửi lần nữa lúc này sẽ chạy bước chồng lên lượt đang tải
  /**
   * Bước đang xem là bước tới lượt và chưa có lượt chạy nào — gõ chat là chạy (FLF-221). Gồm cả bước tới lượt đang
   * `revision_requested` (bị mở lại, hoà giải): thiếu nó thì tin nhắn rơi vào hỏi đáp thường, AI chỉ trả lời "xem như
   * đã duyệt" mà bước không bao giờ chạy lại được.
   */
  const stepNotStarted =
    runner.state.status === "idle" &&
    viewedStep !== null &&
    viewedStep === currentStep &&
    !viewingAccepted &&
    (viewedSummary === undefined || viewedSummary.status === "pending" || viewedSummary.status === "revision_requested");
  /** FLF-489: bước chạy lại vừa duyệt xong, quy trình dừng; bước tới lượt chưa chốt, runner rảnh. Phủ cả bước tới lượt đang dở. */
  const rerunStopped =
    afterRerun !== null && runner.state.status === "idle" && viewedStep !== null && viewedStep === currentStep && afterRerun.next === currentStep && !viewingAccepted;
  /** Mở đầu project mới: B-0.1 chưa chạy, phiên pipeline chưa có tin nhắn, Spine chưa có ghi chú Brief. */
  const showOpening =
    !mode1 &&
    canEdit &&
    onPipelineSession &&
    stepNotStarted &&
    currentStep === "B-0.1" &&
    (ws.activeSession?.messages.length ?? 0) === 0 &&
    (spine?.addendum.length ?? 0) === 0 &&
    // FLF-461: đã có đầu vào từ file ⇒ AI tự mở lời (flow2AutoStart), không bắt kể lại ý tưởng
    !startsFromFile({ hasImportState: !!ws.project?.import_state, hasSystemNameFromFile: !!spine?.project.system_name?.trim() });

  /** FLF-432: thẻ "Tiếp tục" — bước tới lượt chưa chạy, không lượt nào đang chạy, phiên đã có hội thoại (`continue-card.ts`). */
  const showContinueCard = canShowContinueCard({
    mode1,
    canEdit,
    onPipelineSession,
    stepNotStarted,
    aiWorking,
    showOpening,
    sessionMessages: ws.activeSession?.messages.length ?? 0,
    afterRerun: rerunStopped,
  });

  /**
   * FLF-416 (BF §3.1.2): dự án vừa sang Luồng 2 từ file upload (chế độ 3 SRS viết dở / chế độ 4 bổ sung theo mẫu chuẩn) —
   * phần đã có trong file là đầu vào Brief ⇒ AI tự mở lời, chỉ hỏi phần thiếu, không chờ người dùng gõ trước. Khung mẫu
   * trống (chưa có tên hệ thống từ file) vẫn chờ người dùng kể ý tưởng.
   */
  const flow2AutoStart =
    !mode1 &&
    canEdit &&
    onPipelineSession &&
    stepNotStarted &&
    // Không tính lúc đọc tài liệu tham khảo: đó là một phần của chính lượt tự chạy này, tính vào thì đọc xong lại tự chạy lần nữa
    !runOrUploadActive &&
    !!ws.project?.import_state &&
    // Đợi phiên pipeline + Spine tải xong — chạy sớm hơn thì runner báo "phiên chỉ để hỏi đáp" (NOT_PIPELINE_SESSION)
    !!(ws.pipelineSession?._id ?? (ws.isPipelineActive ? ws.activeSession?._id : null)) &&
    getBaseVersion() !== null &&
    isFlow2OpeningStep(currentStep) &&
    (ws.activeSession?.messages.length ?? 0) === 0 &&
    !!spine?.project.system_name?.trim();

  /**
   * Ô chat là nút chạy (FLF-221). Bật "Sửa tài liệu" thì ChatPane đã đưa sang lệnh sửa trước khi tới đây. Còn lại xét
   * theo thứ tự: AI đang làm ⇒ khoá; đang chờ trả lời ⇒ `/answer` kèm tin (và câu đã chọn trên thẻ); ở cổng ⇒ yêu cầu
   * sửa (không bao giờ tự duyệt); bước tới lượt chưa chạy ⇒ chạy cả giai đoạn với tin làm lời mở; còn lại ⇒ hỏi đáp.
   * Đính kèm được tải lên trước; chữ chỉ rời ô chat khi lượt chạy đã mở (lỗi 409 không làm mất chữ).
   */
  /**
   * Lời AI của lượt hỏi đang chờ: sống thì từ SSE (`elicitText`), sau reload thì là tin AI cuối của lịch sử (BE ghi lời đáp
   * vào transcript của bước). Gộp nó với câu hỏi thành MỘT bong bóng, và ẩn bản trong lịch sử cho khỏi hiện hai lần.
   */
  const lastChatMessage = ws.activeSession?.messages.at(-1);
  const trailingAskReply =
    !mode1 && onPipelineSession && runner.state.status === "needs_input" && lastChatMessage?.role === "ai"
      ? replyOfAsk(lastChatMessage.content)
      : null;
  const askReply = runner.state.elicitText || trailingAskReply || "";
  const openQuestions = splitQuestions(runner.state.questions, askReply).listed;

  /**
   * Lượt hỏi tới qua SSE nên chưa có trong lịch sử trên màn hình — trả lời xong là thẻ hỏi đóng và câu hỏi biến mất theo.
   * Chèn nó (lời đáp + câu hỏi, đúng dạng BE ghi transcript) vào lịch sử ngay trước câu trả lời. Đã có ⇒ bỏ qua.
   */
  const keepAskInHistory = () => {
    if (trailingAskReply !== null || runner.state.questions.length === 0) return;
    // Đúng dạng BE `askTranscript`: giữ mọi câu theo thứ tự (để đáp án đánh số ghép đúng câu), câu mở `inline` mang cờ để bong
    // bóng không liệt kê lại câu lời AI đã hỏi
    const content = JSON.stringify({
      reply: askReply,
      questions: runner.state.questions.map((q) => ({ question: q.text, ...(q.inline && !(q.options ?? []).length ? { inline: true } : {}) })),
    });
    ws.appendLocalMessage(content, runner.state.stepId, "ai");
  };

  /**
   * Câu trả lời trên thẻ vào lịch sử ngay: MỘT bong bóng, mỗi đáp án một dòng, chữ gõ ở ô chat (`typed`) nối ngay sau —
   * câu hỏi đã nằm ở tin AI ngay trên. Đúng dạng BE ghi transcript: có câu bỏ qua ⇒ dòng `n. đáp án` theo vị trí câu hỏi.
   */
  const showCardAnswers = (answers: readonly StepAnswer[], typed = "") => {
    const asked = runner.state.questions;
    const texts = answers
      .map((a) => ({ pos: asked.findIndex((q) => q.id === a.question_id), text: (Array.isArray(a.answer) ? a.answer.join(", ") : a.answer).trim() }))
      .filter((x) => x.text !== "");
    const numbered = asked.length > 1 && texts.every((x) => x.pos >= 0) && (texts.length !== asked.length || texts.some((x, i) => x.pos !== i));
    const lines = [...texts.map((x) => (numbered ? `${x.pos + 1}. ${x.text}` : x.text)), typed.trim()].filter((line) => line !== "");
    if (lines.length === 0) return;
    ws.appendLocalMessage(lines.join("\n"), runner.state.stepId);
  };

  /** Chip "Sửa theo đề xuất" của một cờ mới: gửi yêu cầu sửa nêu đúng vấn đề đó, như user tự gõ ở ô chat. */
  const fixFlagByChat = (flag: GateNewFlag) => {
    if (!runnerStep || runner.locked("gate")) return;
    const said = t("userText.fixFlag", { message: flag.message });
    ws.appendLocalMessage(said, runnerStep);
    void runner.gate("revision", said).then((outcome) => {
      if (outcome !== "ok") ws.dropLocalMessage(said);
    });
  };

  /** Mở hộp "Dịch tài liệu"; `status` đã đọc sẵn thì hộp khỏi đọc lại lần đầu. */
  const openTranslate = (status?: TranslationStatus) => {
    setTranslateStatus(status);
    setTranslateOpen(true);
  };

  /**
   * FLF-265 §3.7 (D15): câu gõ là lệnh đổi ngôn ngữ tài liệu ⇒ KHÔNG gửi cho AI (dù là tin chat, lượt chạy bước hay lệnh
   * sửa) — AI sẽ viết lại chữ Spine sang ngôn ngữ khác, trong khi Spine phải giữ tiếng Anh và bản dịch nằm ở lớp overlay.
   * Hiện thẻ xác nhận trong chat thay vào. Viewer / câu không phải lệnh ⇒ `false`, nơi gọi gửi như cũ.
   * Đính kèm đang chờ được giữ nguyên trong ô chat (chưa tải lên): "Gửi như tin nhắn" mang chúng đi cùng câu, còn đổi
   * ngôn ngữ thì chúng ở lại cho tin nhắn kế tiếp.
   */
  const interceptLanguageCommand = (text: string, via: LanguageCommandState["via"], intent?: RunIntent): boolean => {
    const target = parseLanguageCommand(text);
    // FLF-318: dự án tạo SRS đã chốt baseline chạy ở mode 1 nhưng không phải dự án tải file lên ⇒ vẫn đổi được ngôn ngữ
    const languageLocked = isDocumentLanguageLocked(ws.project, mode1);
    const kind = languageCommandOutcome({ target, canEdit, mode1: languageLocked, current: documentLanguage });
    if (target === null || kind === "send") return false;
    const id = ++languageCommandSeq.current;
    ws.setInputMessage("");
    setLanguageCommand({ id, kind, text: text.trim(), target, via, ...(intent ? { intent } : {}), status: null, busy: false, error: null });
    // Đã ở đúng ngôn ngữ mà khác ngôn ngữ gốc: đọc ước tính để mời dịch nốt phần còn thiếu (lỗi ⇒ thẻ không có nút đó)
    if (kind === "same" && target !== MODE2_SOURCE_LANGUAGE) {
      void getTranslationStatus(projectId).then(
        (res) => setLanguageCommand((prev) => (prev?.id === id && res.data ? { ...prev, status: res.data } : prev)),
        () => undefined
      );
    }
    return true;
  };

  /** Lệnh sửa (chip "Sửa tài liệu") cũng đi qua bước chặn — lệnh dịch không được thành một lệnh sửa gửi cho AI. */
  /** FLF-457: nút Lưu làm tham khảo trên màn khác biệt, đúng đường "Thêm tài liệu" (báo credit đọc file trước, hỏi bản mới). */
  const saveReuploadAsReference = async (file: File) => {
    if (!(await confirmAttachments([file]))) return;
    await ws.uploadDocuments([file]);
  };

  const sendEditInstruction = async (text: string) => {
    if (editSendLockRef.current) return;
    editSendLockRef.current = true;
    setEditMode(false);
    try {
      await routeEditInstruction(text);
    } finally {
      editSendLockRef.current = false;
    }
  };

  const routeEditInstruction = async (text: string) => {
    if (interceptLanguageCommand(text, "edit")) return;
    if (!mode1) return submitEditInstruction(text);
    // Lệnh sửa mới (thêm / sửa / xoá bất cứ gì) ⇒ thẻ "CR-xxx đã ghi vào bản nháp" của CR trước không còn là việc đang làm
    crChat.clearSent();
    // FLF-318: chưa có CR đang mở mà lệnh là thêm / xoá use case (hoặc đang trả lời câu hỏi của lệnh đó) ⇒ đi đúng vòng hỏi
    // đáp + bản xem trước như trước baseline (màn riêng / popup, ai xử lý, giữ / bỏ use case đề xuất, xoá cả luồng); xong
    // thì "Tạo change request" mang bản xem trước đó. Lệnh khác vẫn mở CR thẳng trong chat như cũ.
    // CR tạo từ cờ (có chip) không đi vòng thêm / xoá use case: vòng đó không mang flag_ids
    const fromFlagChips = (crChat.prefill?.flags?.length ?? 0) > 0;
    if (!crChat.detail && crChat.pending === null && !fromFlagChips && (useCaseTurnsRef.current || editUseCaseIntent(text))) {
      useCaseTurnsRef.current = [...(useCaseTurnsRef.current ?? []), text.trim()];
      return submitEditInstruction(text);
    }
    // §3.6: file đính kèm cùng lệnh vào kho tài liệu tham khảo (mọi chế độ) — đúng đường của chat: báo credit đọc file trước, tải xong
    // mới mở CR; file trông như SRS thì hiện gợi ý cập nhật phiên bản
    if (ws.pendingAttachments.length) {
      if (!(await confirmAttachments(ws.pendingAttachments))) return;
      if (!(await ws.uploadPendingAttachments())) return;
    }
    // "hoàn tác CR-xxx" khi chưa có CR đang mở ⇒ tạo CR hoàn tác (CR mới, đi đủ các bước kiểm như CR thường)
    const revertOf = crChat.detail ? null : parseRevertIntent(text);
    if (revertOf) {
      void crChat.revert(revertOf, ws.user?.name ?? "");
      return;
    }
    void crChat.send(text);
  };

  /** "Gửi như tin nhắn": đúng câu đã gõ, đúng đường ban đầu, bỏ qua bước chặn. */
  const sendLanguageCommandAsMessage = () => {
    if (!languageCommand) return;
    const { text, via, intent } = languageCommand;
    setLanguageCommand(null);
    if (via === "chat") void sendFromChat(text, intent, true);
    else if (mode1) void crChat.send(text);
    else submitEditInstruction(text);
  };

  /** Đóng thẻ không làm gì: trả câu về ô chat (nếu ô đang trống) để user sửa lại. */
  const dismissLanguageCommand = () => {
    if (!languageCommand) return;
    if (!ws.inputMessage.trim()) ws.setInputMessage(languageCommand.text);
    setLanguageCommand(null);
  };

  /**
   * "Đồng ý": `PATCH document-language` ⇒ project mới vào workspace (chip + khoá tải lại tài liệu đổi theo) ⇒ đích khác
   * ngôn ngữ gốc và còn mục chưa dịch thì mở hộp "Dịch tài liệu" với ước tính vừa đọc (user xác nhận credit ở đó).
   */
  const confirmLanguageSwitch = async () => {
    const command = languageCommand;
    if (!command || command.kind !== "switch") return;
    setLanguageCommand({ ...command, busy: true, error: null });
    try {
      const res = await setDocumentLanguage(projectId, command.target);
      const next = res.data ?? (ws.project ? { ...ws.project, documentLanguage: command.target } : null);
      if (next) ws.replaceProject(next);
    } catch (err) {
      setLanguageCommand((prev) =>
        prev?.id === command.id ? { ...prev, busy: false, error: userErrorMessage(err, t("page.languageSwitchFailed")) } : prev
      );
      return;
    }
    setLanguageCommand((prev) => (prev?.id === command.id ? null : prev));
    setDocumentRefreshToken((v) => v + 1);
    setToast(t("toasts.languageSwitched", { language: tLanguage(command.target) }));
    if (command.target === MODE2_SOURCE_LANGUAGE) return;
    const status = await getTranslationStatus(projectId).then(
      (res) => res.data,
      () => null
    );
    if (status && status.missing > 0) openTranslate(status);
  };

  /**
   * Tin chat thường mà BE nhận là lệnh sửa ("Bổ sung: …") trả kèm bản xem trước ⇒ mở thẻ sửa với nút Áp dụng. Trước đây
   * chat chỉ hiện "…bấm Áp dụng để ghi" mà không có nút nào (E2E FAP #4).
   */
  const sendChat = async (custom?: string) => {
    const instruction = (custom ?? ws.inputMessage).trim();
    const data = await ws.sendMessage(currentStep, custom);
    const preview = chatChangePreview(data);
    if (!preview) return;
    // Mức duyệt cho tự ghi: BE đã ghi lệnh gõ trong chat — không có thẻ xác nhận
    if (preview.auto_applied) {
      await onAutoApplied(preview, instruction);
      if (activeSessionId) void reloadActiveSession(activeSessionId);
      return;
    }
    pendingInstructionRef.current = instruction;
    changes.adoptPreview(preview, instruction);
    setAppliedEdit(null);
    setEditDetailOpen(false);
    setEditCardOpen(true);
  };

  const sendFromChat = async (custom?: string, intent?: RunIntent, asMessage = false) => {
    if (chatSendLockRef.current) return;
    const token = {};
    chatSendLockRef.current = token;
    const release = () => {
      if (chatSendLockRef.current === token) chatSendLockRef.current = null;
    };
    try {
      await routeFromChat(release, custom, intent, asMessage);
    } finally {
      release();
    }
  };

  /** `release`: nhả khoá chat ngay khi đã giao lượt cho runner (runner giữ khoá riêng của nó). */
  const routeFromChat = async (release: () => void, custom?: string, intent?: RunIntent, asMessage = false) => {
    // FLF-265 §3.7: chặn lệnh đổi ngôn ngữ tài liệu trước MỌI nhánh gửi (mode 1, phiên phụ, trả lời, cổng, chạy bước)
    if (!asMessage && interceptLanguageCommand(custom ?? ws.inputMessage, "chat", intent)) return;
    // FLF-279 §1.2: BE xử lý lượt tri thức TRƯỚC lượt chờ trả lời của step và trước lệnh sửa, và chốt
    // 409 CHANGE_REQUIRES_CR của mode 1 không áp. Rẽ ở đây để FE theo đúng thứ tự đó — đặt muộn hơn thì
    // ở mode 1 câu hỏi bị đẩy vào CR, còn ở `needs_input` nó bị tính là câu trả lời của bước.
    //
    // `intent` / `asMessage` là các lối gửi do code dựng (chip mở đầu, lệnh đổi ngôn ngữ gửi lại thành
    // tin): chúng mang ý định riêng, không phải câu user gõ để hỏi, nên không đi nhánh này.
    if (knowledgeMode && !asMessage && intent === undefined) {
      // Hợp đồng chỉ cho lượt tri thức đi trước lượt CHỜ trả lời; nó không nói gì về lúc step đang
      // chạy. Gửi lúc đó thì `onFinish` thay cả session bằng bản BE và các tin runner vừa chèn tại chỗ
      // biến mất khỏi khung chat.
      if (aiWorking) {
        setToast(t("toasts.aiBusyAsk"));
        return;
      }
      // Chip tự tắt sau một lượt: mỗi lượt BE chỉ nhận một câu hỏi và không đọc lịch sử chat.
      setKnowledgeMode(false);
      return void (await ws.sendMessage(currentStep, custom, { knowledge: true }));
    }
    if (mode1) {
      const instruction = (custom ?? ws.inputMessage).trim();
      const preview = chatChangePreview(await ws.sendMessage(currentStep, custom));
      if (!preview) return;
      // BE nhận tin chat thường là lệnh sửa (vd trả lời câu hỏi làm rõ của lệnh xoá use case) và trả bản xem trước ⇒
      // mở thẻ có "Tạo change request" như lối lệnh sửa; không thì chỉ còn tin "bấm Tạo change request" mà không có nút
      if (useCaseTurnsRef.current) useCaseTurnsRef.current = [...useCaseTurnsRef.current, instruction];
      else if (editUseCaseIntent(instruction)) useCaseTurnsRef.current = [instruction];
      pendingInstructionRef.current = instruction;
      changes.adoptPreview(preview, instruction);
      setAppliedEdit(null);
      setEditDetailOpen(false);
      setEditCardOpen(true);
      return;
    }
    // FLF-244: phiên phụ là phiên hỏi đáp — không đụng step runner (BE chặn run/answer/gate ngoài phiên chính)
    if (!onPipelineSession) return sendChat(custom);
    if (aiWorking) {
      setToast(t("toasts.aiBusyChat"));
      return;
    }
    const raw = (custom ?? ws.inputMessage).trim();
    const status = runner.state.status;
    // FLF-432 (QLHS #7): lượt trước bị gián đoạn (BE khởi động lại) ⇒ tin nhắn chạy lại bước tới lượt, không rơi vào hỏi
    // đáp thường (AI trả lời như bước vẫn đang chạy, bước không bao giờ tiến)
    const resumable = status === "interrupted" && viewedStep !== null && viewedStep === currentStep;
    const toRun = stepNotStarted || resumable || (reopenable && status === "idle");
    if (status !== "needs_input" && status !== "gate_ready" && !toRun) return sendChat(custom);
    if (!(await ws.uploadPendingAttachments())) return;
    const text = raw || t("session.attachmentOnly");

    // Không có nút bật chế độ sửa: câu gõ lúc bước đang hỏi / bước tới lượt sắp chạy mà rõ là lệnh sửa phần bước này không viết
    // ("thêm thông báo vào mục 5.3") ⇒ đi đường sửa tài liệu (xem trước + Áp dụng), không thành câu trả lời / lời nhắn của bước.
    // Cổng chốt đã có nhánh riêng bên dưới; lối gửi do code dựng (chip, `intent`) và câu kèm đáp án chọn trên thẻ không rẽ.
    if (custom === undefined && intent === undefined && raw && status !== "gate_ready") {
      const pickedOnCard = cardAnswers.key === questionSetKey && cardAnswers.answers.length > 0;
      const stepOfText = status === "needs_input" ? runner.state.stepId : viewedStep;
      if (!pickedOnCard && gateEditRoute(raw, stepOfText, undefined) === "otherSection") {
        ws.setInputMessage("");
        setToast(t("toasts.gateEditOtherSection"));
        release();
        submitEditInstruction(raw);
        return;
      }
    }

    if (status === "needs_input") {
      // Câu trả lời trước còn đang gửi (lần bấm thứ hai đọc state cũ) ⇒ không hiện thêm tin, không gửi lần hai
      if (runner.locked("answer")) return;
      const onCard = cardAnswers.key === questionSetKey ? cardAnswers.answers : [];
      setCardAnswers({ key: "", answers: [] });
      ws.setInputMessage("");
      keepAskInHistory();
      showCardAnswers(onCard, text);
      const turn = runner.answer(onCard, text);
      release();
      await turn;
      return;
    }
    if (status === "gate_ready") {
      ws.setInputMessage("");
      // Tin cổng mời duyệt bằng lời ("ổn thì mình đi tiếp nhé") nên trả lời bằng chữ là chuyện tự nhiên. Một
      // tiếng "ừ" phải chốt bước, không phải bắt AI soạn lại: gửi nó đi là `revision` thì mỗi lần user xác
      // nhận lại tốn một lượt gọi model và mở ra đúng cái cổng vừa rồi — vòng lặp không lối ra.
      if (isGateApproval(text)) {
        if (!gate?.actions.includes("accept")) {
          setToast(t("toasts.gateBlocked"));
          return;
        }
        // Đúng đường của chip Duyệt: xác nhận giả định tin cổng đã nói trước, rồi mới chốt
        const pending = unsettledAssumptions(spokenAssumptions, gate.payload?.new_assumptions, settledAssumptionIds);
        if (pending.length > 0) await confirmAllAssumptions(pending.map((a) => a.id));
        submitGateAction("accept");
        return;
      }
      if (runner.locked("gate")) return;
      // P08: bước hết 8 lượt gọi AI, hoặc lệnh nhắm mục bước này không ghi (S-7.4 "thêm thông báo vào mục 5.3") ⇒ đi đường
      // "Sửa tài liệu" (xem trước + Áp dụng) thay vì gửi revision rồi bị từ chối / bị bỏ
      const route = gateEditRoute(text, runner.state.stepId, gate?.calls_used);
      if (route) {
        setToast(t(route === "callLimit" ? "toasts.gateEditCallLimit" : "toasts.gateEditOtherSection"));
        release();
        submitEditInstruction(text);
        return;
      }
      ws.appendLocalMessage(text, runner.state.stepId);
      // Thẻ cổng đã cũ (bước đã về chờ chạy) thì runner tự chạy lại bước với đúng lời nhắn này
      const turn = runner.gate("revision", text);
      release();
      await turn;
      return;
    }
    const stepId = viewedStep as string;
    // Tin của user hiện ngay lúc gửi: sự kiện đầu tiên của luồng có thể tới sau vài giây (phỏng vấn đầu giai đoạn gọi AI
    // trước khi phát gì), chờ nó mới hiện thì tin biến mất rồi mới hiện lại. Luồng không mở được ⇒ gỡ tin, trả chữ về ô nhập.
    let started = false;
    if (!custom) ws.setInputMessage("");
    ws.appendLocalMessage(text, stepId);
    const start = {
      message: text,
      ...(intent ? { intent } : {}),
      onStarted: () => {
        started = true;
      },
    };
    // Bước mở lại (màn để trống / mục đã cũ) chạy lẻ; bước tới lượt chạy cả giai đoạn cho cả hai chế độ duyệt
    const turn = reopenable && !stepNotStarted && !resumable ? runner.run(stepId, { ...start, standalone: true }) : runner.runWholePhase(unitOfStep(stepId) ?? stepId, start);
    release();
    await turn;
    if (!started) {
      ws.dropLocalMessage(text);
      if (!custom) ws.setInputMessage(text);
    }
  };

  /**
   * Nút trên thẻ "mục đã cũ": chạy lẻ lại bước sở hữu, không đi qua ô chat (chip "Sửa tài liệu" có thể đang bật).
   * `reopen`: cờ có thể trễ hơn Spine (mục đã được chốt lại ở nơi khác) — khi đó BE không coi bước là cũ nữa và
   * từ chối chạy bước đã accepted; user đã bấm chủ động nên mở lại bước (B7) thay vì báo "Bước này đã chốt".
   */
  /**
   * Bước bị hoà giải đưa về chờ duyệt (`revision_requested`) mà nội dung vẫn đúng: duyệt nguyên trạng, không bắt AI soạn lại.
   * Chỉ có "Cập nhật lại bước này" thì mỗi lần duyệt lại AI viết khác đi đôi chút ⇒ mục khác thành "cũ" ⇒ hoà giải ⇒ lại chờ
   * duyệt — vòng không hội tụ (E2E FAP #20). BE vốn cho `accept` ở trạng thái này.
   */
  const keepStepAsIs = async (stepId: string) => {
    const sessionId = ws.pipelineSession?._id;
    const baseVersion = getBaseVersion();
    if (!sessionId || baseVersion === null) return;
    setKeepingStep(true);
    try {
      const res = await submitGate(projectId, stepId, { session_id: sessionId, action: "accept", base_version: baseVersion });
      onSpineChanged(res.data?.spine_version);
      setToast(t("toasts.stepKept", { step: stepLabel(stepId, locale) }));
    } catch (err) {
      onSpineChanged();
      setToast(userErrorMessage(err, t("page.keepStepFailed")));
    } finally {
      setKeepingStep(false);
    }
  };

  const noticeText = (notice: WorkspaceNotice): string => {
    if ("text" in notice) return notice.text;
    if (notice.key === "deleteFailed") return t("session.deleteFailed", { error: notice.error ?? t("session.error") });
    if (notice.key === "attachmentDuplicate") {
      return [
        notice.files ? t("session.attachmentDuplicate", { files: notice.files }) : "",
        notice.inProject ? t("session.attachmentInProject", { files: notice.inProject }) : "",
      ]
        .filter(Boolean)
        .join(" ");
    }
    return t(`session.${notice.key}`);
  };
  const shownToast = toast ?? (ws.notice ? noticeText(ws.notice) : null);
  // Khung chat đang làm việc sửa tài liệu (CR đang mở / đang chọn nguồn / thẻ xem trước) ⇒ thẻ nhắc khác thu gọn
  const chatNeedsRoom = editCardOpen || crThreadActive;

  // FLF-431 (BarberGo #21): thẻ chạy lại bước hiện cả khi cổng của bước khác (Ký baseline) đang mở
  const rerunCardAllowed = viewedStep !== null && canShowRerunCard(aiWorking, runner.state, viewedStep);

  const rerunStaleStep = async (stepId: string) => {
    const text = t("rerunStep.message");
    await runner.run(stepId, { message: text, standalone: true, reopen: true, onStarted: () => ws.appendLocalMessage(text, stepId) });
  };

  return (
    // Tên mục theo tài liệu đang xem cho nhãn mục của mode 1 (mẫu cố định / file có sẵn đặt tên khác mẫu FPT)
    <SectionNamesContext.Provider value={panelSectionNames}>
    <RefNamesContext.Provider value={elementNames}>
    <ReferenceViewerProvider projectId={projectId}>
    <div className="h-screen flex overflow-hidden bg-surface-container-lowest font-sans">
      {/* Rail tiến độ trái — z-30: nút tròn ở mép và tooltip nổi trên pane chat */}
      {/* Mode 1 v3: không có step ⇒ không có rail tiến độ */}
      <Collapse axis="x" open={!mode1 && !focusMode && railShown} className="relative z-30">
        <div style={{ width: rail.width }} className="h-full shrink-0">
        <WorkspaceProgressRail
          onHide={toggleProgress}
          // Tiến độ chưa về ⇒ mở sẵn giai đoạn đã nhớ (như khung đang tải), không tắt rồi bật lại ô đang làm
          currentPhase={shownPhase ?? (phaseUnknown && boot.memory?.id === projectId ? boot.memory.phase : null)}
          steps={steps?.steps ?? []}
          progress={progress?.progress ?? null}
          selectedStepId={viewedStep}
          onSelectStep={setSelectedStepId}
          reopenableStepIds={reopenableStepIds}
          readinessPercent={progress?.readiness.accepted_pct}
          sectionTodo={progress?.section_progress ?? null}
        />
        </div>
        <ResizeHandle active={rail.resizing} onStart={rail.startResize} onReset={rail.reset} label={t("page.resizeRail")} />
      </Collapse>

      <div className="flex-1 min-w-0 flex flex-col">
      {/* Hộp hết credit: mọi lời gọi AI bị chặn vì ví không đủ (lỗi API, lỗi của lượt chạy bước) bật hộp này */}
      {canEdit && <OutOfCreditHost projectId={projectId} canTopUp={ws.orgRole === "lead"} baselined={(spine?.baselines.length ?? 0) > 0} />}
      {/* z-20: menu tài khoản trong header nổi trên dải mờ của các pane bên dưới */}
      {/* Trên khung chat (thanh tiêu đề chat `z-20`): menu ⋯ của header thả xuống phải nằm trên badge "Tài liệu" */}
      <Collapse open={!focusMode} className="relative z-40">
        <WorkspaceHeader
          project={ws.project}
          user={ws.user}
          orgRole={ws.orgRole}
          orgName={ws.orgName}
          progressHidden={!mode1 && !railShown}
          onShowProgress={toggleProgress}
          // FLF-221: không còn nút chạy — gõ chat là chạy
          // #22 FLF-411: nút "Về …" nói tên bước, không mã bước
          currentStep={mode1 || !currentStep ? null : stepLabel(currentStep, locale)}
          onBackToCurrent={!mode1 && viewedStep !== currentStep ? () => setSelectedStepId(null) : undefined}
          onExportClick={() => setExportOpen((v) => !v)}
          notificationBell={
            <WorkspaceNotificationBell
              activity={liveActivity.items}
              unseenActivity={liveActivity.unseen}
              onSeenActivity={liveActivity.markSeen}
              sectionName={panelSectionName}
              onOpenSection={showSection}
            />
          }
          // Trợ lý Google Docs: tắt mặc định (`isDocsAssistantEnabled`); Viewer không dùng (BE cũng chặn bằng vai trò)
          onDocsAssistantClick={
            isDocsAssistantEnabled && (ws.orgRole === "lead" || ws.orgRole === "analyst") ? () => setDocsAssistantOpen((v) => !v) : undefined
          }
          docsAssistantActive={docsAssistantOpen}
          // Mode 1: gap report, change request, so sánh version mở dạng popup ngay trên màn tài liệu
          // (`?panel=gap|cr|compare|reupload`)
          actions={
            mode1 ? (
              <>
                <Link href={gapReportHref(projectId)} scroll={false} className={MODE1_ACTION}>
                  {t("page.gapReport")}
                </Link>
                <Link href={crListHref(projectId)} scroll={false} className={MODE1_ACTION}>
                  {t("page.changeRequest")}
                </Link>
                {/* Re-upload (UC-25) dẫn tới tạo CR ⇒ chỉ người sửa được */}
                {canEdit && (
                  <Link href={reuploadHref(projectId)} scroll={false} className={MODE1_ACTION}>
                    {t("page.reupload")}
                  </Link>
                )}
              </>
            ) : undefined
          }
          // Mode 1 chốt bản qua release gói CR, không có panel kiểm tra + chốt baseline
          onVerifyClick={mode1 ? undefined : () => (rightPanel === "verification" ? setRightPanel(null) : openIssues())}
          verifyActive={rightPanel === "verification"}
          verifyCount={documentIssues.blocking}
          onToolsClick={() => togglePanel("tools")}
          toolsActive={rightPanel === "tools"}
          // Mode 1: panel là "Kiểm & chốt" (cờ + gói duyệt) — cùng nhãn, cùng icon với nút Kiểm & chốt của dự án AI soạn
          toolsLabel={mode1 ? t("page.toolsMode1") : t("page.toolsRecord")}
          toolsShortLabel={mode1 ? t("page.toolsMode1") : t("page.toolsRecordShort")}
          toolsIcon={mode1 ? "shield-check" : "folder"}
          // Thao tác dùng hiếm: "Đổi mẫu" (trước là thẻ to trong panel) — chặn kèm lý do như thẻ cũ; cài đặt cách vẽ sơ đồ
          // (ký pháp ERD, mức Sequence Diagram, giao diện màn hình) đổi hình trong tài liệu nên chỉnh ở đây, cạnh tài liệu
          moreItems={
            canEdit
              ? [
                  ...(canChangeTemplate && templateAvailability.allowed
                    ? [
                        {
                          label: templateAvailability.migration.open ? tTemplate("resume") : tTemplate("change"),
                          icon: "file-template" as const,
                          disabled: templateAvailability.reason !== null,
                          hint: templateAvailability.reason ?? undefined,
                          onSelect: () => router.push(templateMigrationHref(projectId), { scroll: false }),
                        },
                      ]
                    : []),
                  // Luôn có trong menu (nút ⋯ không chớp lên sau khi dự án tải xong); chưa có dữ liệu dự án thì khoá tạm
                  ...(
                        [
                          ["erdNotation", "database"],
                          ["sequenceLevel", "arrow-right-left"],
                          ["screenTheme", "palette"],
                        ] as const
                      ).map(([action, icon]) => ({
                        label: tCard(`menu.${action}`),
                        icon,
                        // Đang chờ Lead duyệt: đổi cách vẽ là đổi hình trong bản đang được duyệt ⇒ khoá như mọi sửa
                        disabled: waitingLead || !ws.project,
                        hint: waitingLead ? t("editLock.pendingLead") : undefined,
                        onSelect: () => setDiagramSetting(action),
                      })),
                ]
              : undefined
          }
          onLogout={ws.logout}
        />
      </Collapse>

      <main
        ref={mainRef}
        className="flex-1 min-h-0 flex overflow-hidden bg-surface-container-lowest"
      >
        {/* Phóng to tài liệu ⇒ ẩn chat bằng CSS (không gỡ khỏi DOM) để giữ chữ đang gõ, vị trí cuộn, luồng đang chạy */}
        <div className={focusMode ? "hidden" : "contents"}>
        <ChatPane
          // Rail tiến độ ẩn ⇒ khung chat sát mép trái màn hình, chỉ bo bên phải
          flushLeft={mode1 || !railShown}
          hideTrailingAiMessage={trailingAskReply !== null}
          title={mode1 ? t("page.chatTitleMode1") : undefined}
          // Tài liệu đã tải lên của cả dự án (file SRS gốc + tài liệu tham khảo) — cùng chỗ với nơi đính kèm, mọi chế độ.
          // Viewer không vào workspace (chuyển sang trang đọc) nên chỉ Lead/Analyst thấy.
          headerEnd={
            canEdit ? (
              <ProjectDocumentsButton
                projectId={projectId}
                projectName={ws.project?.name}
                projectCode={ws.project?.project_code}
                mode1={mode1}
                refreshToken={ws.documentsVersion}
                creditConfirm={creditGate.pending ? { ...creditGate.pending, onRun: creditGate.run, onCancel: creditGate.cancel } : null}
                // Duyệt danh sách rút (mode 1) tạo change request ⇒ tải lại tài liệu, gói thay đổi (pill), mục đang chờ
                onCrsCreated={() => {
                  onSpineChanged();
                  // E2E 24/11 #3: CR vừa tạo từ danh sách rút hiện ngay trong khung chat, không phải tải lại trang
                  crChat.reloadOpen();
                }}
                onAdd={async (files) => {
                  if (!(await confirmAttachments(files))) return { cancelled: true };
                  const uploaded = await ws.uploadDocuments(files);
                  return uploaded ? { cancelled: false, ...uploaded } : { busy: true };
                }}
              />
            ) : undefined
          }
          width={chat.width}
          fill={briefHidden || briefPane}
          session={ws.activeSession}
          stepLabel={!mode1 && viewedStep ? stepLabel(viewedStep, locale) : null}
          stepLabelLoading={!mode1 && !viewedStep && !progress && !steps && !spine}
          stepCode={!mode1 ? viewedStep : null}
          inputMessage={ws.inputMessage}
          setInputMessage={ws.setInputMessage}
          onSendMessage={(custom) => void sendFromChat(custom)}
          sending={ws.sending || ws.uploadingAttachments || (!mode1 && aiWorking)}
          // Nút dừng / Esc: lượt chat đang stream ⇒ huỷ nó; không thì lượt chạy step của tab này ⇒ huỷ như "Huỷ lượt".
          // Step chạy ở tab khác (`stepRunningElsewhere`) không dừng từ đây — vẫn qua thanh tiến độ.
          onStop={ws.sending ? ws.stopMessage : !mode1 && runner.state.busy ? () => void runner.cancel() : undefined}
          inputPlaceholder={
            !mode1 && !onPipelineSession
              ? t("page.placeholderSide")
              : !mode1 && runner.state.heldBy
              ? // P12 (N1): lượt của người khác đang chờ trả lời — không phải AI đang làm cho mình
                t("page.placeholderHeldBy", { who: runner.state.heldBy })
              : !mode1 && aiWorking && runner.state.runBy
              ? t("page.placeholderRunBy", { who: runner.state.runBy })
              : !mode1 && aiWorking
              ? t("page.placeholderWorking")
              : !mode1 && gate
                ? t("page.placeholderGate")
                : !mode1 && runner.state.status === "needs_input" && !runner.state.questions.some((q) => (q.options ?? []).length > 0)
                  ? // FLF-393: chỉ có câu hỏi mở (không thẻ lựa chọn) — trả lời bằng ô chat
                    t("page.placeholderAnswerAbove")
                : !mode1 && stepNotStarted
                  ? // FLF-378: dự án mới theo mẫu bắt buộc vào thẳng Brief (B-0 bỏ qua) — file là mẫu, chưa có ý tưởng dự án
                    t(requiredTemplate && viewedStep === "B-1.1" ? "page.placeholderStartTemplate" : "page.placeholderStart")
                  : undefined
          }
          pendingAttachments={ws.pendingAttachments}
          inputNotice={
            <>
              {/* Tài liệu tham khảo từ hộp Tạo dự án còn đang tải nền / lỗi */}
              <ReferenceUploadsNote projectId={projectId} className="mx-3 mb-2" />
              {/* Thẻ nhắc không gắn với lượt chat đang làm: gom vào khay có trần chiều cao; đang có CR / bản xem trước thì thu
                  về một dòng để thread change request đủ chỗ */}
              <NoticeTray collapsed={chatNeedsRoom}>
                {/* Dự án tải file SRS lên: kết quả đọc chi tiết lệch màn đọc khung ⇒ báo một lần */}
                {(mode1 || ws.project?.import_state) && <StructureChangeNotice projectId={projectId} />}
                {/* Chế độ 4, bước 2.9a: xem trước bố cục mới, xác nhận rồi mới áp vào tài liệu */}
                {ws.project?.import_state === "drafting" && <LayoutPreviewCard projectId={projectId} canEdit={canEdit} refreshKey={`${progress?.section_progress?.remaining ?? "-"}:${spineState.version ?? "-"}`} className="mx-3 mb-2" />}
                {/* FLF-395: mẫu tổ chức của dự án có bản mới (Lead / Analyst) — "Để sau" chỉ ẩn trong phiên */}
                {canChangeTemplate && (
                  <TemplateUpdateBanner
                    projectId={projectId}
                    update={ws.project?.template_update}
                    blockedReason={templateAvailability.reason}
                    checking={templateAvailability.checking}
                    canEdit={canEdit}
                    onUpdate={(target) => router.push(templateMigrationHref(projectId, target), { scroll: false })}
                    className="mx-3 mb-2"
                  />
                )}
                {/* FLF-443: việc chờ bạn quyết - thẻ một việc mỗi lần, nhường chỗ cho câu hỏi / thẻ duyệt của AI */}
                {!mode1 && <ResolveQueueDock controller={resolveQueue} onShowSection={showSection} />}
              </NoticeTray>
              {/* Dự án import: cờ hiện ở đầu tài liệu, bấm nút đỏ / vàng mới mở thẻ sửa lần lượt - ngoài khay (khay thu gọn khi
                  có CR). Có CR mở vẫn mở được (tạo CR thì khoá); CR đang hỏi / AI đang chạy thì thẻ khoá (một người hỏi mỗi lúc) */}
              {mode1 && <ResolveQueueDock controller={resolveQueue} onShowSection={showSection} cardOnly />}
              {/* §3.6: file đính kèm trông như SRS ⇒ gợi ý cập nhật phiên bản mới. FLF-457: cả trước baseline (đang soạn) */}
              {canEdit && ws.srsSuggestions[0] && (
                <SrsAttachmentChip
                  suggestion={ws.srsSuggestions[0]}
                  onUpdateVersion={() => {
                    const first = ws.srsSuggestions[0];
                    setPendingReupload(first.file);
                    ws.dismissSrsSuggestion(first.key);
                    router.push(reuploadHref(projectId), { scroll: false });
                  }}
                  onKeepAsReference={() => ws.dismissSrsSuggestion(ws.srsSuggestions[0].key)}
                />
              )}
              {/* FLF-480 (B17): CR còn mở đã ẩn khỏi khung chat bằng "Phiên mới" */}
              {mode1 && crChat.hiddenOpen && (
                <p className="mx-3 mb-2 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                  <span>{tCrChat("hiddenOpen", { crId: crChat.hiddenOpen })}</span>
                  <button type="button" className="font-medium underline" onClick={() => crChat.reloadOpen(crChat.hiddenOpen)}>
                    {tCrChat("reopenInChat")}
                  </button>
                </p>
              )}
            </>
          }
          onSelectAttachment={ws.selectAttachment}
          onRemoveAttachment={ws.removeAttachment}
          pinned={mode1 && crChat.detail ? <CrThreadHeader projectId={projectId} chat={crChat} /> : undefined}
          headerStart={
            <ChatSessionHistory
              sessions={ws.sessions}
              activeSessionId={ws.activeSession?._id ?? null}
              pipelineSessionId={ws.pipelineSession?._id ?? null}
              createDisabled={ws.sending || runner.state.busy}
              readOnly={!canEdit}
              onSelectSession={ws.selectSession}
              onCreateSession={() => {
                // FLF-480 (B17): "Phiên mới" bỏ CR đang mở khỏi khung chat (CR vẫn mở, có dòng "Mở lại")
                if (mode1) void crChat.leaveOpen();
                return ws.createSession();
              }}
              onDeleteSession={ws.deleteSession}
            />
          }
          streamingMessage={ws.streamingMessage}
          isStreaming={ws.streamingMessage !== null}
          onEditInstruction={sendEditInstruction}
          onGoToPipeline={ws.pipelineSession ? () => void ws.selectSession(ws.pipelineSession!) : undefined}
          readOnlyNotice={canEdit ? undefined : t("page.viewerNotice")}
          editPlaceholder={mode1 ? crChat.inputHint : undefined}
          composerAttachments={mode1 && sendAsEdit ? composerChips : undefined}
          allowEmptySend={mode1 && sendAsEdit && crChat.canSendEmpty}
          editMode={sendAsEdit}
          knowledgeMode={knowledgeMode}
          onToggleKnowledgeMode={
            canEdit
              ? () => {
                  if (knowledgeMode) {
                    setKnowledgeMode(false);
                    return;
                  }
                  setEditMode(false);
                  setKnowledgeMode(true);
                }
              : undefined
          }
          knowledgeHidden={ws.knowledgeDisabled}
          knowledgePending={ws.knowledgePending}
          inputTools={
            // FLF-337: mức duyệt áp cả sau baseline (CR tự ghi ở "Chỉ ở mốc chốt") ⇒ menu hiện ở mode 1
            canEdit ? (
              <>
                <AiSettingsMenu
                  reviewMode={reviewMode}
                  onChangeReviewMode={(mode) => void changeReviewMode(mode)}
                  disabled={runner.state.busy || savingChange}
                  skipSections={skipSections}
                  onRestoreSection={(id) => void patchSkipSections({ remove: [id] })}
                />
                {/* UC-90: đổi nhanh cách AI trình bày phân tích, cùng tuỳ chọn với Hồ sơ */}
                <ExplanationStyleChip />
              </>
            ) : undefined
          }
          questionCardVisible={crAskCardOpen || runner.state.questions.some((q) => (q.options ?? []).length > 0)}
          questionCard={
            // FLF-529: câu làm rõ của CR dùng chung thẻ hỏi và chỗ đặt (trên ô chat) với chat thường
            mode1 && canEdit && crAskCardOpen ? (
              <CrAskPanel chat={crChat} />
            ) : !mode1 && canEdit && onPipelineSession && runner.state.status === "needs_input" ? (
              <ElicitPanel
                questions={runner.state.questions}
                onSubmit={async (answers) => {
                  // FLF-398: tệp đang đính kèm ở ô chat đi cùng lượt trả lời (như trả lời bằng chữ) — tải xong mới gửi đáp án;
                  // tải lỗi ⇒ không gửi, tệp giữ nguyên để thử lại (toast báo lỗi)
                  if (!(await ws.uploadPendingAttachments())) return;
                  setCardAnswers({ key: "", answers: [] });
                  keepAskInHistory();
                  showCardAnswers(answers);
                  void runner.answer(answers);
                }}
                chatDraft={ws.inputMessage}
                onChatDraftUsed={() => ws.setInputMessage("")}
                onCardChange={(answers) => setCardAnswers({ key: questionSetKey, answers })}
                sending={runner.state.busy || ws.uploadingAttachments}
              />
            ) : undefined
          }
        >
          {showOpening && <ChatOpening disabled={aiWorking} onPick={(chip) => void sendFromChat(chip.message, chip.intent)} />}
          {flow2AutoStart && currentStep && <RunOnce onRun={() => void runner.runWholePhase(unitOfStep(currentStep) ?? currentStep)} />}
          {mode1 && ws.crPrefill && <CrPrefillCard projectId={projectId} prefill={ws.crPrefill} onDismiss={ws.dismissCrPrefill} onCreate={createCrFromChatPrefill} />}
          {mode1 && (
            <CrDocumentViewContext.Provider value={viewCrOnDocument}>
              <CrDocumentHoverContext.Provider value={setCrHoverLoc}>
              <CrDocumentFigureContext.Provider value={showCrFigure}>
              <Mode1CrThread projectId={projectId} chat={crChat} me={ws.user?.name ?? ""} myUserId={ws.user?.id ?? null} canTopUp={ws.orgRole === "lead"} packagePending={reviewPackage?.status === "pending"} isLead={ws.orgRole === "lead"} flags={flags} showGuide={(ws.activeSession?.messages.length ?? 0) === 0} />
              </CrDocumentFigureContext.Provider>
            </CrDocumentHoverContext.Provider>
            </CrDocumentViewContext.Provider>
          )}
          {/* FLF-432 (QLHS #10, luồng C #2): bước tới lượt chưa chạy mà không có lượt nào đang chạy (BE khởi động lại giữa
              chừng, sang giai đoạn mới) — trước chỉ có cách gõ chat. Phiên còn trống thì ChatPane đã có lời mời riêng. */}
          {showContinueCard && currentStep && (
            <div className="bg-primary-soft rounded-control p-3 flex flex-wrap items-center justify-between gap-2 text-body text-on-surface">
              <p className="leading-relaxed">
                {rerunStopped && afterRerun
                  ? t.rich("page.continueAfterRerun", {
                      done: stepLabel(afterRerun.done, locale),
                      step: stepLabel(currentStep, locale),
                      strong: (chunks) => <strong>{chunks}</strong>,
                    })
                  : t.rich("page.continueNotice", { step: stepLabel(currentStep, locale), strong: (chunks) => <strong>{chunks}</strong> })}
              </p>
              <button
                type="button"
                onClick={() => void runner.runWholePhase(unitOfStep(currentStep) ?? currentStep)}
                className="h-8 px-3.5 rounded-control text-body font-bold bg-primary text-on-primary hover:bg-primary-hover cursor-pointer"
              >
                {rerunStopped ? t("page.continueRunStep", { step: stepLabel(currentStep, locale) }) : t("page.continueRun")}
              </button>
            </div>
          )}
          {/* Bước đã chốt không hiện thông báo trong khung chat — dấu ✓ trên rail tiến độ đã nói điều đó, còn
              một dải chữ đứng mãi mỗi lần xem lại bước cũ thì chỉ chiếm chỗ của cuộc trò chuyện */}
          {/* BF §3.2: câu hỏi của lượt người khác khởi động treo ở người đó — không thẻ câu hỏi, chỉ báo ai đang trả lời */}
          {!mode1 && runner.state.heldBy && (
            <p role="status" className="bg-surface-container-low rounded-control p-3 text-body text-on-surface-variant leading-relaxed">
              {t.rich("page.heldByOther", { who: runner.state.heldBy, strong: (chunks) => <strong>{chunks}</strong> })}
            </p>
          )}
          {!mode1 && canEdit && onPipelineSession && viewedStep && staleSectionsOfViewed.length > 0 && rerunCardAllowed && (
            <div
              ref={staleCardRef}
              onAnimationEnd={(e) => e.currentTarget.classList.remove("ff-flash")}
              className="bg-accent-gold-soft rounded-control p-3 flex flex-col gap-2 text-body text-accent-gold-text">
              <p className="leading-relaxed">
                {t.rich("page.staleNotice", {
                  step: stepLabel(viewedStep, locale),
                  // Tài liệu chưa tải xong ⇒ nhãn mục FPT, không lộ mã nội bộ "fixed:1" (bug T11)
                  sections: staleSectionsOfViewed.map(panelSectionName).join(", "),
                  strong: (chunks) => <strong>{chunks}</strong>,
                })}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void rerunStaleStep(viewedStep)}
                  className="h-8 px-3.5 rounded-control text-body font-bold bg-primary text-on-primary hover:bg-primary-hover cursor-pointer"
                >
                  {t("page.rerunStep")}
                </button>
                {viewedSummary?.status === "revision_requested" && (
                  <button
                    type="button"
                    disabled={keepingStep}
                    onClick={() => void keepStepAsIs(viewedStep)}
                    className="h-8 px-3.5 rounded-control text-body font-bold bg-surface text-on-surface hover:bg-surface-container-low cursor-pointer disabled:opacity-50"
                  >
                    {keepingStep ? t("page.keeping") : t("page.keepAsIs")}
                  </button>
                )}
              </div>
            </div>
          )}
          {runner.state.status !== "idle" && !background && onPipelineSession && (
            <StepProgress state={runner.state} onCancel={() => void runner.cancel()} onBackground={() => setBackground(true)} />
          )}
          {!mode1 && onPipelineSession && runner.state.status === "needs_input" && (askReply || openQuestions.length > 0) && (
            // Lời AI + câu mở của lượt hỏi (câu có lựa chọn nằm ở thẻ hỏi trên ô chat)
            <ChatBubble
              message={{
                role: "ai",
                content: JSON.stringify({ reply: askReply, questions: openQuestions.map((q) => ({ question: q.text })) }),
                createdAt: new Date().toISOString(),
              }}
              hideBadge
            />
          )}
          {gate && runnerStep === "S-9.5" && canEdit && <AutoPassedChip projectId={projectId} refreshKey={spineState.version} />}
          {gate && runnerStep && canEdit && (
            <GateCard
              onAcceptSkipSections={(ids) => void patchSkipSections({ add: ids })}
              {...(runner.state.phaseGate ? { phaseSummary: runner.state.phaseGate.summary } : {})}
              stepId={runnerStep}
              actions={gate.actions}
              busy={runner.state.busy}
              payload={gate.payload}
              message={runner.state.phaseGate ? runner.state.phaseGate.message_vi : gate.payload?.message_vi}
              spokenAssumptions={spokenAssumptions ?? []}
              settledAssumptionIds={settledAssumptionIds}
              onConfirmAssumptions={(ids) => confirmAllAssumptions(ids)}
              blockingFlags={blockingFlags}
              suspectedFlags={suspectedFlags}
              canSignOff={ws.orgRole === "lead"}
              newFlags={newGateFlags}
              onFixFlag={fixFlagByChat}
              // FLF-329: cờ đỏ ⇒ giữ nguyên + lý do (vẫn chặn); cờ vàng ⇒ bỏ qua
              onKeepFlag={(flag, reason) => (flag.level === "red" ? handleFlagKeep(flag.id, reason) : handleFlagWaive(flag.id, reason))}
              onWantEdit={focusChatInput}
              onGoToStep={setSelectedStepId}
              wroteOps={gate.wroteOps}
              emptySections={gate.emptySections}
              onAction={(action, note) => submitGateAction(action, note)}
            />
          )}
          {creditGate.pending && <CreditGateCard {...creditGate.pending} canTopUp={ws.orgRole === "lead"} onRun={creditGate.run} onCancel={creditGate.cancel} />}
          {referenceReading && <ReferenceReadingLine reading={referenceReading} />}
          {/* Thẻ hỏi phiên bản tài liệu đang mở ⇒ chờ người dùng, không phải máy đang tải */}
          {ws.uploadingAttachments && ws.pendingAttachments.length > 0 && !versionGate.pending && <AiWaitLine label={t("page.uploadingFiles")} kind="none" />}
          {versionGate.pending && <DocumentVersionCard {...versionGate.pending} onChoose={versionGate.answer} />}
          {ws.aiError && (
            <AiErrorBanner what={t("aiError.chat")} message={ws.aiError.message} retried={false} busy={ws.sending} onRetry={() => void ws.retryAiError()} onLater={ws.dismissAiError} />
          )}
          {saveError && (
            <div role="alert" className="bg-error-container rounded-control p-3 text-body text-error flex items-center justify-between gap-2">
              <span>{saveError}</span>
              <button type="button" onClick={() => setSaveError(null)} className="text-body font-bold underline cursor-pointer">
                {t("page.close")}
              </button>
            </div>
          )}
          {!mode1 && canEdit && onPipelineSession && runner.state.status === "interrupted" && !runner.state.error && runner.state.stepId && (
            // Lượt chết giữa chừng (reload, mất mạng): nút "Chạy lại" là lối duy nhất còn lại để chạy bước này (FLF-221)
            <div role="alert" className="bg-error-container rounded-control p-3 text-body text-error flex flex-wrap items-center gap-2">
              <span className="flex-1 min-w-0">{t("page.interrupted")}</span>
              <button
                type="button"
                onClick={() => void handleErrorAction({ kind: "retry", label: t("page.rerun") })}
                className="px-2.5 py-1 rounded-full text-body font-bold bg-error text-on-error cursor-pointer"
              >
                {t("page.rerun")}
              </button>
            </div>
          )}
          {runner.state.error && isAiErrorCode(runner.state.error.code) && (
            // FLF-332: AI lỗi (đã thử lại 2 lần, credit đã hoàn) ⇒ banner dùng chung "Thử lại ngay / Để sau"; Để sau chỉ đóng
            // banner — BE giữ `paused_reason` nên mở lại dự án vẫn thấy tại bước này
            <AiErrorBanner
              what={runner.state.stepId ? tStep(runner.state.stepId, locale) : t("aiError.phase")}
              message={runner.state.error.message}
              busy={runner.state.busy}
              onRetry={() => void handleErrorAction({ kind: "retry", label: t("aiError.retry") })}
              onLater={runner.reset}
            />
          )}
          {runner.state.error && !isAiErrorCode(runner.state.error.code) && (
            // BUG-25: lỗi nói bằng tiếng Việt kèm việc làm được. Đây là NƠI DUY NHẤT nói câu lỗi — nhật ký
            // lượt chạy phía trên cố ý im, vì BE trả câu đã viết cho người nên nhắc lại chỉ thành tiếng vọng.
            <div role="alert" className="bg-error-container rounded-control p-3 text-body text-error flex flex-col gap-2">
              <span>{friendlyError(runner.state.error.code, runner.state.error.message, locale).message}</span>
              <div className="flex flex-wrap items-center gap-2">
                {friendlyError(runner.state.error.code, runner.state.error.message, locale).actions.map((action) => (
                  <button
                    key={action.kind}
                    type="button"
                    onClick={() => void handleErrorAction(action)}
                    className="px-2.5 py-1 rounded-full text-body font-bold bg-error text-on-error cursor-pointer"
                  >
                    {action.label}
                  </button>
                ))}
                <button type="button" onClick={runner.reset} className="text-body font-bold underline cursor-pointer">
                  {t("page.close")}
                </button>
              </div>
            </div>
          )}
          {editCardOpen && (
            <ChatEditCard
              instruction={changes.pendingInstruction}
              previewing={changes.previewing}
              applying={changes.applying}
              clarification={changes.clarification}
              error={hookError(changes.error)}
              preview={changes.previewSource === "instruction" ? changes.preview : null}
              applied={appliedEdit}
              conflict={changes.conflict}
              alreadyApplied={changes.alreadyApplied}
              sectionName={panelSectionName}
              onRedraft={() => void changes.redraftConflict()}
              onDropRequest={() => {
                const who = [...new Set(changes.conflict?.items.map((c) => c.changed_by) ?? [])].join(", ");
                // Bỏ yêu cầu ⇒ đóng thẻ sửa; lý do BE vừa ghi vào phiên hiện trong lịch sử chat
                void changes.dropConflict(t("page.dropRequestNote", { who })).then(() => {
                  setEditCardOpen(false);
                  if (activeSessionId) void reloadActiveSession(activeSessionId);
                });
              }}
              requiresCr={mode1}
              onShowDetail={() => setEditDetailOpen(true)}
              onApply={() => {
                // Mode 1: không áp thẳng — tạo CR ngay trong chat, kèm bản xem trước (bản lỗi ⇒ CR đi từ câu lệnh)
                if (mode1) {
                  const p = changes.preview;
                  createCrFromPreview(p?.ok && p.violations.length === 0 && p.preview_id ? p.preview_id : null);
                  return;
                }
                // Sau baseline BE bắt buộc lý do (400 nếu thiếu) — mở bản xem trước đầy đủ để hỏi
                // ngay thay vì áp thẳng từ thẻ tóm tắt rồi ăn lỗi khó hiểu.
                if (changes.preview?.branch === "post_baseline") {
                  setEditDetailOpen(true);
                  return;
                }
                editActionRef.current = "instruction";
                void changes.confirmPreview(undefined, undefined, fixingCommentId).finally(() => setFixingCommentId(null));
              }}
              onCancel={closeEditCard}
              // BR-03 (FLF-294): sau baseline không hoàn tác — gỡ thay đổi là một change request mới
              onUndo={
                (spine?.baselines.length ?? 0) > 0
                  ? undefined
                  : () => {
                      editActionRef.current = "undo";
                      void changes.undo();
                    }
              }
              onDismiss={closeEditCard}
            />
          )}
          {languageCommand && (
            <LanguageCommandCard
              kind={languageCommand.kind}
              text={languageCommand.text}
              target={languageCommand.target}
              sourceLanguage={MODE2_SOURCE_LANGUAGE}
              missing={languageCommand.status?.missing ?? null}
              busy={languageCommand.busy}
              error={languageCommand.error}
              onConfirm={() => void confirmLanguageSwitch()}
              onTranslate={() => {
                const status = languageCommand.status ?? undefined;
                setLanguageCommand(null);
                openTranslate(status);
              }}
              onSendAsMessage={sendLanguageCommandAsMessage}
              onCancel={dismissLanguageCommand}
            />
          )}
        </ChatPane>

        {briefHidden ? null : briefPane ? (
          <ResizeHandle active={brief.resizing} onStart={brief.startResize} onReset={brief.reset} label={t("page.resizeBrief")} />
        ) : (
          <ResizeHandle active={chat.resizing} onStart={chat.startResize} onReset={chat.reset} label={t("page.resizeChat")} />
        )}
        </div>

        {briefHidden ? null : briefPane ? (
          <BriefPanel spine={spine} updating={runner.state.busy} width={brief.width} documentLanguage={documentLanguage} />
        ) : (
        <DocumentPane
          projectId={projectId}
          projectName={documentName}
          sources={canEdit ? sourceMap : undefined}
          baselineVersions={spine?.baselines.map((b) => b.version) ?? []}
          focusSectionIds={draftChangesEnabled ? turnFocus.sections : undefined}
          flags={flags}
          doc={doc}
          newerVersion={follow.hasNewer && followBusy ? { onApply: applyNewer, ...(staleWriteMessage ? { message: staleWriteMessage } : {}) } : null}
          // Mode 1 v3: không có step ⇒ không có nút "xem tại step", mục trống mời tạo CR
          onSelectStep={mode1 ? undefined : setSelectedStepId}
          mode1={mode1}
          onEditSection={canEdit ? (label) => startEditing(t("userText.editSection", { label })) : undefined}
          onDraftSection={canEdit && requiredTemplate ? (label) => startEditing(t("userText.draftSection", { label })) : undefined}
          requiredTemplate={requiredTemplate}
          issues={documentIssues}
          onOpenIssues={() => (rightPanel === "verification" && !issueSectionId ? setRightPanel(null) : openIssues())}
          // Dự án import: cờ nằm ở panel Kiểm & chốt - nút đỏ mở thẳng tới cờ đỏ (có "Tạo CR"); nút vàng mở popup
          // (giải quyết lần lượt trong chat / xem danh sách cờ vàng ở Kiểm & chốt)
          onOpenFlags={mode1 ? openFlags : undefined}
          flagMenu={mode1 && resolveQueue.levelGroups.yellow > 0 ? { groups: resolveQueue.levelGroups.yellow, blockedReason: queueBlockedReason, onResolve: () => resolveQueue.startLevel("yellow") } : undefined}
          redFlagMenu={mode1 && resolveQueue.levelGroups.red > 0 ? { groups: resolveQueue.levelGroups.red, blockedReason: queueBlockedReason, onResolve: () => resolveQueue.startLevel("red") } : undefined}
          onOpenSectionIssues={mode1 ? openSectionFlags : (sectionId) => openIssues(sectionId)}
          // Góp ý ghim vào mục (UC-49) — Viewer cũng góp ý được (BR-05: comment không đổi nội dung),
          // nhưng chỉ trên bản đã phát hành, nên ở bản nháp chỉ mở cho Lead/Analyst.
          onCommentSection={canEdit ? startComment : undefined}
          commentCountOf={(sectionId) => comments.openCountBySection.get(sectionId) ?? 0}
          pendingProposalsOf={(sectionId) => pendingSections.get(sectionId)?.items ?? []}
          onOpenSectionComments={() => openComments()}
          rewriteError={!editCardOpen ? hookError(changes.error) : null}
          onSectionsLoaded={handleSectionsLoaded}
          // Mode 1 v3: tài liệu chỉ đổi qua change request — không vẽ lại thẳng.
          // Tạm ẩn nút "Vẽ lại sơ đồ" dưới hình: bật lại bằng REDRAW_SECTION_ENABLED.
          onRedrawSection={mode1 || !REDRAW_SECTION_ENABLED ? undefined : (sectionId) => redrawDiagrams(diagramsOfSection(sectionId))}
          hasDiagrams={(sectionId) => diagramsOfSection(sectionId).length > 0}
          // FLF-410: dự án import, Lead/Analyst — mục chứa ảnh gốc của màn
          screenMockupOf={mode1 && canEdit ? screenMockupOf : undefined}
          // Mục AI đang soạn trong lượt chạy: dải quét + thanh "Đang soạn x/y ‹ ›"
          aiWritingSectionIds={runner.state.busy ? runner.state.activeSectionIds : undefined}
          aiWritingSince={runner.state.startedAt}
          onScreenMockup={mode1 && canEdit ? handleScreenMockup : undefined}
          // Khung sơ đồ vẽ lỗi trong tài liệu: "Thử lại" vẽ lại đúng sơ đồ đó (cùng đường với nút "Vẽ lại" trên cờ)
          onRedrawDiagram={
            mode1 || !canEdit
              ? undefined
              : (diagramId) => redrawDiagrams(spineState.spine?.diagrams.filter((d) => d.id === diagramId) ?? [])
          }
          // FLF-410: tiến độ vẽ mockup chạy nền — pill nhỏ góc dưới trái tài liệu, bấm mở chi tiết
          footerStatus={
            mockupRun.run ? (
              <ScreenMockupRunCard
                run={mockupRun.run}
                nameOf={mockupNameOf}
                onCancel={mockupRun.cancel}
                onDismiss={mockupRun.dismiss}
                onRetry={retryMockups}
                onApplyColor={async (color) => {
                  await setScreenTheme(projectId, { primaryColor: color });
                  mockupRun.dismiss();
                  await afterMockupChange();
                }}
              />
            ) : undefined
          }
          // FLF-495: đề xuất của CR đang mở tô thẳng lên tài liệu (chỉ đọc, BE dựng khô)
          crDocumentView={
            mode1 && crDocView && openCrId && crDocView.crId === openCrId ? (
              <CrDocumentDiffView projectId={projectId} crId={openCrId} refreshKey={crDocRefreshKey} focus={crDocView.focus}
                onExit={() => setCrDocView(null)}
                proposalCount={(crChat.detail?.locations ?? []).filter((l) => l.conclusion !== "not_related" || isFailing(l)).length}
                chatOnlyCount={(crChat.detail?.locations ?? []).filter((l) => (l.conclusion !== "not_related" || isFailing(l)) && needsOwnCard(l) && !crChat.isAccepted(l)).length}
                decide={{
                  locations: crChat.detail?.locations ?? [],
                  isAccepted: crChat.isAccepted,
                  busy: crChat.busy !== null,
                  onAccept: (loc) => void crChat.accept(loc),
                  onReject: (loc) => void crChat.reject(loc),
                  onRedraft: crChat.canRedraft ? (loc) => crChat.startRedraft(loc.location_id) : undefined,
                }}
                highlightId={crHoverLoc ?? crChat.redraftFor}
              />
            ) : undefined
          }
          // Phóng to / thu nhỏ tài liệu: nút nằm trên chính khung được phóng to (giữ icon expand/collapse cũ)
          headerEnd={
            focusMode ? (
              <IconButton icon="collapse" label={t("page.exitFocus")} onClick={() => setFocusMode(false)} />
            ) : (
              <IconButton icon="expand" label={t("page.enterFocus")} onClick={() => setFocusMode(true)} />
            )
          }
          // Mode 1: chip version mở danh sách version (tải về, file gốc, so sánh) — trước nằm ở panel và nút trên header
          versionMenu={
            mode1
              ? (close) => (
                  <Mode1VersionsMenu
                    projectId={projectId}
                    projectName={ws.project?.name}
                    projectCode={ws.project?.project_code}
                    documentLanguage={documentLanguage}
                    onClose={close}
                    onTranslate={
                      canEdit
                        ? (locale, version) => {
                            close();
                            setTranslateStatus(undefined);
                            setTranslateLocale(locale);
                            setTranslateTarget({ version });
                            setTranslateOpen(true);
                          }
                        : undefined
                    }
                  />
                )
              : undefined
          }
          // Trạng thái chốt bản cạnh chip version, luôn thấy; bấm mở panel có thao tác (Kiểm & chốt)
          statusPill={
            statusPill ? (
              <button
                type="button"
                onClick={mode1 ? () => setRightPanel("tools") : () => openIssues()}
                title={t("header.openVerify")}
                className="shrink-0 rounded-full cursor-pointer hover:opacity-80 transition-opacity"
              >
                <Badge tone={statusPill.tone} dot>
                  {statusPill.label}
                </Badge>
              </button>
            ) : undefined
          }
          documentLanguage={documentLanguage}
          // Dịch tốn credit ⇒ chỉ Lead/Analyst; mode 1 giữ ngôn ngữ file, không dịch (D3)
          onTranslate={!mode1 && canEdit ? () => setTranslateOpen(true) : undefined}
        />
        )}

        <Collapse axis="x" open={rightPanel !== null}>
        <ResizeHandle active={panel.resizing} onStart={panel.startResize} onReset={panel.reset} label={t("page.resizePanel")} />
        <div id="workspace-right-panel" style={{ width: panel.width }} className="h-full shrink-0">
        {shownPanel === "tools" && (
          // MỘT khung duy nhất: tiêu đề có ngay khi mở (dự án nhập SRS mở sẵn), thân giữ chỗ tới khi Spine về rồi thay
          // tại chỗ — khung không bị tháo ra dựng lại (không nháy, focus / tham chiếu tới panel vẫn giữ)
          <ToolsPanelFrame title={mode1 ? t("page.toolsMode1") : t("page.toolsRecord")} closeLabel={t("page.closeRecord")} onClose={() => setRightPanel(null)}>
            {!spine ? (
              <ToolsPanelSkeleton />
            ) : (
              <>
                {mode1 && (
                  <Mode1WorkspaceTools
                    projectId={projectId}
                    flags={flags}
                    onSpineChanged={() => onSpineChanged()}
                    readOnly={!canEdit}
                    orgRole={ws.orgRole}
                    sectionName={panelSectionName}
                    onTemplateChanged={handleTemplateChanged}
                    templateAvailability={templateAvailability}
                    refreshToken={documentRefreshToken}
                    onRedraw={canEdit ? handleRedrawDiagrams : undefined}
                    onShowSection={showSection}
                    flagsFocus={flagsFocus}
                    onShowFlag={showFlag}
                    onResolveYellow={yellowResolvable ? () => resolveQueue.startLevel("yellow") : undefined}
                    onResolveRed={redResolvable ? () => resolveQueue.startLevel("red") : undefined}
                  />
                )}
                {/* FLF-395: dự án mode 2 đã có baseline vẫn đổi mẫu được — thẻ chỉ hiện khi có việc (kẹt, hoàn tác, mục thiếu) */}
                {!mode1 && canChangeTemplate && canEdit && (
                  <TemplateChangeEntry
                    projectId={projectId}
                    availability={templateAvailability}
                    flags={flags}
                    sectionName={panelSectionName}
                    onChanged={handleTemplateChanged}
                    onDraftSection={requiredTemplate ? (label) => startEditing(t("userText.draftSection", { label })) : undefined}
                  />
                )}
                {/* UC-85: Lead lưu cấu trúc dự án thành mẫu bất cứ lúc nào (sau baseline) */}
                {canChangeTemplate && ws.orgRole === "lead" && <SaveStructureEntry projectId={projectId} onCreated={() => setProposalRefresh((n) => n + 1)} />}
                {/* UC-85: đề xuất lưu khung dự án thành mẫu tổ chức (chỉ tác giả baseline thấy) - nằm cạnh lối lưu khung, không chen vào
                    khung chat; kết quả báo bằng toast */}
                {ws.ready && canChangeTemplate && (
                  <TemplateProposalCard
                    projectId={projectId}
                    orgRole={ws.orgRole}
                    refreshToken={documentRefreshToken + proposalRefresh}
                    onSaved={handleTemplateChanged}
                    onDone={setToast}
                  />
                )}
                {/* Ghi Spine thẳng (`/changes`) — mode 1 v3 mọi sửa qua CR nên không hiện */}
                {!mode1 && (
                  <ProjectRecordPanel
                    projectId={projectId}
                    spine={spine}
                    onSubmitOps={async (ops) => void (await submitOps(ops))}
                    onMarkPlaceholder={(id) => void markPlaceholder(id)}
                    busy={savingChange}
                    readOnly={!canEdit}
                    inBriefPhase={inBriefPhase}
                    history={changes.history}
                    historyLoading={changes.historyLoading}
                    onLoadHistory={changes.loadHistory}
                    onEditByChat={(prefill) => startEditing(prefill)}
                    onAnswerInChat={answerInChat}
                    queue={
                      pendingQueueEnabled && pendingQueue.queue
                        ? { ...pendingQueue.queue, items: pendingQueue.queue.items.filter((item) => resolveQueue.pendingKeys.has(item.key)) }
                        : null
                    }
                    queueError={pendingQueueEnabled ? pendingQueue.error : null}
                    flags={flags}
                    onDecideInChat={decideInChat}
                    sectionName={panelSectionName}
                    sources={sourceMap}
                    draftChanges={
                      draftChangesEnabled
                        ? {
                            data: changeTurns.data,
                            loading: changeTurns.loading,
                            error: changeTurns.error,
                            loadDetail: changeTurns.loadDetail,
                            selected: turnFocus.turnId,
                            showSinceImport: turnFocus.sinceImport,
                            onSelect: selectTurn,
                            onToggleSinceImport: toggleSinceImport,
                            sectionName: (id) => panelSectionNames.get(id),
                            screenName: (id) => spine.screens.find((screen) => screen.id === id)?.name,
                            onActiveChange: setDraftChangesOpen,
                          }
                        : null
                    }
                  />
                )}
              </>
            )}
          </ToolsPanelFrame>
        )}

        {shownPanel === "verification" && (
          <VerificationPane
            issues={{
              sectionLabelOf: (id) => panelSectionNames.get(id),
              onShowSection: showSection,
              focusSectionId: issueSectionId,
              // "Hoà giải" cũ: gom các mục đã cũ, AI viết lại cho khớp, xem trước rồi áp (mode 1 sửa qua CR nên không có)
              outdatedCount: outdatedSections,
              onRewriteOutdated: canEdit
                ? () => {
                    editActionRef.current = "outdated";
                    void changes.reconcileOnce();
                  }
                : undefined,
              rewriting: changes.applying && changes.previewSource !== "instruction",
              onEditSection: canEdit ? (label, issue) => startEditing(issue ? t("userText.editFlag", { label, issue }) : t("userText.editSection", { label })) : undefined,
              // FLF-453: "Chấp nhận" / "Chọn phương án" của phát hiện rà soát — đi đúng đường lệnh sửa qua chat (thẻ xem trước, xác nhận)
              onAcceptProposal: canEdit ? (label, issue, proposal, option) => acceptReviewProposal(label, issue, proposal, option) : undefined,
              onDraftSection: canEdit && requiredTemplate ? (label) => startEditing(t("userText.draftSection", { label })) : undefined,
              acceptedSteps,
            }}
            readiness={progress?.readiness ?? null}
            flags={flags}
            flagsLoading={flagsLoading}
            flagsError={hookError(flagsError)}
            flagsBusy={flagsBusy}
            onClose={() => setRightPanel(null)}
            // Mode 1 v3: không có step, không sửa thẳng giả định — cờ chỉ đóng bằng change request
            onSelectStep={mode1 ? undefined : setSelectedStepId}
            onWaive={mode1 || !canEdit ? undefined : handleFlagWaive}
            onKeep={!canEdit ? undefined : handleFlagKeep}
            onRedraw={canEdit ? handleRedrawDiagrams : undefined}
            onAssumptionDecision={mode1 || !canEdit ? undefined : (decision) => void applyAssumptionDecision(decision)}
            onConfirmAllAssumptions={mode1 || !canEdit ? undefined : (ids) => void confirmAllAssumptions(ids)}
            onRecompute={canEdit ? handleFlagRecompute : undefined}
            autoPassedSlot={!mode1 && canEdit ? <AutoPassedChip projectId={projectId} refreshKey={spineState.version} /> : undefined}
            // Mode 1 chốt bản qua release gói CR (UC-52), không đi đường nộp/duyệt baseline 1.0
            baseline={
              mode1
                ? undefined
                : {
                    projectId,
                    flags,
                    role: ws.orgRole,
                    submission: spine?.baseline_submission ?? null,
                    blocking: documentIssues.blocking,
                    blockingFlags: baselineBlockingFlags,
                    comments: comments.comments,
                    busy: baselineBusy,
                    error: baselineError,
                    onSubmit: () => runBaselineAction((v) => submitBaseline(projectId, v)),
                    onApprove: () => runBaselineAction((v) => createBaseline(projectId, v)),
                    onReject: (reason, ids) => runBaselineAction((v) => rejectBaseline(projectId, v, reason, ids)),
                    onOpenComments: openComments,
                  }
            }
          />
        )}

        {shownPanel === "comments" && (
          <CommentsPanel
            projectId={projectId}
            comments={comments.comments}
            loading={comments.loading}
            error={hookError(comments.error)}
            busy={comments.busy}
            canResolve={canEdit}
            isLead={ws.orgRole === "lead"}
            pendingAnchor={pendingComment}
            onCancelPending={() => setPendingComment(null)}
            onSubmit={submitComment}
            onResolve={resolveComment}
            onReply={comments.reply}
            onAssign={comments.assign}
            onShowSection={showSection}
            onFixByChat={canEdit && !mode1 ? fixCommentByChat : undefined}
            focusCommentIds={focusCommentIds}
            onClearFocus={() => setFocusCommentIds(null)}
            onClose={() => setRightPanel(null)}
          />
        )}
        </div>
        </Collapse>

      </main>
      </div>

      {/* Ở phiên phụ, bước đang chạy của phiên chính hiện thành pill thay cho khối tiến trình trong khung chat */}
      {(background || !onPipelineSession) && runner.state.status !== "idle" && (
        <RunPill
          state={runner.state}
          onOpen={() => {
            setBackground(false);
            if (!onPipelineSession && ws.pipelineSession) void ws.selectSession(ws.pipelineSession);
          }}
          onCancel={() => void runner.cancel()}
        />
      )}

      {guidanceUndo && (
        <GuidanceUndoToast
          busy={guidanceUndo.busy}
          onClose={closeGuidanceUndo}
          onUndo={() => {
            const { recordId } = guidanceUndo;
            setGuidanceUndo({ recordId, busy: true });
            void queueFlagWrite(async () => {
              await revertGuidanceRemoval(projectId, recordId);
              void reloadProgress();
              setDocumentRefreshToken((v) => v + 1);
            })
              .then(() => setToast(t("resolveQueue.guidance.undone")))
              .catch((err: unknown) => setToast(userErrorMessage(err)))
              .finally(() => setGuidanceUndo(null));
          }}
        />
      )}
      {shownToast && (
        <div
          role="status"
          className="fixed top-5 left-1/2 -translate-x-1/2 z-50 bg-[#191817] text-white text-body font-semibold px-4 py-2 rounded-full shadow-[0_10px_30px_rgba(0,0,0,0.25)] flex items-center gap-3"
        >
          <span>{shownToast}</span>
          <button
            type="button"
            onClick={() => {
              setToast(null);
              ws.clearNotice();
            }}
            className="text-caption underline cursor-pointer"
          >
            {t("page.close")}
          </button>
        </div>
      )}

      {/* Diff đầy đủ: lệnh sửa (bấm "Xem chi tiết") hoặc lượt cập nhật mục đã cũ (nút trên header tài liệu) */}
      {changes.preview && changes.previewSource === "instruction" && editDetailOpen && mode1 && (
        <CreateCrPreviewModal preview={changes.preview} spine={spineState.spine} onCancel={() => setEditDetailOpen(false)} onCreate={createCrFromPreview} />
      )}
      {changes.preview && ((changes.previewSource === "instruction" && editDetailOpen && !mode1) || changes.previewSource === "reconcile") && (
        <DiffPreviewModal
          preview={changes.preview}
          spine={spineState.spine}
          busy={changes.applying}
          confirmLabel={changes.previewSource === "reconcile" ? t("page.confirmUpdate") : t("page.confirmApply")}
          onCancel={() => (changes.previewSource === "reconcile" ? changes.cancelPreview() : setEditDetailOpen(false))}
          onConfirm={(reason, changeRequest) => {
            editActionRef.current = changes.previewSource === "reconcile" ? "outdated" : "instruction";
            void changes.confirmPreview(reason, changeRequest, fixingCommentId).finally(() => setFixingCommentId(null));
          }}
        />
      )}

      {docsAssistantOpen && isDocsAssistantEnabled && <DocsAssistantPanel projectId={projectId} onClose={() => setDocsAssistantOpen(false)} />}

      {exportOpen && (
        <ExportPanel
          projectId={projectId}
          projectName={documentName}
          projectCode={ws.project?.project_code}
          flags={flags}
          onClose={() => setExportOpen(false)}
          documentLanguage={documentLanguage}
          otherLanguageAvailable={!mode1}
          mockupPending={mockupRun.running ? (mockupRun.run?.pending.length ?? 0) : 0}
          sourceFile={mode1 && ws.project?.start_kind !== "new" && ws.project?.converted_from !== "fpt"}
          // Hai lớp phủ không chồng nhau: đóng hộp xuất rồi mới mở hộp dịch
          onTranslate={
            !mode1 && canEdit
              ? (locale?: DocumentLanguage, target?: { baselineId?: string }) => {
                  setExportOpen(false);
                  if (locale) {
                    setTranslateStatus(undefined);
                    setTranslateLocale(locale);
                    setTranslateTarget(target);
                  }
                  setTranslateOpen(true);
                }
              : undefined
          }
        />
      )}

      {/* FLF-410: vẽ lại ảnh gốc của màn bằng mockup (nút dưới mục trong tài liệu) */}
      {mockupScreenId && mockupSummary && (
        <ScreenMockupDialog
          projectId={projectId}
          screens={mockupSummary.originals}
          screenId={mockupScreenId}
          currentMode={mockupSummary.screens.find((s) => s.screen_id === mockupScreenId && s.enabled)?.mode}
          primaryColor={ws.project?.screenTheme?.primaryColor}
          onClose={() => setMockupScreenId(null)}
          onStarted={mockupRun.started}
        />
      )}

      {/* FLF-334 B / FLF-466: dự án Mode 1 / Mode 2 đều mở được hộp dịch (dịch nốt để tải version bằng ngôn ngữ khác) */}
      {canEdit && (
        <TranslateDialog
          projectId={projectId}
          open={translateOpen}
          initialStatus={translateStatus}
          canTopUp={ws.orgRole === "lead"}
          locale={translateLocale}
          baselineId={translateTarget?.baselineId}
          version={translateTarget?.version}
          onClose={() => {
            setTranslateOpen(false);
            setTranslateStatus(undefined);
            setTranslateLocale(undefined);
            setTranslateTarget(undefined);
          }}
          onDone={handleTranslated}
          onAlreadyComplete={handleTranslated}
        />
      )}

      {/* Cài đặt sơ đồ từ menu ⋯ của header: cùng hộp thoại trước đây mở từ thẻ dự án; xong thì đọc lại project + tài liệu */}
      <ProjectActionDialogs
        target={diagramSetting && ws.project ? { action: diagramSetting, project: ws.project } : null}
        onClose={() => setDiagramSetting(null)}
        onDone={handleTemplateChanged}
      />

      {mode1 && (
        <Suspense fallback={null}>
          <Mode1Popup projectId={projectId} projectName={documentName} onChanged={() => onSpineChanged()} readOnly={!canEdit} myUserId={ws.user?.id ?? null} orgRole={ws.orgRole ?? null} onSaveAsReference={(file) => void saveReuploadAsReference(file)} />
        </Suspense>
      )}
      {/* FLF-457: trước baseline (đang soạn) chỉ có popup upload lại; chỗ nhận thành lệnh sửa qua chat */}
      {!mode1 && canEdit && ws.project && (
        <Suspense fallback={null}>
          <Mode1Popup
            projectId={projectId}
            projectName={documentName}
            readOnly={!canEdit}
            beforeBaseline
            onApplyViaChat={(instruction) => void sendEditInstruction(instruction)}
            onSaveAsReference={(file) => void saveReuploadAsReference(file)}
          />
        </Suspense>
      )}
    </div>
    </ReferenceViewerProvider>
    </RefNamesContext.Provider>
    </SectionNamesContext.Provider>
  );
}
