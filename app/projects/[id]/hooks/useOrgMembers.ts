"use client";

import { useEffect, useState } from "react";
import { fetchMembers } from "@/lib/api/orgs";
import { getActiveOrgId, getCurrentUserId } from "@/lib/api/token-store";
import type { OrgMember } from "@/types/organization";

export interface UseOrgMembersResult {
  /** Thành viên org đang mở: gợi ý khi gõ `@` và danh sách "Giao cho". Chưa tải / lỗi ⇒ `[]`. */
  members: OrgMember[];
  /** User đang đăng nhập (từ access token); `null` khi chưa có phiên. */
  meId: string | null;
}

/**
 * Thành viên của org đang mở (chưa có thành viên theo dự án nên lấy theo org). Lỗi tải không chặn việc viết comment:
 * ô gõ `@` chỉ không có gợi ý, BE vẫn kiểm người được tag / giao.
 */
export function useOrgMembers(): UseOrgMembersResult {
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [meId] = useState<string | null>(() => getCurrentUserId());

  useEffect(() => {
    const orgId = getActiveOrgId();
    if (!orgId) return;
    let alive = true;
    fetchMembers(orgId)
      .then((list) => {
        if (alive) setMembers(list);
      })
      .catch(() => {
        // Không gợi ý được thì vẫn gõ chữ bình thường
      });
    return () => {
      alive = false;
    };
  }, []);

  return { members, meId };
}
