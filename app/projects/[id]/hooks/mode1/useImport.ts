"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError } from "@/lib/api/client";
import {
  continueImportFlow2,
  getImport,
  importFromGoogleDocs,
  pauseImport,
  resumeImport,
  runImportReview,
  runImportSectionReview,
  patchMapping,
  setDropText,
  setSkeletonLanguage,
  startExtraction,
  stopImportReview,
  uploadImport,
} from "@/lib/api/import";
import { getSpine } from "@/lib/api/spine";
import { importFromOrgTemplate } from "@/lib/api/org-library";
import type { GetImportResponse, ImportStatus, MappingHeadingPatch } from "@/types/import";
import { useErrorText } from "../../_components/mode1/i18n";
import { IMPORT_DONE_STATUSES } from "../../_components/mode1/labels";

/** Nhịp poll `GET /import` khi lượt import chạy nền (#6/#10 trả ngay). */
export const EXTRACT_POLL_MS = 2000;

export type ImportAction = "upload" | "start" | "finalize" | "resume" | "pause" | "drop" | "relabel" | "language" | "review" | "reviewStop" | "reviewSection";

/** Bước chạy nền của lượt một mạch (FLF-343): trích ⇒ tạo bản gốc 0.1 ⇒ kiểm tra. */
const PIPELINE_STATUSES: readonly ImportStatus[] = ["baselining", "checking"];

/**
 * Trạng thái import trong workspace (FLF-343 — chạy một mạch). Nguồn sự thật là `GET /import`; mỗi hành động gọi API rồi đọc
 * lại. Chỉ một điểm dừng: màn đọc khung (`extracting` chưa chạy) với nút Bắt đầu; sau đó đọc nội dung ⇒ dựng tài liệu ⇒ kiểm
 * tra chạy nền trên BE, FE poll tới `gap_review` (bản gốc 0.1), `drafting` (giữ khung còn thiếu ⇒ soạn phần thiếu),
 * `incomplete` (bổ sung theo mẫu chuẩn còn thiếu) hoặc `paused`.
 */
