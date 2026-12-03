import type { DropResult } from "../review-model";

/** Kết quả thả của thẻ đang kéo lên từng chỗ (`null` = không kéo gì). */
export type DropCheck = ((target: string) => DropResult) | null;

export interface DropHandlers {
  check: DropCheck;
  over: string | null;
  /** Mục BE gợi ý cho thẻ đang kéo. */
  suggested: ReadonlySet<string>;
  onOver: (target: string | null) => void;
  onDrop: (target: string) => void;
}

/** Thuộc tính kéo thả cho một chỗ thả (heading / phần cuối / nút nhảy). Chỗ không hợp lệ không nhận thả, có lý do khi rê vào. */
export const dropZone = (target: string, d: DropHandlers, reasonText: (r: string) => string) => {
  const result = d.check?.(target) ?? null;
  return {
    state: !result ? null : result.ok ? ("ok" as const) : ("no" as const),
    title: result && !result.ok ? reasonText(result.reason) : undefined,
    props: {
      onDragOver: (e: React.DragEvent) => {
        if (!result?.ok) return;
        e.preventDefault();
        e.stopPropagation();
        if (d.over !== target) d.onOver(target);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null) && d.over === target) d.onOver(null);
      },
      onDrop: (e: React.DragEvent) => {
        if (!result?.ok) return;
        e.preventDefault();
        e.stopPropagation();
        d.onDrop(target);
      },
    },
  };
};

/** Ảnh kéo "N mục" khi kéo nhiều thẻ một lúc (ảnh mặc định chỉ là thẻ đang cầm). */
export const setGroupDragImage = (e: React.DragEvent, text: string) => {
  const ghost = document.createElement("div");
  ghost.textContent = text;
  ghost.className = "fixed -top-24 left-0 rounded-full bg-primary px-3 py-1.5 text-body font-bold text-on-primary";
  document.body.append(ghost);
  e.dataTransfer.setDragImage(ghost, 20, 16);
  setTimeout(() => ghost.remove());
};
