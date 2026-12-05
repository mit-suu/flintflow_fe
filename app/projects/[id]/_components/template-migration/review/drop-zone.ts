import type { DropResult } from "../review-model";

/** Kết quả thả của thẻ đang kéo lên từng chỗ (`null` = không kéo gì). */
export type DropCheck = ((target: string) => DropResult) | null;

export interface DropHandlers {
  check: DropCheck;
  /** Chỗ thả hợp lệ đang được rê lên. */
  over: string | null;
  /** Mục BE gợi ý cho thẻ đang kéo. */
  suggested: ReadonlySet<string>;
}

/** Chỗ thả "cột mục cũ": thả vào đây là trả thẻ về gợi ý ban đầu. */
export const SOURCE_DROP = "source";

/**
 * Thuộc tính của một chỗ thả (heading / phần cuối / nút nhảy): `data-drop` để `beginPointerDrag` dò ra, trạng thái tô màu, lý do khi
 * chỗ đó không nhận thẻ đang kéo.
 */
export const dropZone = (target: string, d: DropHandlers, reasonText: (r: string) => string) => {
  const result = d.check?.(target) ?? null;
  return {
    state: !result ? null : result.ok ? ("ok" as const) : ("no" as const),
    title: result && !result.ok ? reasonText(result.reason) : undefined,
    props: { "data-drop": target },
  };
};
