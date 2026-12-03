import type { DocRowState } from "./doc-tree";

/** Màu chip bóng kéo theo trạng thái dòng: vàng = đoán, đỏ = không rõ, trắng = đã ổn / ngoài phạm vi. */
export const GHOST_TONE: Record<DocRowState, string> = {
  guess: "bg-accent-gold-soft text-accent-gold-text",
  none: "bg-error-container text-on-error-container",
  ok: "bg-surface-container-lowest text-on-surface",
  oos: "bg-surface-container-lowest text-on-surface",
};

interface GhostArgs {
  tone: DocRowState;
  number: string;
  title: string;
  /** Số dòng đi kèm (kéo chương / nhóm đã chọn) ⇒ chip "+N". */
  more: number;
}

/**
 * Bóng kéo: chip cùng chữ, cùng màu với dòng, bọc trong lớp đệm trong suốt để bóng đổ không bị trình duyệt cắt thành dải xám. Gắn vào
 * `body` chỉ trong khung hình `dragstart` (trình duyệt chụp ảnh rồi bỏ); trả hàm gỡ.
 */
export const attachDragGhost = (dt: DataTransfer, { tone, number, title, more }: GhostArgs): (() => void) => {
  const wrap = document.createElement("div");
  wrap.setAttribute("aria-hidden", "true");
  wrap.className = "fixed -top-[200px] -left-[400px] px-[18px] pt-[14px] pb-5";
  const chip = document.createElement("div");
  chip.className = `inline-flex items-center gap-2 rounded-[9px] px-3 py-[7px] text-body font-semibold shadow-[0_1px_2px_rgba(25,24,23,0.08),0_6px_16px_rgba(25,24,23,0.14)] ${GHOST_TONE[tone]}`;
  if (number) {
    const n = document.createElement("span");
    n.className = "text-caption font-semibold tabular-nums opacity-70";
    n.textContent = number;
    chip.append(n);
  }
  const t = document.createElement("span");
  t.textContent = title;
  chip.append(t);
  if (more > 0) {
    const m = document.createElement("span");
    m.className = "rounded-full bg-primary-soft px-[7px] text-caption font-bold text-primary";
    m.textContent = `+${more}`;
    chip.append(m);
  }
  wrap.append(chip);
  document.body.append(wrap);
  dt.setDragImage(wrap, 26, 28);
  const remove = () => wrap.remove();
  setTimeout(remove, 0);
  return remove;
};

/** Khoá dữ liệu kéo (chỉ để trình duyệt nhận là kéo được; nội dung thật giữ trong state). */
export const DRAG_MIME = "text/plain";
