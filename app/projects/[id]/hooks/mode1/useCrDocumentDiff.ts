"use client";

import { useEffect, useRef, useState } from "react";
import { getCrDocumentDiff } from "@/lib/api/change-requests";
import type { CrDocumentDiff } from "@/types/change-request";

export interface UseCrDocumentDiffResult {
  diff: CrDocumentDiff | null;
  loading: boolean;
  error: string | null;
}

const keyOf = (projectId: string, crId: string, refreshKey: string) => `${projectId}|${crId}|${refreshKey}`;

/**
 * Kết quả đã dựng theo (dự án, CR, đề xuất): BE dựng lần đầu mất vài giây ⇒ tải trước lúc đề xuất vừa có (`prefetchCrDocumentDiff`),
 * bấm xem trên tài liệu là hiện ngay; mở lại pane cũng không tải lại từ đầu. Mỗi khoá chỉ một request đang bay.
 */
const done = new Map<string, CrDocumentDiff>();
const inflight = new Map<string, Promise<CrDocumentDiff>>();
const DONE_MAX = 20;

const fetchDiff = (projectId: string, crId: string, refreshKey: string): Promise<CrDocumentDiff> => {
  const key = keyOf(projectId, crId, refreshKey);
  const hit = done.get(key);
  if (hit) return Promise.resolve(hit);
  const running = inflight.get(key);
  if (running) return running;
  const p = getCrDocumentDiff(projectId, crId)
    .then((r) => {
      if (!r.data) throw new Error(r.error?.message ?? "error");
      done.set(key, r.data);
      if (done.size > DONE_MAX) done.delete(done.keys().next().value as string);
      return r.data;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
};

/** Tải trước bản tô đề xuất (không hiện gì, lỗi bỏ qua) - pane mở sau đó dùng lại kết quả hoặc request đang bay. */
export const prefetchCrDocumentDiff = (projectId: string, crId: string, refreshKey: string): void => {
  void fetchDiff(projectId, crId, refreshKey).catch(() => undefined);
};

/** Chỉ cho test. */
export const _clearCrDocumentDiffCache = (): void => {
  done.clear();
  inflight.clear();
};

/**
 * FLF-495: đề xuất của CR tô lên tài liệu. Chỉ tải khi chế độ xem bật (`enabled`); tải lại khi `refreshKey` đổi (đề xuất đổi
 * sau Sửa lại / Bỏ / Đồng ý). Kết quả cũ của cùng CR giữ nguyên trong lúc tải lại để tài liệu không nháy.
 */
export function useCrDocumentDiff(projectId: string, crId: string | null, enabled: boolean, refreshKey = ""): UseCrDocumentDiffResult {
  const wanted = enabled && crId ? keyOf(projectId, crId, refreshKey) : "";
  const [state, setState] = useState<{ key: string; diff: CrDocumentDiff | null; error: string | null }>(() => {
    const hit = wanted ? done.get(wanted) : undefined;
    return hit ? { key: wanted, diff: hit, error: null } : { key: "", diff: null, error: null };
  });
  const latest = useRef("");
  useEffect(() => {
    if (!wanted || !crId) return;
    latest.current = wanted;
    let mounted = true;
    fetchDiff(projectId, crId, refreshKey)
      .then((diff) => {
        // Lượt cũ về sau lượt mới: chỉ lấp chỗ trống khi chưa có gì của CR này để hiện
        if (!mounted) return;
        setState((prev) => (latest.current === wanted ? { key: wanted, diff, error: null } : prev.diff?.cr_id === crId ? prev : { ...prev, diff }));
      })
      .catch((e: unknown) => {
        if (mounted && latest.current === wanted) setState((prev) => ({ ...prev, key: wanted, error: e instanceof Error ? e.message : "error" }));
      });
    return () => {
      mounted = false;
    };
  }, [wanted, projectId, crId, refreshKey]);
  const cached = wanted ? done.get(wanted) : undefined;
  const diff = cached ?? (wanted && state.diff?.cr_id === crId ? state.diff : null);
  return { diff, loading: !!wanted && !cached && state.key !== wanted, error: wanted && state.key === wanted ? state.error : null };
}