export function useImport(projectId: string, { pollMs = EXTRACT_POLL_MS }: { pollMs?: number } = {}) {
  const [data, setData] = useState<GetImportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<ImportAction | null>(null);
  /** Đã bấm Bắt đầu / Tiếp tục trong phiên này — BE có thể chưa kịp ghi `extract_cursor` ở lần poll đầu. */
  const [started, setStarted] = useState(false);
  const alive = useRef(true);
  const errText = useErrorText();

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const reload = useCallback(
    () =>
      getImport(projectId)
        .then((res) => {
          if (!alive.current) return;
          setData(res.data);
          setError(null);
        })
        .catch((err: unknown) => alive.current && setError(errText(err, "loadImport")))
        .finally(() => alive.current && setLoading(false)),
    [projectId, errText]
  );

  useEffect(() => {
    void reload();
  }, [reload]);

  const doc = data?.import ?? null;
  /**
   * BE không trả ước tính (`credit_estimate: null`) cho `extracting` khi job nền đang chạy — tải lại trang giữa lúc bấm Bắt đầu
   * và lần ghi cursor đầu thì vẫn biết là đang chạy (không hiện lại màn Bắt đầu, vẫn poll).
   */
  const serverRunning = doc?.status === "extracting" && !doc.paused && data?.credit_estimate === null;
  /** Màn báo credit: `extracting` chưa chạy lần nào (bản ghi cũ: `awaiting_latest_confirm` / `mapping_review`). */
  const awaitingStart =
    !!doc &&
    !doc.paused &&
    !started &&
    !serverRunning &&
    (doc.status === "awaiting_latest_confirm" || doc.status === "mapping_review" || (doc.status === "extracting" && doc.extract_cursor === null));
  /**
   * Job nền đang chạy: trích (đã bấm hoặc đã có cursor), tạo bản gốc, kiểm tra. `baselining` / `checking` không dừng luôn là
   * job đang chạy (BE đặt `paused: resume_later` khi job mất).
   */
  const running =
    !!doc &&
    !doc.paused &&
    ((doc.status === "extracting" && (started || serverRunning || doc.extract_cursor !== null)) || PIPELINE_STATUSES.includes(doc.status));
  /** Lượt bấm trong phiên này đã chạy xong tới trang tạo CR. */
  const done = started && !!doc && IMPORT_DONE_STATUSES.includes(doc.status);

  // Poll khi job nền đang chạy; dừng khi xong / dừng / rời trang
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => void reload(), pollMs);
    return () => clearTimeout(timer);
  }, [running, data, pollMs, reload]);

  const run = useCallback(
    async <T,>(action: ImportAction, fn: () => Promise<T>): Promise<T | null> => {
      setBusy(action);
      setError(null);
      try {
        const result = await fn();
        await reload();
        return result;
      } catch (err) {
        // Preflight từ chối vẫn tạo bản ghi import (`preflight_rejected` + issues) ⇒ đọc lại để hiện danh sách lỗi
        if (err instanceof ApiClientError && err.code === "IMPORT_FILE_REJECTED") await reload();
        else setError(errText(err));
        if (err instanceof ApiClientError && err.code === "SPINE_VERSION_CONFLICT") await reload();
        return null;
      } finally {
        if (alive.current) setBusy(null);
      }
    },
    [reload, errText]
  );

  const importId = doc?.id ?? "";

  return {
    data,
    doc,
    loading,
    error,
    busy,
    awaitingStart,
    running,
    done,
    reload,
    clearError: () => setError(null),
    /** Chọn file khác ở màn đọc khung (ý định với file BE lấy từ dự án). */
    upload: (file: File) =>
      run("upload", async () => {
        setStarted(false);
        return uploadImport(projectId, file);
      }),
    /** Chọn file trên Google Drive (Google Picker) thay cho tải file từ máy — cùng luồng, cùng trạng thái bận / lỗi. */
    uploadFromGoogle: (fileId: string) =>
      run("upload", async () => {
        setStarted(false);
        return importFromGoogleDocs(projectId, fileId);
      }),
    /** FLF-278: dùng mẫu đã lưu của tổ chức thay cho tải file — mapping áp sẵn. */
    pickOrgTemplate: (orgTemplateId: string) =>
      run("upload", async () => {
        setStarted(false);
        return importFromOrgTemplate(projectId, orgTemplateId);
      }),
    /** FLF-412: lưu lựa chọn Bỏ chữ (cả tập) ⇒ bản sơ bộ + credit mới. */
    setDropText: async (keys: string[]) => (await run("drop", () => setDropText(projectId, importId, keys))) !== null,
    /** FLF-460: đổi nhãn mục ở màn đọc khung (không tốn credit) ⇒ bản sơ bộ + credit tính lại. */
    relabel: (heading: MappingHeadingPatch) => run("relabel", () => patchMapping(projectId, { import_id: importId, headings: [heading] })),
    /**
     * Màn đọc khung dạng cây: đổi nhãn cả lô heading trong một lệnh (kéo cả chương, Move to… nhiều mục, Duyệt). Lỗi chồng mục (một
     * heading nhận cả mục, heading khác nhận một phần của nó) trả về `overlaps` để báo đúng mục bị in hai lần, không hiện lỗi chung.
     */
    relabelMany: async (headings: MappingHeadingPatch[]): Promise<{ ok: true } | { ok: false; overlaps?: { section_id: string; slot_id: string }[] }> => {
      let overlaps: { section_id: string; slot_id: string }[] | undefined;
      const res = await run("relabel", async () => {
        try {
          return await patchMapping(projectId, { import_id: importId, headings });
        } catch (err) {
          const found = err instanceof ApiClientError ? err.meta?.overlaps : undefined;
          if (Array.isArray(found) && found.length) {
            overlaps = found as { section_id: string; slot_id: string }[];
            return null;
          }
          throw err;
        }
      });
      return res ? { ok: true } : { ok: false, ...(overlaps ? { overlaps } : {}) };
    },
    /** FLF-456: lưu ngôn ngữ tài liệu khi file chỉ còn khung ⇒ credit mới (có phần dịch nếu khác ngôn ngữ file). */
    setSkeletonLanguage: (language: "en" | "vi") => run("language", () => setSkeletonLanguage(projectId, importId, language)),
    /**
     * Nút Bắt đầu: một mạch I-4 ⇒ baseline 0.1 ⇒ kiểm tra. `confirmLatest` = câu trả lời "đây là bản mới nhất". Chuyển sang màn đọc
     * file ngay lúc bấm (BE có thể mất vài chục giây đọc tài liệu tham khảo / viết lại file trước khi trả lời); BE từ chối (thiếu
     * credit, sai trạng thái) ⇒ quay lại màn đọc khung kèm lỗi.
     */
    start: async (confirmLatest: boolean) => {
      setStarted(true);
      const res = await run("start", () => startExtraction(projectId, importId, confirmLatest));
      if (res === null && alive.current) setStarted(false);
      return res;
    },
    /** #10 chạy nền ở mọi bước đang dừng; chạy tiếp tới cùng đích (trang tạo CR). */
    resume: () =>
      run("resume", async () => {
        const res = await resumeImport(projectId, importId);
        setStarted(true);
        return res;
      }),
    /** Nút Dừng lúc đang đọc nội dung (#10b) — BE dừng trước lượt AI kế tiếp; `resume` chạy tiếp từ đúng chỗ dừng. */
    pause: () => run("pause", () => pauseImport(projectId, importId)),
    /**
     * Bản ghi cũ chế độ 3 còn dừng ở `incomplete` (lượt mới BE tự chuyển) ⇒ Luồng 2. Thành công ⇒ dự án thành `fpt`, workspace
     * chạy từ Brief.
     */
    continueFlow2: () =>
      run("finalize", async () => {
        const spine = await getSpine(projectId);
        return (await continueImportFlow2(projectId, importId, spine.data?.spine_version ?? 0)).data;
      }),
    /**
     * FLF-453: xác nhận credit ở `reviewing` ⇒ chạy AI rà các mục Code đã chọn rồi sang Luồng 2. Lượt AI lỗi / hết
     * credit ⇒ `doc` đọc lại vẫn `reviewing` kèm `paused` — bấm lại nút này để tiếp tục.
     */
    runReview: () => run("review", async () => (await runImportReview(projectId, importId)).data),
    /** FLF-453: rà riêng một mục chỉ được Code kiểm sau khi người dùng xác nhận credit của mục đó; không sang Luồng 2. */
    runSectionReview: (sectionId: string) => run("reviewSection", async () => (await runImportSectionReview(projectId, importId, sectionId)).data),
    /** Bấm Dừng khi vòng rà soát đang chạy — giữ tiến độ. */
    stopReview: () => run("reviewStop", async () => (await stopImportReview(projectId, importId)).data),
  };
}
