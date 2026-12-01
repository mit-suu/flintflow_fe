/**
 * Cờ đỏ/vàng và waiver — theo danh sách endpoint T08/T09; chốt payload ở T16.
 */
import type { Flag, ListFlagsQuery } from "@/types/flags";
import { apiCall } from "./client";

export const listFlags = (projectId: string, query: ListFlagsQuery = {}) => {
  const params = new URLSearchParams();
  if (query.level) params.set("level", query.level);
  if (query.open !== undefined) params.set("open", String(query.open));
  const qs = params.toString();
  return apiCall<Flag[]>(`/projects/${projectId}/flags${qs ? `?${qs}` : ""}`);
};

export const recomputeFlags = (projectId: string) =>
  apiCall<Flag[]>(`/projects/${projectId}/flags/recompute`, { method: "POST" });

/** FLF-329 "Giữ nguyên + lý do": ghi lý do, cờ vẫn mở (cờ đỏ vẫn chặn). `reason` ≥ 20 ký tự. */
export const keepFlag = (projectId: string, flagId: string, reason: string) =>
  apiCall<Flag>(`/projects/${projectId}/flags/${flagId}/keep`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });

/** `reason` do user gõ, BE yêu cầu ≥ 20 ký tự. Chỉ cờ vàng — cờ đỏ ⇒ `FLAG_NOT_WAIVABLE` (FLF-329). */
export const waiveFlag = (projectId: string, flagId: string, reason: string) =>
  apiCall<Flag>(`/projects/${projectId}/flags/${flagId}/waive`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });

/**
 * Cờ Cần xem của đoạn nghi chữ hướng dẫn của mẫu (`target_id = guidance:<block>`): Xoá đoạn này - đoạn bị xoá khỏi tài liệu;
 * sau bản gốc là một thay đổi hệ thống (`version` = bản nháp mới), trước đó `version = null`.
 */
export const removeGuidance = (projectId: string, flagId: string) =>
  apiCall<{ flag: Flag; version: string | null; record_id: string }>(`/projects/${projectId}/flags/${flagId}/remove-guidance`, { method: "POST" });

/** Hoàn tác một lần Xoá đoạn này (`record_id` của kết quả xoá): đoạn trở lại tài liệu, cờ mở lại; sau bản gốc là thay đổi hệ thống mới. */
export const revertGuidanceRemoval = (projectId: string, recordId: string) =>
  apiCall<{ version: string | null }>(`/projects/${projectId}/guidance-removals/${recordId}/revert`, { method: "POST" });

/** Cùng cờ: Giữ nguyên - đoạn là nội dung, không cần lý do, cờ đóng. */
export const keepGuidance = (projectId: string, flagId: string) =>
  apiCall<Flag>(`/projects/${projectId}/flags/${flagId}/keep-guidance`, { method: "POST" });
