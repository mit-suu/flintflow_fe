"use client";

import { createContext, Fragment, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import DropdownMenu from "@/components/ui/DropdownMenu";
import Icon from "@/components/ui/Icon";
import Skeleton from "@/components/ui/Skeleton";
import { ApiClientError } from "@/lib/api/client";
import { fetchDocumentImage, IMAGE_CHANGED, MEDIA_NOT_EMBEDDABLE, parseImageRef } from "@/lib/api/document-images";
import { fetchDiagramPng } from "@/lib/api/spine";
import { tStep } from "@/lib/i18n";
import { hookErrorText } from "@/lib/hook-errors";
import { shownDocumentLanguage } from "@/lib/document-language";
import { blockHasRealText, isGuidanceOnly } from "@/lib/instruction-text";
import { isFigureTableListHeading } from "@/lib/figure-table-lists";
import { useDocument, type DocumentUpdate, type UseDocumentResult } from "../hooks/useDocument";
import AnchoredPopover from "./AnchoredPopover";
import DocumentLanguageChip from "./DocumentLanguageChip";
import DocumentUpdatePill from "./DocumentUpdatePill";
import { blockRegionKey, sectionRegionKey } from "./document-diff";
import type { Block, InlineRun, RenderedSection, SectionStatus, TableCell } from "@/types/document";
import type { Flag } from "@/types/flags";
import type { DocumentLanguage } from "@/types/project";
import type { RequirementSourceRef } from "@/types/sources";
import { isBlockingFlag } from "./flag-rules";
import SourceChip, { sectionEntityPath } from "./SourceChip";
import { AiFollowBar } from "@/components/ui/ai-follow-bar";
import { useAiFollow } from "@/lib/hooks/use-ai-follow";

/** Mảng rỗng cố định — không tạo mảng mới mỗi lần render (deps của memo/hook ổn định). */
const EMPTY_IDS: readonly string[] = [];
import { userErrorMessage } from "@/lib/api/error-messages";

interface DocumentPaneProps {
  projectId: string;
  projectName?: string;
  /**
   * FLF-431 (FLF-413 #16): số các baseline đã ký. Bản làm việc mang đúng số một baseline (chưa có CR nào đẩy lên số phụ) thì
   * nội dung chính là bản đã ký ⇒ nhãn "Baseline", không phải `DRAFT`.
   */
  baselineVersions?: readonly string[];
  /** Cờ mở, dùng để gắn nút "xem tại step" theo `section_id` (nguồn duy nhất đáng tin cho map này). */
  flags?: Flag[];
  /**
   * Trạng thái tài liệu do chủ của `useDocument` (trang workspace) giữ — một instance duy nhất, nên cũng thấy được lúc tài
   * liệu mới về để đánh dấu mục đang / vừa cập nhật. Không truyền ⇒ pane tự tải bằng `refreshToken` + `documentLanguage`.
   */
  doc?: UseDocumentResult;
  onSelectStep?: (stepId: string) => void;
  /** Chỉ dùng khi không truyền `doc`: tăng để buộc tải lại tài liệu. */
  refreshToken?: number;
  /**
   * Mode 1 v2 (FLF-185): step sở hữu section chưa có nội dung — hiện "Chưa có nội dung — chạy step X" thay câu chung.
   */
  emptyHintOf?: (sectionId: string) => EmptyHint | undefined;
  /**
   * Mode 1 v3 (bám BPMN): không có step ⇒ ẩn nhãn trạng thái theo step (Accepted/Draft…), mục trống mời tạo change
   * request thay vì "chờ step chạy".
   */
  mode1?: boolean;
  /** "Sửa mục này" trên từng mục — nhận nhãn mục (`§3.2 Actors`) để điền sẵn lệnh sửa vào ô chat. */
  onEditSection?: (sectionLabel: string) => void;
  /**
   * FLF-278: "Nhờ AI soạn" trên mục riêng còn trống của mẫu bắt buộc (`custom:*`) — điền sẵn lệnh soạn nháp vào ô chat, BA tự
   * gửi; trước baseline ra bản xem trước, sau baseline thành change request như mọi lệnh sửa. Không truyền ⇒ không có nút.
   */
  onDraftSection?: (sectionLabel: string) => void;
  /**
   * Dự án theo mẫu cố định (mẫu bắt buộc lẫn mẫu công ty của dự án có sẵn): mục riêng là **mục của mẫu**, không phải mục
   * ngoài mẫu FlintFlow; "Nhờ AI soạn" có ở mọi mục mẫu còn trống, không chỉ `custom:*`.
   */
  requiredTemplate?: boolean;
  /**
   * "Góp ý" trên từng mục (UC-49): ghim lời nhắn vào mục, **không** đổi nội dung (BR-05) nên vẫn giữ
   * nguyên tắc document pane read-only. Không truyền ⇒ không có nút (trang xem, mode 1).
   */
  onCommentSection?: (anchor: { sectionId: string; label: string }) => void;
  /** Số góp ý đang mở của một mục — vẽ chấm số trên header mục, bấm mở panel Góp ý. */
  commentCountOf?: (sectionId: string) => number;
  /** BF §3.2: người khác đang có bản sửa chưa xác nhận ở mục này (mode 1). */
  pendingProposalsOf?: (sectionId: string) => { cr_id?: string; who: string }[];
  onOpenSectionComments?: (sectionId: string) => void;
  /**
   * Chip trạng thái duy nhất trên header: số vấn đề phải xử lý (cờ đỏ + mục cần viết lại) và số gợi ý (cờ vàng).
   * Bấm mở panel "Kiểm tra tài liệu".
   */
  issues?: { blocking: number; suggestions: number };
  onOpenIssues?: () => void;
  /** Dự án import: nút đỏ / vàng mở danh sách cờ màu đó (panel Kiểm & chốt) thay vì panel kiểm tra. */
  onOpenFlags?: (level: "red" | "yellow") => void;
  /** Dự án import: nút vàng mở popup (giải quyết lần lượt + xem danh sách); không có ⇒ mở thẳng danh sách. */
  flagMenu?: FlagMenu;
  /** Popup nút đỏ (dự án import): hàng đợi cờ đỏ, để Giữ nguyên cờ đỏ AI kèm lý do hoặc sửa qua CR. */
  redFlagMenu?: FlagMenu;
  /** Bấm chấm số trên một mục ⇒ mở panel kiểm tra, lọc theo mục đó. */
  onOpenSectionIssues?: (sectionId: string) => void;
  /** Lỗi của lượt viết lại các mục cũ. */
  rewriteError?: string | null;
  /** Báo danh sách mục đang hiển thị — panel kiểm tra dùng để gọi tên mục (`§2.2.2 Actors`). */
  onSectionsLoaded?: (sections: readonly RenderedSection[]) => void;
  /**
   * Danh sách version mở từ chip version (mode 1: version, tải về, file gốc, so sánh) — `close` đóng popup sau một hành
   * động. Bỏ trống ⇒ chip chỉ hiển thị.
   */
  versionMenu?: (close: () => void) => ReactNode;
  /** Pill trạng thái chốt bản cạnh chip version (baseline / gói thay đổi) — nơi gọi dựng vì chữ phụ thuộc vai trò. */
  statusPill?: ReactNode;
  /** Nút thêm ở cuối header (vd. thoát mở rộng trang). */
  headerEnd?: ReactNode;
  /**
   * FLF-495: chế độ "Xem CR trên tài liệu" - có nội dung ⇒ thay phần thân tài liệu bằng nội dung này (thanh tiêu đề + chip version
   * giữ nguyên). Trang workspace truyền `CrDocumentDiffView`; pane không biết gì về CR.
   */
  crDocumentView?: ReactNode;
  /**
   * Pill trạng thái việc chạy nền (FLF-410: lượt vẽ mockup) — nhỏ, dính góc dưới trái khung tài liệu (giữa đáy là chỗ pill
   * "có bản mới"); không thêm gì lên header.
   */
  footerStatus?: ReactNode;
  /**
   * Nút "Vẽ lại sơ đồ" dưới các hình của một mục. Ảnh tới FE đã là PNG thật (BE thay `diagram-ref:<id>` lúc trả tài liệu),
   * không còn id sơ đồ ⇒ nút theo MỤC, trang workspace biết mục nào có sơ đồ nào qua `diagrams[].section`.
   * Không truyền ⇒ không có nút (mode 1, trang xem read-only).
   */
  onRedrawSection?: (sectionId: string) => Promise<void>;
  /** Mục có sơ đồ vẽ lại được (có trong `diagrams[]` của Spine). */
  hasDiagrams?: (sectionId: string) => boolean;
  /**
   * Nút "Thử lại" trong khung sơ đồ vẽ lỗi (BE gửi `png = "diagram-error:<id>"`). Không truyền ⇒ khung chỉ báo lỗi,
   * không có nút (mode 1, Viewer).
   */
  onRedrawDiagram?: (diagramId: string) => Promise<void>;
  /**
   * FLF-410 (dự án import): mục §3.x.y chứa ảnh gốc của một màn ⇒ `enabled` cho biết đang hiện mockup thay ảnh gốc. Không
   * truyền / `undefined` ⇒ không có nút.
   */
  screenMockupOf?: (sectionId: string) => { enabled: boolean; pending: boolean } | undefined;
  /** Mục AI đang soạn trong lượt chạy hiện tại (event `stage.section_ids`): dải quét + thanh theo dõi AI. */
  aiWritingSectionIds?: readonly string[];
  /** Mốc bắt đầu lượt chạy (ms epoch) cho đồng hồ của thanh theo dõi. */
  aiWritingSince?: number | null;
  /**
   * UC-93: mục của lượt thay đổi đang chọn ở panel "Thay đổi" (hoặc mọi mục đã đổi so với file tải lên) ⇒ tô như mục vừa cập
   * nhật và cuộn tới mục đầu tiên. Rỗng / không truyền ⇒ không tô.
   */
  focusSectionIds?: readonly string[];
  /** "Vẽ lại bằng mockup" (mở hộp chọn kiểu + phạm vi) / "Dùng ảnh gốc" (0 credit) cho màn của mục. */
  onScreenMockup?: (sectionId: string, action: "redraw" | "original") => Promise<void> | void;
  /**
   * Ngôn ngữ tài liệu client đã biết (FLF-265, `knownDocumentLanguage`): chip trên header và khoá tải lại — đổi ngôn ngữ
   * là gỡ tài liệu cũ xuống. `null` (mode 1 chưa biết ngôn ngữ file) ⇒ chỉ hiện chip khi BE trả `meta.translation`.
   */
  documentLanguage?: DocumentLanguage | null;
  /**
   * Mở hộp "Dịch tài liệu" khi còn mục chưa dịch. Chỉ truyền cho Lead/Analyst ở mode 2 — không truyền thì cảnh báo
   * "N mục chưa dịch" vẫn hiện nhưng không có nút (Viewer chỉ đọc, mode 1 không dịch — D3).
   */
  onTranslate?: () => void;
  /**
   * Có bản tài liệu mới hơn bản đang hiển thị nhưng user đang thao tác dở nên chưa tự thay nội dung: hiện dải
   * "Có bản mới · Cập nhật" ở đầu tài liệu. Không truyền ⇒ không có dải.
   */
  /** `message` (FLF-487): ai vừa ghi đúng mục người dùng đang sửa — thay câu chung "có bản mới". */
  newerVersion?: { onApply: () => void; message?: string } | null;
  /**
   * FLF-443: nguồn tài liệu theo đường dẫn phần tử (`sourcesByPath`) ⇒ chip "Nguồn · n" ở đoạn / dòng / mục và cạnh tiêu đề
   * mục chi tiết function / feature. Không truyền ⇒ không có chip.
   */
  sources?: ReadonlyMap<string, RequirementSourceRef[]>;
}

/** "Vẽ lại sơ đồ" của một mục: vẽ lại bằng code hiện tại dù dữ liệu không đổi (vd đổi kiểu đường ERD). */
/** FLF-410: mục có ảnh gốc của màn (dự án import) ⇒ vẽ lại bằng mockup hoặc dùng lại ảnh gốc. */
function ScreenMockupButtons({ enabled, onAction }: { enabled: boolean; onAction: (action: "redraw" | "original") => Promise<void> | void }) {
  const t = useTranslations("workspace.document.screenMockup");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const restoreOriginal = async () => {
    setBusy(true);
    setError(null);
    try {
      await onAction("original");
    } catch (err) {
      setError(userErrorMessage(err, t("useOriginalFailed")));
    } finally {
      setBusy(false);
    }
  };
  const style = "inline-flex items-center gap-1 text-caption font-bold px-2 py-0.5 rounded-full text-primary hover:bg-primary-soft cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed";
  return (
    <div className="flex items-center justify-center gap-2 mb-2">
      <button type="button" onClick={() => void onAction("redraw")} disabled={busy} className={style}>
        <Icon name="refresh" size={11} />
        {t("redraw")}
      </button>
      {enabled && (
        <button type="button" onClick={() => void restoreOriginal()} disabled={busy} className={style}>
          <Icon name="file" size={11} />
          {t("useOriginal")}
        </button>
      )}
      {error && <span className="text-caption text-error">{error}</span>}
    </div>
  );
}

function RedrawSectionButton({ onRedraw }: { onRedraw: () => Promise<void> }) {
  const t = useTranslations("workspace.document");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const redraw = async () => {
    setBusy(true);
    setError(null);
    try {
      await onRedraw();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("redrawFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center justify-center gap-2 mb-2">
      <button
        type="button"
        onClick={() => void redraw()}
        disabled={busy}
        title={t("redrawTitle")}
        className="inline-flex items-center gap-1 text-caption font-bold px-2 py-0.5 rounded-full text-primary hover:bg-primary-soft cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Icon name="refresh" size={11} />
        {busy ? t("redrawing") : t("redraw")}
      </button>
      {error && <span className="text-caption text-error">{error}</span>}
    </div>
  );
}

/** Vị trí [đầu, cuối] của cụm ảnh liền nhau đầu tiên trong mục; không có ảnh ⇒ null. */
export const firstImageRun = (blocks: readonly Block[]): [number, number] | null => {
  const start = blocks.findIndex((b) => b.type === "image");
  if (start < 0) return null;
  let end = start;
  while (blocks[end + 1]?.type === "image") end++;
  return [start, end];
};

/** Nhãn đọc được của một mục: `§2.2.2 Actors`. */
export const sectionLabel = (section: Pick<RenderedSection, "number" | "heading">): string =>
  `§${section.number ? `${section.number} ` : ""}${section.heading}`;

/** Key React của từng mục: `id`, lần lặp thứ n của cùng `id` ⇒ `id#n` (không trùng key, mục không lặp giữ key cũ). */
export const sectionRenderKeys = (sections: readonly Pick<RenderedSection, "id">[]): string[] => {
  const seen = new Map<string, number>();
  return sections.map(({ id }) => {
    const n = seen.get(id) ?? 0;
    seen.set(id, n + 1);
    return n === 0 ? id : `${id}#${n}`;
  });
};

export interface EmptyHint {
  stepId: string;
}

/** Chữ của nhãn: `workspace.document.status.<status>`. */
const STATUS_BADGE: Record<SectionStatus, { style: string } | null> = {
  accepted: { style: "bg-success-soft text-success" },
  // `draft` là trạng thái mặc định của mọi mục chưa chốt: gắn nhãn cho tất cả thì nhãn thành nhiễu, không thành tin
  draft: null,
  stale: { style: "bg-accent-gold-soft text-accent-gold-text" },
  derived: { style: "bg-surface-container-high text-on-surface-variant" },
};

const runClass = (run: InlineRun): string =>
  [run.bold ? "font-bold" : "", run.italic ? "italic" : "", run.code ? "font-mono bg-surface-container-high px-1 rounded-[4px]" : ""]
    .filter(Boolean)
    .join(" ");

export const Runs = ({ runs }: { runs: InlineRun[] }) => (
  <>
    {runs.map((run, i) => (
      <span key={i} className={runClass(run) || undefined}>
        {run.text}
      </span>
    ))}
  </>
);

const Cell = ({ cell }: { cell: TableCell }) => <Runs runs={cell} />;

/**
 * Báo "ảnh đã vẽ lại sau khi tài liệu dựng" (`409 IMAGE_CHANGED`) cho chủ của tài liệu để tải lại — truyền qua context vì
 * ảnh nằm sâu trong mục → block. Ngoài `DocumentPane` (không có Provider) thì không có gì để gọi.
 */
const ImageChangedContext = createContext<(() => void) | null>(null);

/** Hai lượt tải lại vì `IMAGE_CHANGED` cách nhau tối thiểu chừng này — chặn vòng lặp nếu BE vẫn lệch hash. */
const IMAGE_RELOAD_MIN_GAP_MS = 10_000;

/** Vùng giữ chỗ khi ảnh đang tải: chiều cao cố định để chữ bên dưới không nhảy khi ảnh về. */
const IMAGE_PLACEHOLDER_CLASS = "w-full min-h-[240px] grid place-items-center rounded-inner bg-surface-container text-caption text-on-surface-subtle italic";

/**
 * Ảnh trong tài liệu, ba dạng `png`:
 * - base64 thật (ảnh giữ chỗ, BE cũ, export): hiện thẳng;
 * - `image-ref:<kind>:<id>[:<locale>]@<hash>`: tải Blob qua `lib/api` (Blob nhớ theo token, ảnh đã có không tải lại), mỗi lần
 *   mount tạo object URL riêng và thu hồi khi gỡ / đổi token;
 * - `diagram-ref:<id>` (dạng cũ): tải PNG của sơ đồ.
 */
function DocumentImage({ projectId, png, caption }: { projectId: string; png: string; caption?: string }) {
  const t = useTranslations("workspace.document");
  const loadFailed = t("diagramLoadFailed");
  const mediaLoadFailed = t("mediaLoadFailed");
  const onImageChanged = useContext(ImageChangedContext);
  const onImageChangedRef = useRef(onImageChanged);
  useEffect(() => {
    onImageChangedRef.current = onImageChanged;
  }, [onImageChanged]);
  const imageRef = parseImageRef(png);
  const isImageRef = imageRef !== null;
  const isMediaRef = imageRef?.kind === "media";
  const isDiagramRef = png.startsWith("diagram-ref:");
  const loadsRemotely = isImageRef || isDiagramRef;
  const directSrc = loadsRemotely ? null : `data:image/png;base64,${png}`;
  // Gắn kết quả với token đã tải: đổi `png` thì kết quả cũ (URL đã thu hồi) không bị dùng nhầm cho ảnh mới
  const [resolved, setResolved] = useState<{ png: string; url: string } | null>(null);
  const [failure, setFailure] = useState<{ png: string; message: string } | null>(null);
  // Ảnh gốc mode 1 mà BE xác nhận không phải PNG/JPEG (`415`) hoặc không có (`404`) ⇒ khung giữ chỗ + chú thích, không phải lỗi
  const [notEmbedded, setNotEmbedded] = useState<{ png: string; message: string } | null>(null);
  // Bấm "Thử lại" ở ảnh gốc lỗi (404 / 503 / mạng) ⇒ tăng để effect tải lại; lượt lỗi không bị cache ở `lib/api`
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!loadsRemotely) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    const load = isImageRef
      ? fetchDocumentImage(projectId, png).then((blob) => URL.createObjectURL(blob))
      : fetchDiagramPng(projectId, png.slice("diagram-ref:".length));
    load
      .then((url) => {
        // Unmount (hoặc đổi `png`) trước khi tải xong: URL vừa tạo không còn ai thu hồi ở cleanup — thu hồi ngay tại đây.
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        objectUrl = url;
        setResolved({ png, url });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Ảnh đã vẽ lại: tải lại tài liệu để có tham chiếu mới, trong lúc đó vẫn giữ khung chờ thay vì báo lỗi
        if (isImageRef && err instanceof ApiClientError && err.code === IMAGE_CHANGED && onImageChangedRef.current) {
          onImageChangedRef.current();
          return;
        }
        // Chỉ khi BE xác nhận sai định dạng mới nói "định dạng không hỗ trợ" — lỗi khác không đoán lý do
        if (isMediaRef && err instanceof ApiClientError && (err.status === 415 || err.code === MEDIA_NOT_EMBEDDABLE)) {
          setNotEmbedded({ png, message: t("mediaNotEmbedded") });
          return;
        }
        // FLF-411: BE xác nhận không có ảnh này (404) — lỗi vĩnh viễn, thử lại vô ích ⇒ khung giữ chỗ trung tính, không nút
        if (isMediaRef && err instanceof ApiClientError && err.status === 404) {
          setNotEmbedded({ png, message: t("mediaNotShown") });
          return;
        }
        // Ảnh gốc lỗi tạm thời (storage tạm hỏng, mạng): câu trung tính + nút thử lại
        setFailure({ png, message: isMediaRef ? mediaLoadFailed : userErrorMessage(err, loadFailed) });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    // `loadFailed` / `mediaLoadFailed` chỉ là câu hiển thị — đổi ngôn ngữ không cần tải lại ảnh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, png, isImageRef, isMediaRef, loadsRemotely, attempt]);

  const src = directSrc ?? (resolved?.png === png ? resolved.url : null);
  const error = failure?.png === png ? failure.message : null;
  if (notEmbedded?.png === png) return <div className={IMAGE_PLACEHOLDER_CLASS}>{notEmbedded.message}</div>;
  if (error && isMediaRef) {
    return (
      <div className={IMAGE_PLACEHOLDER_CLASS}>
        <div className="flex flex-col items-center gap-2">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => {
              setFailure(null);
              setAttempt((n) => n + 1);
            }}
            className="not-italic text-primary hover:underline"
          >
            {t("retryDiagram")}
          </button>
        </div>
      </div>
    );
  }
  if (error) return <div className="text-caption text-error italic">{error}</div>;
  if (!src) return <div className={IMAGE_PLACEHOLDER_CLASS}>{t("imageLoading")}</div>;
  // eslint-disable-next-line @next/next/no-img-element -- ảnh render server-side (base64/blob), không phải asset tĩnh Next
  return <img src={src} alt={caption ?? t("imageAlt")} className="max-w-full rounded-inner" />;
}

/** Ô `png` của sơ đồ vẽ lỗi — BE giữ chỗ hình bằng `diagram-error:<id>` thay vì bỏ hình khỏi mục. */
const DIAGRAM_ERROR_PREFIX = "diagram-error:";

/** Khung thay cho sơ đồ vẽ lỗi, ngay tại chỗ hình: báo chưa vẽ được + nút thử lại vẽ đúng sơ đồ đó. */
function DiagramErrorBox({ diagramId, onRetry }: { diagramId: string; onRetry?: (diagramId: string) => Promise<void> }) {
  const t = useTranslations("workspace.document");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const retry = async () => {
    if (!onRetry) return;
    setBusy(true);
    setError(null);
    try {
      await onRetry(diagramId);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("redrawFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div
      role="group"
      aria-label={t("diagramNotDrawn")}
      className="w-full max-w-md aspect-[4/3] flex flex-col items-center justify-center gap-3 p-6 rounded-inner bg-surface-container text-center"
    >
      <Icon name="warning" size={24} className="text-error" />
      <span className="text-body font-bold text-on-surface">{t("diagramNotDrawn")}</span>
      <span className="text-caption text-on-surface-muted">{onRetry ? t("diagramNotDrawnHint") : t("diagramNotDrawnReadOnly")}</span>
      {onRetry && (
        <button
          type="button"
          onClick={() => void retry()}
          disabled={busy}
          className="inline-flex items-center gap-1 text-caption font-bold px-3 py-1 rounded-full bg-primary text-on-primary cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Icon name="refresh" size={11} />
          {busy ? t("redrawing") : t("retryDiagram")}
        </button>
      )}
      {error && <span className="text-caption text-error">{error}</span>}
    </div>
  );
}

/** Trạng thái hiển thị của một vùng (mục / block) so với lượt cập nhật tài liệu — xem `.ff-upd` ở `globals.css`. */
/** `writing` = AI đang soạn mục trong lượt chạy hiện tại (dải quét ngang, `globals.css`). */
type UpdateState = "pending" | "writing" | "fresh" | "settled" | null;

/** Vùng "vừa cập nhật" giữ nền cho tới khi vào khung nhìn chừng này rồi mới nhạt dần. */
export const FRESH_HOLD_MS = 2000;

interface RegionProgress {
  seq: number;
  /** Observer đã báo ít nhất một lượt — trước đó chưa biết vùng nào đang ngoài màn hình nên chưa dựng nhãn nổi. */
  observed: boolean;
  /** Vùng đã từng vào khung nhìn. */
  seen: ReadonlySet<string>;
  /** Vùng đã ở trong khung nhìn đủ `FRESH_HOLD_MS` ⇒ nền nhạt dần. */
  settled: ReadonlySet<string>;
}

const NO_PROGRESS: RegionProgress = { seq: 0, observed: false, seen: new Set(), settled: new Set() };

/**
 * Theo dõi các vùng vừa đổi của lượt cập nhật `update`: vùng nào đã vào khung nhìn (bắt đầu đếm `FRESH_HOLD_MS` để nhạt dần,
 * rời đi trước khi đủ thì đếm lại) và vùng nào chưa ai nhìn thấy (nhãn nổi "N mục vừa cập nhật"). Một observer cho cả lượt.
 */
function useUpdateRegions(scrollRef: { current: HTMLElement | null }, update: DocumentUpdate | null) {
  const [progress, setProgress] = useState<RegionProgress>(NO_PROGRESS);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || !update || update.regions.length === 0) return;
    const seq = update.seq;
    const wanted = new Set(update.regions);
    const elements = new Map<string, Element>();
    root.querySelectorAll<HTMLElement>("[data-update-region]").forEach((el) => {
      const key = el.dataset.updateRegion;
      if (key && wanted.has(key)) elements.set(key, el);
    });
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const add = (field: "seen" | "settled", key: string) =>
      setProgress((prev) => {
        const base = prev.seq === seq ? prev : { ...NO_PROGRESS, seq };
        if (base[field].has(key)) return base;
        return { ...base, [field]: new Set(base[field]).add(key) };
      });
    const visible = (key: string) => {
      add("seen", key);
      if (!timers.has(key)) timers.set(key, setTimeout(() => add("settled", key), FRESH_HOLD_MS));
    };
    const hidden = (key: string) => {
      const timer = timers.get(key);
      if (timer) clearTimeout(timer);
      timers.delete(key);
    };
    const observed = () =>
      setProgress((prev) => (prev.seq === seq ? (prev.observed ? prev : { ...prev, observed: true }) : { ...NO_PROGRESS, seq, observed: true }));

    if (typeof IntersectionObserver === "undefined") {
      // Môi trường không có observer: coi mọi vùng là đang thấy (không dựng nhãn nổi nhầm)
      queueMicrotask(() => {
        elements.forEach((_, key) => visible(key));
        observed();
      });
      return () => timers.forEach((timer) => clearTimeout(timer));
    }
    const keyOf = new Map([...elements].map(([key, el]) => [el, key]));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const key = keyOf.get(entry.target);
          if (!key) continue;
          if (entry.isIntersecting) visible(key);
          else hidden(key);
        }
        observed();
      },
      { root }
    );
    elements.forEach((el) => observer.observe(el));
    return () => {
      observer.disconnect();
      timers.forEach((timer) => clearTimeout(timer));
    };
  }, [scrollRef, update]);

  return update && progress.seq === update.seq ? progress : NO_PROGRESS;
}

