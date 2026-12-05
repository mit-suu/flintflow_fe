/**
 * Màn đọc file tải chữ gốc một lần mỗi lần import, nhưng file có thể được viết lại trong cùng lần import (Bỏ chữ lúc
 * Bắt đầu xoá chữ + ảnh vùng bỏ) ⇒ `revision` đổi thì hỏi lại bằng ETag, không giữ bản còn ảnh đã xoá.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import type { ImportSourceSection } from "@/types/import";
import { useImportSource } from "./useImportSource";

const api = vi.hoisted(() => ({ source: vi.fn() }));
vi.mock("@/lib/api/import", async (orig) => ({ ...(await orig<object>()), getImportSource: api.source }));

const withImage: ImportSourceSection[] = [
  { section_id: "fixed:1", title: "1 Introduction", level: 1, blocks: [{ block_id: "b1", kind: "image", text: "", image: "word/media/image1.png" }] }
];
const dropped: ImportSourceSection[] = [{ section_id: "fixed:1", title: "1 Introduction", level: 1, blocks: [] }];

beforeEach(() => {
  api.source.mockReset();
});

describe("useImportSource", () => {
  it("revision đổi ⇒ hỏi lại kèm ETag cũ và thay bằng nội dung mới", async () => {
    api.source
      .mockResolvedValueOnce({ notModified: false, etag: '"v1"', data: { import_id: "i1", sections: withImage } })
      .mockResolvedValueOnce({ notModified: false, etag: '"v2"', data: { import_id: "i1", sections: dropped } });
    const { result, rerender } = renderHook(({ revision }) => useImportSource("p-rev", "i1", true, revision), {
      initialProps: { revision: "starting" }
    });
    await waitFor(() => expect(result.current.sections).toEqual(withImage));

    rerender({ revision: "extracting" });
    await waitFor(() => expect(result.current.sections).toEqual(dropped));
    expect(api.source).toHaveBeenNthCalledWith(2, "p-rev", '"v1"');
  });

  it("nội dung không đổi (304) ⇒ giữ bản đã có", async () => {
    api.source
      .mockResolvedValueOnce({ notModified: false, etag: '"v1"', data: { import_id: "i2", sections: withImage } })
      .mockResolvedValueOnce({ notModified: true });
    const { result, rerender } = renderHook(({ revision }) => useImportSource("p-same", "i2", true, revision), {
      initialProps: { revision: "extracting" }
    });
    await waitFor(() => expect(result.current.sections).toEqual(withImage));

    rerender({ revision: "drafting" });
    await waitFor(() => expect(api.source).toHaveBeenCalledTimes(2));
    expect(result.current.sections).toEqual(withImage);
  });

  it("revision giữ nguyên ⇒ không tải lại", async () => {
    api.source.mockResolvedValue({ notModified: false, etag: '"v1"', data: { import_id: "i3", sections: withImage } });
    const { result, rerender } = renderHook(() => useImportSource("p-keep", "i3", true, "extracting"));
    await waitFor(() => expect(result.current.sections).toEqual(withImage));
    rerender();
    expect(api.source).toHaveBeenCalledTimes(1);
  });
});
