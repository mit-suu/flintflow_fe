"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiClientError } from "@/lib/api/client";
import { userErrorMessage } from "@/lib/api/error-messages";
import {
  applyTemplateMigration,
  cancelTemplateMigration,
  confirmMigrationMapping,
  getTemplateMigration,
  listTemplateMigrations,
  markMigrationReady,
  patchMigrationDecisions,
  patchMigrationMapping,
  patchMigrationPairs,
  revertMigrationPlacements,
  restoreTemplateMigration,
  revertTemplateMigration,
  startTemplateMigration,
} from "@/lib/api/template-migration";
import { isOpenMigration, type BatchAction, type MappingEdit, type Migration, type MigrationDecision, type MigrationSummary, type PairEdit, type StartMigrationInput } from "@/types/template-migration";

export type MigrationAction = "start" | "pairs" | "placements" | "confirm" | "decisions" | "ready" | "cancel" | "apply" | "revert" | "mapping" | "restore";

/** Điều kiện chặn bắt đầu đổi mẫu mà FE biết trước (BE vẫn kiểm lại và trả mã lỗi tương ứng). */
export interface UseTemplateMigrationOptions {
  /** Tải chi tiết lần đổi mẫu mở / vừa áp dụng (màn đổi mẫu). Panel công cụ chỉ cần danh sách. */
  detail?: boolean;
  /** `false` ⇒ không gọi BE (vai trò không đổi mẫu được). */
  enabled?: boolean;
  /** Fallback khi lỗi không có câu hiện được cho người dùng. */
  fallbackError: string;
}

export interface UseTemplateMigration {
  loading: boolean;
  summaries: MigrationSummary[];
  /** Lần đổi mẫu đang mở, hoặc lần mới nhất đã áp dụng (hiện kết quả + nút hoàn tác). */
  current: Migration | null;
  /** Lần mới nhất kết thúc ở `applied` (chưa hoàn tác) — cho nút "Hoàn tác lần đổi mẫu". */
  latestApplied: MigrationSummary | null;
  open: MigrationSummary | null;
  busy: MigrationAction | null;
  error: string | null;
  /** 409 `TEMPLATE_MIGRATION_LINKS_BROKEN`: liên kết sẽ gãy nếu áp dụng. */
  brokenLinks: string[];
  /** Phần tử không ghi được khi áp dụng (409 `TEMPLATE_MIGRATION_SPINE_REJECTED`) — hiện theo tên ở bước Áp dụng (FLF-526). */
  rejectedItems: RejectedItem[];
  /** CR đang mở chạm mục sắp xoá / chuyển (409 `TEMPLATE_MIGRATION_OPEN_CR`) — nêu CR + mục để BA hoàn tất / huỷ (FLF-527). */
  openCrs: OpenCrConflict[];
  /** 409 `TEMPLATE_MIGRATION_REVERT_BLOCKED`: đã có thay đổi ghi sau lần đổi mẫu — dùng đổi mẫu ngược. */
  revertBlocked: boolean;
  /** Có thay đổi dữ liệu giữa chừng (409 STALE): đã quay về bước quyết định. */
  stale: boolean;
  reload: () => Promise<void>;
  start: (input: StartMigrationInput) => Promise<Migration | null>;
  editPairs: (pairs: PairEdit[]) => Promise<Migration | null>;
  /** Trả mục cũ về chỗ gợi ý ban đầu. */
  revertPlacements: (oldKeys: string[]) => Promise<Migration | null>;
  editMapping: (edits: MappingEdit[]) => Promise<Migration | null>;
  restore: () => Promise<Migration | null>;
  confirmMapping: () => Promise<Migration | null>;
  decide: (change: { decisions?: MigrationDecision[]; batch?: BatchAction }) => Promise<Migration | null>;
  markReady: () => Promise<Migration | null>;
  cancel: () => Promise<Migration | null>;
  apply: () => Promise<Migration | null>;
  /** Bước Áp dụng: chốt (`ready`, ghi lựa chọn chọn sẵn) nếu chưa, rồi áp dụng — một thao tác với người dùng. */
  readyAndApply: () => Promise<Migration | null>;
  revert: () => Promise<Migration | null>;
  clearNotices: () => void;
}

/** `GET` trả mới nhất trước: lần kết thúc gần nhất (không tính huỷ / lỗi) quyết định còn hoàn tác được không. */
const endedOf = (list: MigrationSummary[]): MigrationSummary | null => list.find((s) => !isOpenMigration(s.state) && s.state !== "cancelled" && s.state !== "failed") ?? null;