/** Bao một block của mục để đánh dấu riêng đoạn vừa đổi mà không đổi bố cục (xem `.ff-upd`). */
function BlockSlot({ regionKey, state, spaced, children }: { regionKey: string; state: UpdateState; spaced: boolean; children: ReactNode }) {
  // `p` trong BlockView tự bỏ lề dưới vì là con cuối — bọc lại thì nó luôn là con cuối nên bù lề ở đây
  return (
    <div data-update-region={regionKey} data-update={state ?? undefined} className={`ff-upd flow-root ${spaced ? "mb-2" : ""}`}>
      {children}
    </div>
  );
}

const HEADING_TAGS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

/** Bảng đứng ngay dưới tiêu đề (tiêu đề section hoặc heading con) — cần khoảng trống để không dính sát tiêu đề. */
export const followsHeading = (blocks: Block[], index: number): boolean => index === 0 || blocks[index - 1]?.type === "heading";

/** Dùng lại ở `view/page.tsx` (read-only) để không lặp logic render Block. */
export function BlockView({
  block,
  projectId,
  afterHeading = false,
  onRedrawDiagram,
  sourceChip,
}: {
  block: Block;
  projectId: string;
  afterHeading?: boolean;
  onRedrawDiagram?: (diagramId: string) => Promise<void>;
  /**
   * FLF-443: chip "Nguồn" cho đoạn / mục / dòng gắn phần tử Spine. Chỉ workspace (`DocumentPane`) truyền; trang `/view` không
   * truyền nên không có chip.
   */
  sourceChip?: (entityPath: string | null | undefined) => ReactNode;
}) {
  const chip = (path: string | null | undefined) => (sourceChip && path ? sourceChip(path) : null);
  switch (block.type) {
    case "heading": {
      const Tag = HEADING_TAGS[Math.min(6, Math.max(1, block.level)) - 1];
      return <Tag className="font-extrabold text-on-surface mt-3 mb-1 text-body">{block.text}</Tag>;
    }
    case "paragraph":
      return (
        <p data-entity-path={block.entity_path ?? undefined} className="mb-2 last:mb-0 text-body text-on-surface-dark leading-[1.65]">
          <Runs runs={block.runs} />
          {chip(block.entity_path)}
        </p>
      );
    case "bullet_list":
      return (
        <ul className="list-disc pl-5 mb-2 space-y-1 text-body leading-[1.65] text-on-surface-dark">
          {block.items.map((item, i) => (
            <li key={i} data-entity-path={block.item_entity_paths?.[i] ?? undefined}>
              <Runs runs={item} />
              {chip(block.item_entity_paths?.[i])}
            </li>
          ))}
        </ul>
      );
    case "numbered_list":
      return (
        <ol className="list-decimal pl-5 mb-2 space-y-1 text-body leading-[1.65] text-on-surface-dark">
          {block.items.map((item, i) => (
            <li key={i} data-entity-path={block.item_entity_paths?.[i] ?? undefined}>
              <Runs runs={item} />
              {chip(block.item_entity_paths?.[i])}
            </li>
          ))}
        </ol>
      );
    case "table":
      return (
        <div className={`ff-scroll overflow-x-auto mb-2 ${afterHeading ? "mt-2" : ""}`}>
          <table className="w-full border-collapse text-body">
            <thead>
              <tr>
                {block.header.map((cell, i) => (
                  <th key={i} className="border border-outline bg-surface-container-low px-2 py-1 text-left font-bold">
                    <Cell cell={cell} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, ri) => (
                <tr key={ri} data-entity-path={block.row_entity_paths?.[ri] ?? undefined}>
                  {row.map((cell, ci) => (
                    <td key={ci} className="border border-outline px-2 py-1 align-top">
                      <Cell cell={cell} />
                      {/* Chip ở ô cuối của dòng */}
                      {ci === row.length - 1 && chip(block.row_entity_paths?.[ri])}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case "image":
      return (
        // `data-doc-figure` + `data-caption`: khung chat CR cuộn tới đúng hình gốc AI giữ nguyên (`showFigureInDocument`)
        <div data-doc-figure="" data-caption={block.caption ?? undefined} className="mb-2 flex flex-col items-center gap-1">
          {block.png.startsWith(DIAGRAM_ERROR_PREFIX) ? (
            <DiagramErrorBox diagramId={block.png.slice(DIAGRAM_ERROR_PREFIX.length)} onRetry={onRedrawDiagram} />
          ) : (
            <DocumentImage projectId={projectId} png={block.png} caption={block.caption} />
          )}
          {block.caption && <span className="text-caption text-on-surface-muted italic">{block.caption}</span>}
        </div>
      );
    case "page_break":
      return <hr className="my-4 border-dashed border-outline" />;
  }
}

/** Mỗi cấp mục con thụt vào thêm bấy nhiêu px (1 → 1.1 → 1.1.1). */
const INDENT_PER_LEVEL = 20;

/** Cấp của section, 0 = mục gốc: theo `level` của BE (1-based), thiếu thì đếm dấu chấm trong số mục. */
export const depthOf = (section: RenderedSection): number =>
  Math.max(0, (section.level || (section.number ? section.number.split(".").length : 1)) - 1);

/** Cỡ chữ tiêu đề theo cấp: mục gốc to nhất, mục con nhỏ dần. */
const HEADING_SIZE = ["text-subtitle", "text-heading", "text-body"] as const;
export const headingSize = (depth: number) => HEADING_SIZE[Math.min(depth, HEADING_SIZE.length - 1)];

/** Heading nhóm (`group:*`) — chỉ tiêu đề chương/mục cha, không phải section có nội dung (contract-change 2026-09-15). */
function GroupHeading({ section }: { section: RenderedSection }) {
  const depth = depthOf(section);
  return (
    <div data-section-id={section.id} className="pt-4 first:pt-0" style={{ marginLeft: depth * INDENT_PER_LEVEL }}>
      <h4 className={`font-extrabold text-on-surface ${headingSize(depth)}`}>
        {section.number ? `${section.number}. ` : ""}
        {section.heading}
      </h4>
    </div>
  );
}

/**
 * Mục chưa có nội dung: một dòng chữ nhạt đứng ngay sau tiêu đề, không phải một khối riêng bên dưới. Tài liệu
 * lúc đầu gần như toàn mục rỗng — để mỗi mục chiếm hai dòng thì cả trang thành bức tường chữ nghiêng lặp lại.
 */
function EmptySection({ hint, onSelectStep, mode1 = false }: { hint?: EmptyHint; onSelectStep?: (stepId: string) => void; mode1?: boolean }) {
  const t = useTranslations("workspace.document");
  const locale = useLocale();
  if (mode1) return <span className="text-body text-on-surface-muted italic">{t("emptyMode1")}</span>;
  if (!hint) return <span className="text-body text-on-surface-muted italic">{t("incompleteShort")}</span>;
  return (
    <span className="text-body italic inline-flex items-baseline gap-1.5 flex-wrap text-on-surface-muted">
      <span>{t("emptyRunStep", { stepId: hint.stepId, label: tStep(hint.stepId, locale) })}</span>
      {onSelectStep && (
        <button type="button" onClick={() => onSelectStep(hint.stepId)} className="not-italic text-caption font-bold text-primary hover:underline cursor-pointer">
          {t("openStep")}
        </button>
      )}
    </span>
  );
}

function SectionView({
  section,
  hasChildren = false,
  projectId,
  issues,
  onOpenIssues,
  pending,
  writing = false,
  regionState,
  onSelectStep,
  emptyHint,
  mode1 = false,
  requiredTemplate = false,
  onEdit,
  onDraft,
  onComment,
  commentCount = 0,
  pendingProposals = [],
  onOpenComments,
  onRedraw,
  onRedrawDiagram,
  screenMockup,
  sources,
}: {
  sources?: ReadonlyMap<string, RequirementSourceRef[]>;
  /** FLF-410: nút vẽ lại ảnh gốc bằng mockup của mục; `pending` ⇒ màn đang chờ lượt vẽ nền (phủ vệt quét lên ảnh). */
  screenMockup?: { enabled: boolean; pending: boolean; onAction: (action: "redraw" | "original") => Promise<void> | void };
  onEdit?: (sectionLabel: string) => void;
  onDraft?: (sectionLabel: string) => void;
  onComment?: (sectionLabel: string) => void;
  /** Số góp ý đang mở của mục này. */
  commentCount?: number;
  /** BF §3.2: CR chưa đóng của người khác đang có đề xuất ở mục này. */
  pendingProposals?: { cr_id?: string; who: string }[];
  onOpenComments?: () => void;
  onRedraw?: () => Promise<void>;
  onRedrawDiagram?: (diagramId: string) => Promise<void>;
  section: RenderedSection;
  /** Mục ngay sau sâu hơn — mục riêng trống mà có mục con là heading bao của mẫu, không cần soạn. */
  hasChildren?: boolean;
  projectId: string;
  /** Vấn đề đang mở của mục: số lượng và có cái nào chặn chốt bản không. */
  issues?: { count: number; blocking: boolean };
  onOpenIssues?: () => void;
  /** Mục đang chờ bản mới (thao tác của chính tab đang ghi). */
  pending: boolean;
  /** AI đang soạn mục này trong lượt chạy hiện tại. */
  writing?: boolean;
  /** Trạng thái của một vùng vừa đổi theo khoá `sectionRegionKey` / `blockRegionKey`. */
  regionState: (regionKey: string) => UpdateState;
  onSelectStep?: (stepId: string) => void;
  emptyHint?: EmptyHint;
  mode1?: boolean;
  requiredTemplate?: boolean;
}) {
  // Hook gọi trước mọi `return` sớm (rules-of-hooks)
  const t = useTranslations("workspace.document");
  if (section.id.startsWith("group:")) return <GroupHeading section={section} />;
  const sourceChip = sources
    ? (path: string | null | undefined) => {
        const refs = path ? sources.get(path) : undefined;
        return refs ? <SourceChip refs={refs} /> : null;
      }
    : undefined;
  const sectionChip = sourceChip?.(sectionEntityPath(section.id));
  const badge = section.status && !mode1 ? STATUS_BADGE[section.status] : null;
  // `feature:*` (§3.2…) chỉ là tiêu đề nhóm, Spine feature không có thân — nội dung nằm ở các function con (FLF-248)
  // P07 (câu 3): mục chỉ có chữ hướng dẫn của mẫu cũng là mục chưa soạn — nhãn như mục trống, hướng dẫn mờ bên dưới
  const guidanceOnly = isGuidanceOnly(section.blocks);
  const showEmpty = (section.blocks.length === 0 || guidanceOnly) && !section.id.startsWith("feature:");
  const custom = section.id.startsWith("custom:");
  // Mục riêng của mẫu chỉ có chữ hướng dẫn (`[Describe …]`) vẫn là mục trống — như BE (cờ mục mẫu, thư viện tổ chức)
  const customEmpty = custom && !section.blocks.some(blockHasRealText);
  // Mẫu cố định: mọi mục của mẫu còn trống (kể cả mục map vào mục FlintFlow) đều mời soạn
  const templateEmpty = requiredTemplate ? showEmpty || !section.blocks.some(blockHasRealText) : customEmpty
  const depth = depthOf(section);
  const updateState: UpdateState = pending ? "pending" : writing ? "writing" : regionState(sectionRegionKey(section.id));
  // FLF-410: ảnh màn hình của mục = cụm ảnh liền nhau đầu tiên (mockup web + mobile, hoặc ảnh gốc) — nút vẽ lại đặt ngay dưới
  // cụm này, vệt quét chỉ phủ cụm này (sơ đồ khác trong mục không bị phủ)
  const screenImages = screenMockup ? firstImageRun(section.blocks) : null;
  const inScreenImages = (i: number) => screenImages !== null && i >= screenImages[0] && i <= screenImages[1];
  return (
    <article
      data-section-id={section.id}
      data-update-region={sectionRegionKey(section.id)}
      data-update={updateState ?? undefined}
      aria-busy={updateState === "pending" || updateState === "writing" || undefined}
      // Mục con thụt vào so với mục cha (inline style: độ sâu là dữ liệu, không phải class tĩnh); −12px bù phần đệm
      // ngang dành cho nền nổi bật, để chữ của mục gốc thẳng hàng với heading nhóm
      style={{ marginLeft: depth * INDENT_PER_LEVEL - 12 }}
      // Không khung/viền: tài liệu đọc liền mạch như bản xuất. Mục đang / vừa cập nhật nổi lên bằng nền tím nhạt + vạch
      // trái (`.ff-upd`, globals.css) — chỉ là hiển thị, không liên quan dữ liệu hay file xuất.
      className="ff-upd ff-upd-section group/section -mr-3 px-3 py-1.5 rounded-control flex flex-col gap-1.5"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-baseline gap-2 min-w-0 flex-wrap">
          <h5 className={`font-bold text-on-surface ${headingSize(depth)}`}>
            {section.number ? `${section.number}. ` : ""}
            {section.heading}
          </h5>
          {sectionChip}
          {showEmpty && <EmptySection hint={emptyHint} onSelectStep={onSelectStep} mode1={mode1} />}
          {pendingProposals.length > 0 && (
            // BF §3.2 "Hai người sửa cùng lúc": không khoá, chỉ báo ai đang có bản sửa chưa xác nhận ở mục này
            <span className="text-caption font-bold text-[#8A6D1F]" aria-label={t("pendingProposalsAria")}>
              {pendingProposals.map((p) => (p.cr_id ? t("pendingProposal", { who: p.who, crId: p.cr_id }) : t("pendingPreview", { who: p.who }))).join(" · ")}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          {custom && (
            <span className="text-caption font-extrabold px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant" title={requiredTemplate ? t("templateSectionTitle") : t("customTitle")}>
              {requiredTemplate ? t("templateSection") : t("custom")}
            </span>
          )}
          {section.awaiting_reaccept && (
            <span className="text-caption font-extrabold px-2 py-0.5 rounded-full bg-accent-gold-soft text-accent-gold-text">{t("awaitingReaccept")}</span>
          )}
          {badge && section.status && (
            // Nhãn "Cũ" bấm được: mở Kiểm & chốt, nơi có nút "Viết lại cho khớp" (FLF-493 #29)
            section.status === "stale" && onOpenIssues ? (
              <button
                type="button"
                onClick={onOpenIssues}
                title={t("openIssuesTitle")}
                className={`text-caption font-extrabold px-2 py-0.5 rounded-full cursor-pointer ${badge.style}`}
              >
                {t(`status.${section.status}`)}
              </button>
            ) : (
              <span className={`text-caption font-extrabold px-2 py-0.5 rounded-full ${badge.style}`}>{t(`status.${section.status}`)}</span>
            )
          )}
          {issues && issues.count > 0 && (
            // Chỉ một chấm + số: nội dung vấn đề nằm trong panel, tài liệu giữ để đọc
            <button
              type="button"
              onClick={onOpenIssues}
              title={t("issuesTitle")}
              aria-label={t("issuesAria", { count: issues.count })}
              className={`flex items-center gap-1 text-caption font-bold px-2 py-0.5 rounded-full cursor-pointer ${
                issues.blocking ? "bg-error-container text-error" : "bg-accent-gold-soft text-accent-gold-text"
              }`}
            >
              <span aria-hidden className={`w-1.5 h-1.5 rounded-full ${issues.blocking ? "bg-error" : "bg-accent-gold"}`} />
              {issues.count}
            </button>
          )}
          {commentCount > 0 && (
            // Tông trung tính để không lẫn với chấm cờ đỏ/vàng ngay bên cạnh
            <button
              type="button"
              onClick={onOpenComments}
              disabled={!onOpenComments}
              title={t("commentsTitle")}
              className="flex items-center gap-1 text-caption font-bold px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant enabled:cursor-pointer disabled:cursor-default"
            >
              <Icon name="feedback" size={11} />
              {commentCount}
            </button>
          )}
          {onComment && (
            // Ghim góp ý vào đúng mục đang đọc. Không đổi nội dung (BR-05) — document pane vẫn read-only
            <button
              type="button"
              onClick={() => onComment(sectionLabel(section))}
              className="opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100 text-caption font-bold px-2 py-0.5 rounded-full text-primary hover:bg-primary-soft cursor-pointer transition-opacity"
            >
              {t("comment")}
            </button>
          )}
          {onDraft && templateEmpty && !hasChildren && !section.id.startsWith("feature:") && (
            // Mục riêng của mẫu còn trống: luôn hiện (không chờ rê chuột) — chỉ điền sẵn lệnh, BA tự gửi
            <button
              type="button"
              onClick={() => onDraft(sectionLabel(section))}
              className="text-caption font-bold px-2 py-0.5 rounded-full text-primary hover:bg-primary-soft cursor-pointer"
            >
              {t("draftSection")}
            </button>
          )}
          {onEdit && (
            // Hiện khi rê chuột / focus vào mục: sửa ngay chỗ đang đọc, lệnh gõ tiếp ở ô chat
            <button
              type="button"
              onClick={() => onEdit(sectionLabel(section))}
              className="opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100 text-caption font-bold px-2 py-0.5 rounded-full text-primary hover:bg-primary-soft cursor-pointer transition-opacity"
            >
              {t("editSection")}
            </button>
          )}
        </div>
      </div>
      {guidanceOnly && (
        // Chữ hướng dẫn của mẫu: chỉ để người soạn biết mục cần gì — mờ, không phải nội dung (bản Word không in)
        <div data-template-guidance className="flex flex-col gap-1 opacity-60 italic text-on-surface-muted">
          {section.blocks.map((block, i) => (
            <BlockView key={i} block={block} projectId={projectId} afterHeading={followsHeading(section.blocks, i)} />
          ))}
        </div>
      )}
      {section.blocks.length > 0 && !guidanceOnly && (
        <>
          {section.blocks.map((block, i) => (
            <Fragment key={i}>
            <BlockSlot
              regionKey={blockRegionKey(section.id, i)}
              state={regionState(blockRegionKey(section.id, i))}
              spaced={block.type === "paragraph" && i < section.blocks.length - 1}
            >
              {screenMockup?.pending && inScreenImages(i) ? (
                // Màn đang chờ vẽ mockup: ảnh cũ mờ dưới vệt quét, tới lượt xong thì tài liệu tải lại thay ảnh mới
                <div className="relative" aria-busy>
                  <BlockView block={block} projectId={projectId} afterHeading={followsHeading(section.blocks, i)} onRedrawDiagram={onRedrawDiagram} sourceChip={sourceChip} />
                  <Skeleton className="absolute inset-0 opacity-85 rounded-inner" />
                  <span className="absolute inset-0 flex items-center justify-center text-body font-bold text-on-surface-variant">{t("screenMockup.drawing")}</span>
                </div>
              ) : (
                <BlockView
                  block={block}
                  projectId={projectId}
                  afterHeading={followsHeading(section.blocks, i)}
                  onRedrawDiagram={onRedrawDiagram}
                  sourceChip={sourceChip}
                />
              )}
            </BlockSlot>
            {/* Ngay dưới ảnh màn hình (mục không có ảnh: dưới khối cuối) */}
            {screenMockup && !screenMockup.pending && i === (screenImages ? screenImages[1] : section.blocks.length - 1) && (
              <ScreenMockupButtons enabled={screenMockup.enabled} onAction={screenMockup.onAction} />
            )}
            </Fragment>
          ))}
          {onRedraw && section.blocks.some((b) => b.type === "image") && <RedrawSectionButton onRedraw={onRedraw} />}
        </>
      )}
    </article>
  );
}

/** Chuỗi trong `useDocument` của pane tự tải (không có `doc` từ ngoài). */
function SelfLoadingDocumentPane({ refreshToken = 0, documentLanguage = null, ...props }: Omit<DocumentPaneProps, "doc">) {
  const doc = useDocument(props.projectId, "draft", undefined, refreshToken, documentLanguage);
  return <DocumentPaneView {...props} documentLanguage={documentLanguage} doc={doc} />;
}

/** Document pane thật (T16): render `GET /document` (RenderedDocument, T15) — chỉ đọc. */
/** FLF-431: số bản đang hiện trùng một baseline đã ký (bỏ tiền tố `v`, so `1.0` = `v1.0`). */
export const isSignedVersion = (version: string | null | undefined, baselineVersions: readonly string[]): boolean => {
  const norm = (v: string) => v.trim().replace(/^v/i, "");
  return !!version && baselineVersions.some((b) => norm(b) === norm(version));
};

/** Badge số trên nút cờ: quá 999 thì "999+". */
const badgeCount = (n: number): string => (n > 999 ? "999+" : String(n));

/** Popup nút vàng: số nhóm còn trong hàng giải quyết lần lượt, lý do đang khoá (ẩn nút giải quyết), mở hàng. */
export interface FlagMenu {
  groups: number;
  blockedReason: string | null;
  onResolve: () => void;
}

const FLAG_TONE = {
  red: { icon: "error-circle", cls: "bg-error-container text-error" },
  yellow: { icon: "warning", cls: "bg-accent-gold-soft text-accent-gold-text" },
} as const;

/**
 * Nút cờ ở đầu tài liệu, mỗi màu một nút có nền: đỏ = chấm than tròn + số (chặn gửi duyệt), vàng = tam giác + số (gợi ý).
 * Có `menu` (nút vàng, dự án import) ⇒ bấm mở popup: tiêu đề, không chặn, "Giải quyết lần lượt", "Xem danh sách".
 * Không có ⇒ bấm là `onOpen` (danh sách cờ).
 */
function FlagButton({ level, count, menu, onOpen }: { level: "red" | "yellow"; count: number; menu?: FlagMenu; onOpen: () => void }) {
  const t = useTranslations("workspace.document.flagMenu");
  const tone = FLAG_TONE[level];
  const title = t(level === "red" ? "redTitle" : "yellowTitle", { count });
  const body = (
    <>
      <Icon name={tone.icon} size={15} />
      {badgeCount(count)}
    </>
  );
  const cls = `h-8 px-2.5 flex items-center gap-1.5 rounded-full text-body font-bold tabular-nums cursor-pointer transition-[filter] hover:brightness-95 aria-expanded:brightness-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${tone.cls}`;
  if (!menu) {
    return (
      <button type="button" onClick={onOpen} title={title} aria-label={title} className={cls}>
        {body}
      </button>
    );
  }
  const info = menu;
  const canResolve = info.groups > 0 && info.blockedReason === null;
  return (
    <DropdownMenu
      floating
      trigger={(props) => (
        <button type="button" {...props} title={title} aria-label={title} className={cls}>
          {body}
        </button>
      )}
      header={
        <div className="flex flex-col gap-1 max-w-72">
          <p className="text-body font-bold text-on-surface">{title}</p>
          <p className="text-caption text-on-surface-muted">{t(level === "red" ? "redSub" : "yellowSub")}</p>
          {level === "yellow" && info.groups > 1 && <p className="text-caption text-on-surface-muted">{t("groups", { count: info.groups })}</p>}
          {info.groups > 0 && info.blockedReason && <p className="text-caption text-on-surface-variant">{info.blockedReason}</p>}
        </div>
      }
      items={[
        ...(canResolve ? [{ label: t(level === "red" && count === 1 ? "fixOne" : "resolve"), onSelect: info.onResolve }] : []),
        { label: t("list"), onSelect: onOpen },
      ]}
    />
  );
}

export default function DocumentPane({ doc, ...props }: DocumentPaneProps) {
  return doc ? <DocumentPaneView {...props} doc={doc} /> : <SelfLoadingDocumentPane {...props} />;
}

function DocumentPaneView({
  projectId,
  projectName,
  flags = [],
  doc,
  onSelectStep,
  emptyHintOf,
  mode1 = false,
  onEditSection,
  onDraftSection,
  requiredTemplate = false,
  onCommentSection,
  commentCountOf,
  pendingProposalsOf,
  onOpenSectionComments,
  issues,
  onOpenIssues,
  onOpenFlags,
  flagMenu,
  redFlagMenu,
  onOpenSectionIssues,
  rewriteError = null,
  onSectionsLoaded,
  headerEnd,
  crDocumentView,
  versionMenu,
  statusPill,
  footerStatus,
  onRedrawSection,
  onRedrawDiagram,
  hasDiagrams,
  screenMockupOf,
  onScreenMockup,
  documentLanguage = null,
  onTranslate,
  newerVersion = null,
  baselineVersions = [],
  sources,
  aiWritingSectionIds = EMPTY_IDS,
  aiWritingSince = null,
  focusSectionIds = EMPTY_IDS,
}: Omit<DocumentPaneProps, "doc" | "refreshToken"> & { doc: UseDocumentResult }) {
  const t = useTranslations("workspace.document");
  const tHook = useTranslations("workspace.hookErrors");
  const name = projectName ?? t("untitled");
  const { document, translation, loading, refreshing, empty, error, refreshError, reload, lastDiff, pendingSectionIds } = doc;
  // Ảnh báo `IMAGE_CHANGED` ⇒ tải lại tài liệu đúng một lượt (nhiều ảnh cùng báo, hoặc vẫn lệch sau khi tải ⇒ không lặp)
  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);
  const lastImageReloadAt = useRef(0);
  const onImageChanged = useCallback(() => {
    const now = Date.now();
    if (now - lastImageReloadAt.current < IMAGE_RELOAD_MIN_GAP_MS) return;
    lastImageReloadAt.current = now;
    void reloadRef.current();
  }, []);
  const language = shownDocumentLanguage(translation, documentLanguage);
  // Mode 1 không dịch (D3) — dù có truyền nhầm thì cũng không hiện nút
  const translate = mode1 ? undefined : onTranslate;

  useEffect(() => {
    if (document) onSectionsLoaded?.(document.sections);
  }, [document, onSectionsLoaded]);

  // ─── Mục đang / vừa cập nhật ────────────────────────────────────────────────────────────────────────────
  const scrollRef = useRef<HTMLDivElement>(null);

  // ─── AI đang soạn: các mục của lượt chạy, theo thứ tự tài liệu ⇒ dải quét + thanh ‹ › ─────────────────────────────
  const writingSet = useMemo(() => new Set(aiWritingSectionIds), [aiWritingSectionIds]);
  const writingIds = useMemo(
    () => (document ? document.sections.filter((section) => writingSet.has(section.id)).map((section) => section.id) : EMPTY_IDS),
    [document, writingSet],
  );
  const aiFollow = useAiFollow({
    containerRef: scrollRef,
    activeIds: writingIds,
    getElement: (id) => scrollRef.current?.querySelector<HTMLElement>(`[data-section-id="${CSS.escape(id)}"]`) ?? null,
  });
  const progress = useUpdateRegions(scrollRef, lastDiff);
  const regionSet = useMemo(() => new Set(lastDiff?.regions ?? []), [lastDiff]);
  const focusSet = useMemo(() => new Set(focusSectionIds.map(sectionRegionKey)), [focusSectionIds]);
  const regionState = (key: string): UpdateState =>
    focusSet.has(key) ? "fresh" : regionSet.has(key) ? (progress.settled.has(key) ? "settled" : "fresh") : null;
  // Chọn lượt khác ⇒ cuộn tới mục đầu tiên của lượt theo thứ tự tài liệu (mục đã bị xoá thì không có chỗ để cuộn)
  useEffect(() => {
    if (focusSet.size === 0) return;
    const el = [...(scrollRef.current?.querySelectorAll<HTMLElement>("[data-update-region]") ?? [])].find((node) => focusSet.has(node.dataset.updateRegion ?? ""));
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  }, [focusSet]);
  const unseenRegions = lastDiff && progress.observed ? lastDiff.regions.filter((key) => !progress.seen.has(key)) : [];
  const [dismissedGeneric, setDismissedGeneric] = useState(0);
  const jumpToUnseen = () => {
    const target = unseenRegions[0];
    if (!target) return;
    const el = [...(scrollRef.current?.querySelectorAll<HTMLElement>("[data-update-region]") ?? [])].find((node) => node.dataset.updateRegion === target);
    // `start`: mục cao (bảng dài) căn giữa sẽ đẩy tiêu đề mục khỏi khung nhìn. `?.` trên chính hàm: jsdom không có
    // `scrollIntoView`
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  /** Lời đọc cho trình đọc màn hình khi bản mới về: "Đã cập nhật mục §2.2.1 Use Case Diagram". */
  const announcement = (() => {
    if (!lastDiff || !document) return "";
    if (lastDiff.broad) return t("updatedGeneric");
    const changed = document.sections.filter((section) => lastDiff.sections.has(section.id));
    return changed.length <= 3 ? t("updatedSections", { sections: changed.map(sectionLabel).join(", ") }) : t("updatedMany", { count: changed.length });
  })();

  const screenMockupState = (sectionId: string) => {
    const state = onScreenMockup ? screenMockupOf?.(sectionId) : undefined;
    return state && onScreenMockup ? { enabled: state.enabled, pending: state.pending, onAction: (action: "redraw" | "original") => onScreenMockup(sectionId, action) } : undefined;
  };

  const openFlags = flags.filter((f) => !f.resolved_at && (f.level === "red" || !f.waived_by_user)); // FLF-329: cờ đỏ giữ nguyên vẫn mở
  const issuesOf = (sectionId: string) => {
    const own = openFlags.filter((f) => f.section_id === sectionId);
    return { count: own.length, blocking: own.some(isBlockingFlag) };
  };
  // Mẫu sau đổi mẫu có thể có nhiều heading cùng `section_id` (vd. ba mục giao diện cùng §4.1) ⇒ key thêm số thứ tự lần lặp
  const sectionKeys = sectionRenderKeys(document?.sections ?? []);

  return (
    <ImageChangedContext.Provider value={onImageChanged}>
    <section className="relative flex-1 bg-surface-container-lowest flex flex-col min-w-[320px] overflow-hidden">
      {/* Trình đọc màn hình: báo mục vừa cập nhật khi bản mới về (vùng live luôn có mặt để lời đọc được phát) */}
      <div aria-live="polite" className="sr-only">
        {announcement}
      </div>
      <div className="@container ff-fade-below [--ff-fade:var(--color-surface-container-lowest)] px-6 py-2 flex items-center justify-between gap-3 shrink-0 min-h-12 bg-surface-container-lowest">
        {/* Tên dài thì cắt "…"; badge không bao giờ bị cắt hay ẩn — kéo pane hẹp lại thì nút báo vấn đề rút còn icon + số,
            vẫn chật thì badge xuống dòng dưới tên */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
          <h3 className="font-bold text-body text-on-surface truncate min-w-0 max-w-full" title={t("heading", { name })}>
            {t("heading", { name })}
          </h3>
          {document &&
            (versionMenu ? (
              // Chip version là lối vào danh sách version của tài liệu đang đọc (cùng hình chip, thêm mũi tên).
              // Bọc `min-w-0 max-w-full`: pane hẹp thì chip co lại và cắt "…" thay vì tràn đè lên chip vấn đề bên phải.
              <div className="min-w-0 max-w-full">
              <AnchoredPopover
                label={t("versionsTitle")}
                widthClassName="w-[420px]"
                trigger={({ toggle, ...aria }) => (
                  <button
                    type="button"
                    {...aria}
                    onClick={toggle}
                    title={t("versionsTitle")}
                    className="min-w-0 max-w-full whitespace-nowrap inline-flex items-center gap-1 text-caption text-on-surface-variant bg-surface-container-high hover:bg-surface-container-highest px-2 py-0.5 rounded-full font-mono cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="truncate min-w-0" title={document.version}>
                      {document.version}
                    </span>
                    <Icon name="chevron-down" size={11} />
                  </button>
                )}
              >
                {versionMenu}
              </AnchoredPopover>
              </div>
            ) : (
              <span
                title={document.version}
                className="min-w-0 max-w-full truncate whitespace-nowrap text-caption text-on-surface-variant bg-surface-container-high px-2 py-0.5 rounded-full font-mono"
              >
                {document.version}
              </span>
            ))}
          {document?.watermark && !isSignedVersion(document.version, baselineVersions) && (
            <span className="shrink-0 whitespace-nowrap text-caption font-extrabold px-2 py-0.5 rounded-full bg-accent-gold-soft text-accent-gold-text">{document.watermark === "DRAFT" ? t("status.draft") : document.watermark}</span>
          )}
          {document && isSignedVersion(document.version, baselineVersions) && (
            <span className="shrink-0 whitespace-nowrap text-caption font-extrabold px-2 py-0.5 rounded-full bg-success-soft text-success">{t("signedBadge")}</span>
          )}
          {statusPill}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {issues && onOpenIssues && (
            // Nút đỏ / nút vàng riêng (hết màu nào ẩn nút màu đó); không có gì thì nút "ổn"
            <>
              {issues.blocking > 0 && <FlagButton level="red" count={issues.blocking} menu={redFlagMenu} onOpen={onOpenFlags ? () => onOpenFlags("red") : onOpenIssues} />}
              {issues.suggestions > 0 && (
                <FlagButton level="yellow" count={issues.suggestions} menu={flagMenu} onOpen={onOpenFlags ? () => onOpenFlags("yellow") : onOpenIssues} />
              )}
              {issues.blocking === 0 && issues.suggestions === 0 && (
                <button
                  type="button"
                  onClick={onOpenIssues}
                  title={t("openIssuesTitle")}
                  className="h-8 px-3 flex items-center gap-1.5 whitespace-nowrap rounded-control text-body font-bold cursor-pointer transition-colors text-success hover:bg-surface-container-high"
                >
                  <Icon name="check-circle" size={14} />
                  <span className="sr-only @[44rem]:not-sr-only">{t("noIssues")}</span>
                </button>
              )}
            </>
          )}
          {language && <DocumentLanguageChip language={language} compact />}
          {/*
            Tài liệu tự cập nhật sau mỗi bước và mỗi lệnh sửa (BE dựng bản còn thiếu lúc đọc) — nút này chỉ còn để
            kéo về thay đổi đến từ phiên khác, không còn trạng thái "đã cũ" nào để người dùng phải tự xử lý.
            Chỉ icon, kích thước cố định 32×32 (đổi trạng thái không xô lệch header): xoay + khoá trong MỌI lượt làm mới
            (bấm tay hay tự tải); lỗi thì icon đứng yên lại và bấm thử lại được.
          */}
          <button
            type="button"
            onClick={() => void reload()}
            disabled={refreshing}
            aria-busy={refreshing}
            aria-label={refreshing ? t("refreshing") : t("refresh")}
            title={refreshing ? t("refreshing") : t("refresh")}
            className="shrink-0 w-8 h-8 grid place-items-center rounded-control text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface cursor-pointer transition-colors disabled:cursor-default motion-reduce:disabled:opacity-60"
          >
            <Icon name="refresh" size={15} className={refreshing ? "animate-spin motion-reduce:animate-none" : undefined} />
          </button>
          {headerEnd}
        </div>
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto ff-scroll px-8 py-6 space-y-1.5 bg-surface-container-lowest">
        {/* AI đang soạn: thanh dính "Đang soạn x/y ‹ › Theo dõi AI" — chỉ hiện khi có mục đang được viết */}
        {!crDocumentView && writingIds.length > 0 && <AiFollowBar follow={aiFollow} verb="writing" since={aiWritingSince} className="-mx-8 -mt-6 px-8" />}
        {!crDocumentView && newerVersion && (
          <div role="status" className="sticky top-0 z-10 rounded-control bg-primary-soft px-3 py-1.5 flex items-center gap-1.5 text-body text-on-surface">
            <Icon name="refresh" size={14} className="text-primary" />
            <span>{newerVersion.message ?? t("newerVersion")}</span>
            <span aria-hidden>·</span>
            <button type="button" onClick={newerVersion.onApply} className="font-bold text-primary hover:underline cursor-pointer">
              {t("newerVersionApply")}
            </button>
          </div>
        )}
        {/* Lỗi nằm trong vùng cuộn: đặt ngay dưới header thì bị lớp mờ của header che */}
        {/* Tải lại lỗi khi đang có tài liệu: bản đang đọc giữ nguyên, chỉ báo nhỏ (nút làm mới bấm lại được) */}
        {document && refreshError && (
          <p role="alert" className="text-caption text-error">
            {t("refreshFailed", { error: hookErrorText(refreshError, tHook) })}
          </p>
        )}
        {rewriteError && (
          <p role="alert" className="rounded-control bg-error-container px-3 py-2 text-body text-error">
            {t("rewriteFailed", { error: rewriteError })}
          </p>
        )}
        {/*
          FLF-265: tài liệu khác ngôn ngữ gốc mà còn mục chưa có bản dịch — các mục đó đang in chữ gốc. Lượt AI trả kèm bản
          dịch (D16, FLF-479 bắt soạn lại khi thiếu); phần còn sót (lượt cuối, mockup vẽ lại sau CR) hiện ở đây kèm nút
          dịch nốt, có báo credit trước (UC-55, FLF-490).
        */}
        {translation && translation.missing > 0 && (
          <div role="status" className="rounded-control bg-accent-gold-soft border border-accent-gold-border px-3 py-2 text-body text-accent-gold-text flex items-center gap-1.5 flex-wrap">
            <Icon name="translate" size={14} />
            <span title={t("untranslatedTitle")}>{t("untranslated", { count: translation.missing })}</span>
            {translate && (
              <>
                <span aria-hidden>·</span>
                <button type="button" onClick={translate} title={t("translateMissingTitle")} className="font-bold hover:underline cursor-pointer">
                  {t("translateMissing", { count: translation.missing })}
                </button>
              </>
            )}
          </div>
        )}
        {/* Lần tải đầu: dòng giữ chỗ cùng nhịp với tài liệu thật (tiêu đề mục + đoạn chữ), không phải một dòng chữ "Đang tải" */}
        {loading && (
          <div aria-hidden className="flex flex-col gap-3.5 pt-1">
            <Skeleton className="h-6 w-1/2" />
            <Skeleton className="h-3 w-1/5" />
            <div className="h-2" />
            {Array.from({ length: 9 }, (_, i) => (
              <Skeleton key={i} className={`h-3 ${i % 4 === 3 ? "w-2/3" : "w-full"}`} />
            ))}
          </div>
        )}

        {/* Dự án chưa chạy bước nào: nói tài liệu sẽ tự hiện, không mời bấm gì — không có việc nào cho người dùng ở đây */}
        {empty && <div className="text-body text-on-surface-muted italic">{t("emptyDocument")}</div>}

        {!empty && error && (
          <div className="bg-error-container rounded-card p-3.5 text-body text-on-error-container">
            {t("loadFailedWith", { error: hookErrorText(error, tHook) })}
          </div>
        )}

        {crDocumentView}
        {!crDocumentView && document &&
          document.sections.map((section, i) =>
            // Danh mục hình / bảng: bản Word tự dựng lại, không có gì để soạn ⇒ không hiện, như Record of Changes
            isFigureTableListHeading(section.heading) ? null : (
            <SectionView
              key={sectionKeys[i]}
              section={section}
              hasChildren={(document.sections[i + 1]?.level ?? 0) > section.level}
              projectId={projectId}
              issues={issuesOf(section.id)}
              onOpenIssues={onOpenSectionIssues ? () => onOpenSectionIssues(section.id) : undefined}
              pending={pendingSectionIds.has(section.id)}
              writing={writingSet.has(section.id)}
              regionState={regionState}
              onSelectStep={onSelectStep}
              emptyHint={section.blocks.length === 0 || isGuidanceOnly(section.blocks) ? emptyHintOf?.(section.id) : undefined}
              mode1={mode1}
              onEdit={onEditSection}
              onDraft={onDraftSection}
              requiredTemplate={requiredTemplate}
              onComment={onCommentSection ? (label) => onCommentSection({ sectionId: section.id, label }) : undefined}
              commentCount={commentCountOf?.(section.id) ?? 0}
              pendingProposals={pendingProposalsOf?.(section.id) ?? []}
              onOpenComments={onOpenSectionComments ? () => onOpenSectionComments(section.id) : undefined}
              onRedraw={onRedrawSection && hasDiagrams?.(section.id) ? () => onRedrawSection(section.id) : undefined}
              onRedrawDiagram={onRedrawDiagram}
              screenMockup={screenMockupState(section.id)}
              sources={sources}
            />
            ))}
      </div>

      {footerStatus && <div className="absolute bottom-4 left-4 z-20">{footerStatus}</div>}

      <DocumentUpdatePill
        pendingCount={pendingSectionIds.size}
        updatedCount={unseenRegions.length}
        generic={Boolean(lastDiff?.broad) && dismissedGeneric !== lastDiff?.seq}
        onJump={jumpToUnseen}
        onDismiss={() => setDismissedGeneric(lastDiff?.seq ?? 0)}
      />
    </section>
    </ImageChangedContext.Provider>
  );
}
