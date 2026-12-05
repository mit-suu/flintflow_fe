import { renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchMembers = vi.fn();
const session = vi.hoisted(() => ({ orgId: "o1" as string | null, userId: "u1" as string | null }));

vi.mock("@/lib/api/orgs", () => ({ fetchMembers: (...args: unknown[]) => fetchMembers(...args) }));
vi.mock("@/lib/api/token-store", () => ({
  getActiveOrgId: () => session.orgId,
  getCurrentUserId: () => session.userId,
}));

import { useOrgMembers } from "./useOrgMembers";

const lan = { userId: "u2", email: "lan@flintflow.test", name: "Lân", role: "analyst", joinedAt: "2026-10-01T00:00:00.000Z" };

beforeEach(() => {
  fetchMembers.mockReset();
  session.orgId = "o1";
  session.userId = "u1";
});

describe("useOrgMembers", () => {
  it("tải thành viên của org đang mở, trả kèm user đang đăng nhập", async () => {
    fetchMembers.mockResolvedValue([lan]);
    const { result } = renderHook(() => useOrgMembers());
    expect(result.current.meId).toBe("u1");
    await waitFor(() => expect(result.current.members).toEqual([lan]));
    expect(fetchMembers).toHaveBeenCalledWith("o1");
  });

  it("chưa vào org nào ⇒ không gọi BE, danh sách rỗng", () => {
    session.orgId = null;
    const { result } = renderHook(() => useOrgMembers());
    expect(fetchMembers).not.toHaveBeenCalled();
    expect(result.current.members).toEqual([]);
  });

  it("tải lỗi ⇒ danh sách rỗng, không ném lỗi (vẫn gõ chữ bình thường)", async () => {
    fetchMembers.mockRejectedValue(new Error("boom"));
    const { result } = renderHook(() => useOrgMembers());
    await waitFor(() => expect(fetchMembers).toHaveBeenCalled());
    expect(result.current.members).toEqual([]);
  });
});