/** Lỗi cho biết trạng thái lần đổi mẫu đã khác lúc FE đọc — đọc lại thay vì để màn lệch. */
const RELOAD_CODES: ReadonlySet<string> = new Set(["TEMPLATE_MIGRATION_CONFLICT", "TEMPLATE_MIGRATION_INVALID_STATE", "TEMPLATE_MIGRATION_OPEN", "TEMPLATE_MIGRATION_APPLYING"]);

/** Phần tử Spine của một vi phạm khi áp dụng (BE `violations[].target`); BE cũ không có ⇒ `null`. */
export interface RejectedItem {
  group: string | null;
  elementId: string | null;
  elementName: string | null;
  field: string | null;
}

const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** Vi phạm ⇒ phần tử (gộp trùng theo nhóm + phần tử + field: 30 động từ quan hệ của một thực thể chỉ là một dòng / field). */
export const rejectedItemsOf = (err: ApiClientError): RejectedItem[] => {
  const raw = err.meta?.violations;
  if (!Array.isArray(raw)) return [];
  const seen = new Map<string, RejectedItem>();
  for (const v of raw) {
    const target = (v as { target?: Record<string, unknown> | null })?.target ?? null;
    const item: RejectedItem = { group: str(target?.group), elementId: str(target?.element_id), elementName: str(target?.element_name), field: str(target?.field) };
    const key = [item.group, item.elementId, item.field].join("|");
    if (!seen.has(key)) seen.set(key, item);
  }
  return [...seen.values()];
};

/** CR đang mở chặn lần đổi mẫu (BE `meta.open_crs[]`); `sections` = heading mục bị chạm (gồm số mục), bỏ mục không có tên. */
export interface OpenCrConflict {
  crId: string;
  title: string;
  sections: string[];
}

export const openCrsOf = (err: ApiClientError): OpenCrConflict[] => {
  const raw = err.meta?.open_crs;
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c) => {
    const cr = c as { cr_id?: unknown; title?: unknown; sections?: unknown };
    const crId = str(cr.cr_id);
    if (!crId) return [];
    const sections = Array.isArray(cr.sections) ? cr.sections.map((x) => str((x as { heading?: unknown })?.heading)).filter((h): h is string => !!h) : [];
    return [{ crId, title: str(cr.title) ?? "", sections }];
  });
};

const violationsOf = (err: ApiClientError): string[] => {
  const raw = err.meta?.violations;
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => (typeof v === "string" ? v : typeof (v as { message?: unknown })?.message === "string" ? (v as { message: string }).message : JSON.stringify(v)));
};

/**
 * Trạng thái một lần đổi mẫu của dự án. BE là nguồn sự thật: mọi thao tác trả lại `Migration` đầy đủ, hook chỉ giữ bản mới nhất.
 * Mã lỗi có nghĩa riêng (409 STALE / LINKS_BROKEN / REVERT_BLOCKED) được tách thành cờ để màn hình hiện đúng chỗ.
 */
