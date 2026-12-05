import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const listComments = vi.fn();
const createComment = vi.fn();
const resolveComment = vi.fn();
const replyComment = vi.fn();
const assignComment = vi.fn();

vi.mock("@/lib/api/comments", () => ({
  listComments: (...args: unknown[]) => listComments(...args),
  createComment: (...args: unknown[]) => createComment(...args),
  resolveComment: (...args: unknown[]) => resolveComment(...args),
  replyComment: (...args: unknown[]) => replyComment(...args),
  assignComment: (...args: unknown[]) => assignComment(...args),
}));

import { useComments } from "./useComments";
import type { SrsComment } from "@/types/comment";

const comment = (id: string, sectionId = "fixed:2.1", status: SrsComment["status"] = "open"): SrsComment => ({
  comment_id: id,
  version: { source: "draft", baseline_id: null, label: "draft" },
  anchor: { section_id: sectionId, block_index: null, label: "2.1 Actors", excerpt: null },
  author: { _id: "u1", name: "Lead", email: null },
  author_role: "lead",
  text: `Góp ý ${id}`,
  status,
  cr_id: null,
  handled_by: null,
  handled_at: null,
  resolution: null,
  replies: [],
  created_at: "2026-10-13T10:00:00.000Z",
});

beforeEach(() => {
  listComments.mockReset().mockResolvedValue({ data: [] });
  createComment.mockReset();
  resolveComment.mockReset();
  replyComment.mockReset();
  assignComment.mockReset();
});

describe("useComments", () => {
  it("tải danh sách khi có spine_version, đếm góp ý đang mở theo mục", async () => {
    listComments.mockResolvedValue({
      data: [comment("CM-001"), comment("CM-002"), comment("CM-003", "fixed:3.1"), comment("CM-004", "fixed:2.1", "resolved")],
    });
    const { result } = renderHook(() => useComments("p1", 7));

    await waitFor(() => expect(result.current.loading).toBe(false));
    // `status=all` để panel lọc tại chỗ, khỏi gọi lại BE mỗi lần đổi tab
    expect(listComments).toHaveBeenCalledWith("p1", "all");
    expect(result.current.comments).toHaveLength(4);
    // Đã xử lý không tính vào chấm số trên tài liệu
    expect(result.current.openCountBySection.get("fixed:2.1")).toBe(2);
    expect(result.current.openCountBySection.get("fixed:3.1")).toBe(1);
  });

  it("chưa có spine_version ⇒ chưa gọi BE", () => {
    renderHook(() => useComments("p1", null));
    expect(listComments).not.toHaveBeenCalled();
  });

  it("ghim góp ý mới ⇒ thêm vào danh sách tại chỗ", async () => {
    const created = comment("CM-009", "fixed:4.1");
    createComment.mockResolvedValue({ data: created });
    const { result } = renderHook(() => useComments("p1", 7));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.create({ version: { source: "draft" }, anchor: { section_id: "fixed:4.1" }, text: "Xem lại" });
    });
    expect(result.current.comments.map((c) => c.comment_id)).toContain("CM-009");
    expect(result.current.openCountBySection.get("fixed:4.1")).toBe(1);
  });

  it("đánh dấu đã xử lý ⇒ thay bản ghi cũ bằng bản BE trả", async () => {
    listComments.mockResolvedValue({ data: [comment("CM-001")] });
    resolveComment.mockResolvedValue({ data: comment("CM-001", "fixed:2.1", "resolved") });
    const { result } = renderHook(() => useComments("p1", 7));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.resolve("CM-001", { kind: "fixed", txn: "t1" });
    });
    expect(result.current.comments[0].status).toBe("resolved");
    expect(result.current.openCountBySection.size).toBe(0);
  });

  it("ghim thất bại (chỗ ghim không còn) ⇒ báo lỗi, đọc lại danh sách, không nuốt lỗi", async () => {
    createComment.mockRejectedValue(new Error("COMMENT_ANCHOR_NOT_FOUND"));
    const { result } = renderHook(() => useComments("p1", 7));
    await waitFor(() => expect(result.current.loading).toBe(false));
    listComments.mockClear();

    await act(async () => {
      await expect(
        result.current.create({ version: { source: "draft" }, anchor: { section_id: "fixed:9.9" }, text: "Xem lại" })
      ).rejects.toThrow();
    });
    expect(result.current.error).not.toBeNull();
    expect(listComments).toHaveBeenCalled();
  });

  it("trả lời có tag ⇒ gửi text + mention_ids, thay bản ghi bằng bản BE trả", async () => {
    listComments.mockResolvedValue({ data: [comment("CM-001")] });
    const updated = { ...comment("CM-001"), replies: [{ author: null, author_role: "lead", text: "@Lân xem", mentions: [{ _id: "u2", name: "Lân", email: null }], at: "2026-10-13T11:00:00.000Z" }] };
    replyComment.mockResolvedValue({ data: updated });
    const { result } = renderHook(() => useComments("p1", 7));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.reply("CM-001", { text: "@Lân xem", mention_ids: ["u2"] });
    });
    expect(replyComment).toHaveBeenCalledWith("p1", "CM-001", "@Lân xem", ["u2"]);
    expect(result.current.comments[0].replies).toHaveLength(1);
  });

  it("giao người ⇒ thay bản ghi bằng bản BE trả; lỗi (comment vừa đóng) ⇒ đọc lại rồi ném câu lỗi", async () => {
    listComments.mockResolvedValue({ data: [comment("CM-001")] });
    assignComment.mockResolvedValueOnce({ data: { ...comment("CM-001"), assignee: { _id: "u2", name: "Lân", email: null } } });
    const { result } = renderHook(() => useComments("p1", 7));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.assign("CM-001", "u2");
    });
    expect(assignComment).toHaveBeenCalledWith("p1", "CM-001", "u2");
    expect(result.current.comments[0].assignee?._id).toBe("u2");

    assignComment.mockRejectedValueOnce(new Error("Comment đã được xử lý."));
    listComments.mockClear();
    await act(async () => {
      await expect(result.current.assign("CM-001", null)).rejects.toThrow();
    });
    expect(listComments).toHaveBeenCalled();
  });
});
