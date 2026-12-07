"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { listChangeTurnChanges, listChangeTurns } from "@/lib/api/spine";
import type { ChangeTurnsResult, NetChange } from "@/types/spine";
import { userErrorMessage } from "@/lib/api/error-messages";
import { HOOK_ERROR } from "@/lib/hook-errors";

export interface UseChangeTurnsResult {
  data: ChangeTurnsResult | null;
  loading: boolean;
  error: string | null;
  /** Trước → sau của một lượt (tải một lần, nhớ theo `turn_id` cho tới khi `spineVersion` đổi). */
  loadDetail: (turnId: string) => Promise<NetChange[]>;
}

/**
 * UC-93: lượt thay đổi trước baseline (`GET /change-turns`). Tải lại khi `spineVersion` đổi; `enabled = false` (đã có baseline /
 * không được xem) ⇒ không gọi.
 */
export function useChangeTurns(projectId: string, spineVersion: number | null, enabled: boolean): UseChangeTurnsResult {
  const [data, setData] = useState<ChangeTurnsResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const details = useRef(new Map<string, Promise<NetChange[]>>());

  const reload = useCallback(() => {
    const request = ++requestRef.current;
    details.current = new Map();
    setLoading(true);
    return listChangeTurns(projectId)
      .then((res) => {
        if (request !== requestRef.current) return;
        setData(res.data ?? null);
        setError(null);
      })
      .catch((err: unknown) => {
        if (request === requestRef.current) setError(userErrorMessage(err, HOOK_ERROR.changeTurnsLoadFailed));
      })
      .finally(() => {
        if (request === requestRef.current) setLoading(false);
      });
  }, [projectId]);

  useEffect(() => {
    if (!enabled || !projectId || spineVersion === null) return;
    queueMicrotask(() => void reload());
  }, [enabled, projectId, spineVersion, reload]);

  const loadDetail = useCallback(
    (turnId: string) => {
      const known = details.current.get(turnId);
      if (known) return known;
      const pending = listChangeTurnChanges(projectId, turnId).then((res) => res.data ?? []);
      details.current.set(turnId, pending);
      pending.catch(() => details.current.delete(turnId));
      return pending;
    },
    [projectId],
  );

  return { data, loading, error, loadDetail };
}