export function useTemplateMigration(projectId: string, { detail = false, enabled = true, fallbackError }: UseTemplateMigrationOptions): UseTemplateMigration {
  const [loading, setLoading] = useState(true);
  const [summaries, setSummaries] = useState<MigrationSummary[]>([]);
  const [current, setCurrent] = useState<Migration | null>(null);
  const [busy, setBusy] = useState<MigrationAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brokenLinks, setBrokenLinks] = useState<string[]>([]);
  const [rejectedItems, setRejectedItems] = useState<RejectedItem[]>([]);
  const [openCrs, setOpenCrs] = useState<OpenCrConflict[]>([]);
  const [revertBlocked, setRevertBlocked] = useState(false);
  const [stale, setStale] = useState(false);
  const fallback = useRef(fallbackError);
  const alive = useRef(true);
  useEffect(() => {
    fallback.current = fallbackError;
  }, [fallbackError]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const open = summaries.find((s) => isOpenMigration(s.state)) ?? null;
  const latestEnded = endedOf(summaries);
  const latestApplied = latestEnded?.state === "applied" ? latestEnded : null;

  const reload = useCallback(async () => {
    if (!enabled) {
      setLoading(false);
      return;
    }
    try {
      const list = await listTemplateMigrations(projectId);
      if (!alive.current) return;
      setSummaries(list);
      const target = list.find((s) => isOpenMigration(s.state)) ?? endedOf(list);
      setCurrent(detail && target?.state !== undefined && (isOpenMigration(target.state) || target.state === "applied") ? await getTemplateMigration(projectId, target.id) : null);
      setError(null);
    } catch (err) {
      if (alive.current) setError(userErrorMessage(err, fallback.current));
    } finally {
      if (alive.current) setLoading(false);
    }
  }, [projectId, detail, enabled]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- tải lần đầu theo dự án
    void reload();
  }, [reload]);

  const clearNotices = useCallback(() => {
    setError(null);
    setBrokenLinks([]);
    setRejectedItems([]);
    setOpenCrs([]);
    setRevertBlocked(false);
    setStale(false);
  }, []);

  const run = useCallback(
    async (action: MigrationAction, fn: () => Promise<Migration>): Promise<Migration | null> => {
      setBusy(action);
      clearNotices();
      try {
        const next = await fn();
        if (!alive.current) return next;
        setCurrent(next);
        // Danh sách tóm tắt chỉ cần cho điều kiện mở / hoàn tác — đọc lại sau khi trạng thái đổi
        void listTemplateMigrations(projectId)
          .then((list) => alive.current && setSummaries(list))
          .catch(() => undefined);
        return next;
      } catch (err) {
        if (!alive.current) return null;
        if (err instanceof ApiClientError) {
          if (err.code === "TEMPLATE_MIGRATION_LINKS_BROKEN") setBrokenLinks(violationsOf(err));
          if (err.code === "TEMPLATE_MIGRATION_SPINE_REJECTED") setRejectedItems(rejectedItemsOf(err));
          if (err.code === "TEMPLATE_MIGRATION_REVERT_BLOCKED") setRevertBlocked(true);
          // CR đang mở chặn: lần đổi mẫu giữ nguyên bước, khung riêng nêu CR + mục thay cho câu lỗi (FLF-527)
          if (err.code === "TEMPLATE_MIGRATION_OPEN_CR") {
            const crs = openCrsOf(err);
            if (crs.length) {
              setOpenCrs(crs);
              return null;
            }
          }
          // Dữ liệu đổi giữa chừng: BE đã đưa lần đổi mẫu về bước quyết định — đọc lại để màn hiện đúng trạng thái
          if (err.code === "TEMPLATE_MIGRATION_STALE") {
            setStale(true);
            await reload();
          } else if (RELOAD_CODES.has(err.code)) {
            // Người khác vừa đổi / đóng lần đổi mẫu này: đọc lại để màn hiện đúng trạng thái
            await reload();
          }
        }
        setError(userErrorMessage(err, fallback.current));
        return null;
      } finally {
        if (alive.current) setBusy(null);
      }
    },
    [projectId, reload, clearNotices]
  );

  const id = current?.id ?? open?.id ?? "";
  return {
    loading,
    summaries,
    current,
    latestApplied,
    open,
    busy,
    error,
    brokenLinks,
    rejectedItems,
    openCrs,
    revertBlocked,
    stale,
    reload,
    clearNotices,
    start: (input) => run("start", () => startTemplateMigration(projectId, input)),
    editPairs: (pairs) => run("pairs", () => patchMigrationPairs(projectId, id, pairs)),
    revertPlacements: (oldKeys) => run("placements", () => revertMigrationPlacements(projectId, id, oldKeys)),
    editMapping: (edits) => run("mapping", () => patchMigrationMapping(projectId, id, edits)),
    restore: () => run("restore", () => restoreTemplateMigration(projectId, id)),
    confirmMapping: () => run("confirm", () => confirmMigrationMapping(projectId, id)),
    decide: (change) => run("decisions", () => patchMigrationDecisions(projectId, id, change)),
    markReady: () => run("ready", () => markMigrationReady(projectId, id)),
    cancel: () => run("cancel", () => cancelTemplateMigration(projectId, id)),
    apply: () => run("apply", () => applyTemplateMigration(projectId, id)),
    readyAndApply: () =>
      run("apply", async () => {
        if (current?.state === "ready") return applyTemplateMigration(projectId, id);
        await markMigrationReady(projectId, id);
        try {
          return await applyTemplateMigration(projectId, id);
        } catch (err) {
          // Đã chốt mà áp dụng lỗi: đọc lại để màn hiện đúng trạng thái `ready` của BE
          await reload();
          throw err;
        }
      }),
    revert: () => run("revert", () => revertTemplateMigration(projectId, latestApplied?.id ?? id)),
  };
}
