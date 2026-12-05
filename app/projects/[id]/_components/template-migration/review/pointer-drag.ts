/**
 * Kéo thả bằng pointer event cho bước "Ghép mục" thay cho kéo thả HTML5: kéo thả gốc trên Windows chặn con lăn chuột trong lúc kéo
 * và không tự cuộn khi rê tới mép. Ở đây: bản sao của chính thẻ / chip đang cầm đi theo con trỏ (kéo nhiều thẻ thì kèm số), chỗ thả là phần tử gần nhất có `data-drop`, rê sát mép vùng cuộn
 * (khung có thanh cuộn dưới con trỏ, không có thì trang) thì tự cuộn, lăn chuột vẫn cuộn bình thường. Esc huỷ.
 */

/** Rê quá chừng này (px) mới tính là kéo — dưới ngưỡng là bấm (bấm thẻ để xem chỗ). */
const DRAG_THRESHOLD = 5;
/** Dải sát mép vùng cuộn (px) bắt đầu tự cuộn; càng sát mép càng nhanh. */
const EDGE = 72;
const MAX_SPEED = 24;

export interface PointerDragHandlers {
  /** Vượt ngưỡng: bắt đầu kéo. Trả số thẻ đang kéo (> 1 ⇒ ảnh kéo kèm số). */
  onStart: () => number;
  /** Chỗ thả dưới con trỏ (`data-drop`, `null` = không có) + phần tử mang nó. Gọi lại sau mỗi lần di chuột hoặc tự cuộn. */
  onOver: (target: string | null, el: HTMLElement | null) => void;
  /** Nhả chuột: thả lên chỗ đang rê (`null` = ngoài mọi chỗ thả). */
  onDrop: (target: string | null) => void;
  /** Esc / mất con trỏ: huỷ, không thả. */
  onCancel: () => void;
  /** Phần trên của trang bị header dính che (px) — mép trên để tự cuộn trang tính từ đây. */
  topInset?: () => number;
}

const isScrollable = (el: HTMLElement): boolean => {
  const y = getComputedStyle(el).overflowY;
  return (y === "auto" || y === "scroll") && el.scrollHeight > el.clientHeight;
};

/** Khung cuộn được gần nhất chứa phần tử; không có ⇒ `null` (cuộn trang). */
const scrollerOf = (el: Element | null): HTMLElement | null => {
  for (let node = el instanceof HTMLElement ? el : null; node && node !== document.body; node = node.parentElement) {
    if (isScrollable(node)) return node;
  }
  return null;
};

/** Tốc độ cuộn (px / khung hình) theo khoảng cách tới mép: âm = lên, dương = xuống, 0 = đứng yên. */
export const edgeSpeed = (y: number, top: number, bottom: number): number => {
  if (y < top + EDGE) return -Math.ceil(MAX_SPEED * Math.min(1, (top + EDGE - y) / EDGE));
  if (y > bottom - EDGE) return Math.ceil(MAX_SPEED * Math.min(1, (y - (bottom - EDGE)) / EDGE));
  return 0;
};

const dropAt = (x: number, y: number): HTMLElement | null => document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-drop]") ?? null;

/** Gắn vào `onPointerDown` của thẻ / chip. Chỉ chuột trái và bút (chạm thì để cuộn trang; dùng "Chuyển tới…" thay kéo). */
export const beginPointerDrag = (e: React.PointerEvent, h: PointerDragHandlers): void => {
  if (e.button !== 0 || e.pointerType === "touch") return;
  // Bấm vào nút / ô tích trong thẻ thì không kéo
  if ((e.target as HTMLElement).closest("button, input, a, label")) return;
  const startX = e.clientX;
  const startY = e.clientY;
  const source = e.currentTarget as HTMLElement;
  const rect = source.getBoundingClientRect();
  // Giữ đúng chỗ con trỏ đang nắm trên thẻ: ảnh kéo không nhảy khi bắt đầu
  const grabX = Math.min(Math.max(startX - rect.left, 0), rect.width);
  const grabY = Math.min(Math.max(startY - rect.top, 0), rect.height);
  let x = startX;
  let y = startY;
  let ghost: HTMLDivElement | null = null;
  let frame = 0;
  let current: string | null = null;

  const over = () => {
    const el = dropAt(x, y);
    const target = el?.dataset.drop ?? null;
    current = target;
    h.onOver(target, el);
  };
  const tick = () => {
    const under = document.elementFromPoint(x, y);
    const box = scrollerOf(under);
    const top = box ? box.getBoundingClientRect().top : (h.topInset?.() ?? 0);
    const bottom = box ? box.getBoundingClientRect().bottom : window.innerHeight;
    const speed = edgeSpeed(y, top, bottom);
    if (speed) {
      if (box) box.scrollTop += speed;
      else window.scrollBy(0, speed);
      over();
    }
    frame = requestAnimationFrame(tick);
  };
  const start = () => {
    const count = h.onStart();
    ghost = document.createElement("div");
    ghost.setAttribute("aria-hidden", "true");
    ghost.className = "pointer-events-none fixed left-0 top-0 z-[1000]";
    // Làm tròn lên: bề rộng lẻ px làm chữ trong bản sao xuống dòng
    ghost.style.width = `${Math.ceil(rect.width) + 1}px`;
    const copy = source.cloneNode(true) as HTMLElement;
    copy.style.margin = "0";
    // Nút chỉ dùng khi thẻ nằm yên (vd × trên chip) không đi theo ảnh kéo
    for (const el of copy.querySelectorAll("[data-drag-hide]")) el.remove();
    // Bản sao không được trùng mốc tìm kiếm (data-chip / data-card / data-drop) hay tiêu điểm của thẻ thật
    for (const el of [copy, ...copy.querySelectorAll<HTMLElement>("*")]) {
      for (const attr of [...el.attributes]) if (attr.name.startsWith("data-") || attr.name === "id") el.removeAttribute(attr.name);
      el.removeAttribute("tabindex");
    }
    copy.classList.add("shadow-[0_12px_32px_rgba(25,24,23,0.22)]", "rotate-[1.5deg]", "opacity-95");
    ghost.append(copy);
    if (count > 1) {
      const badge = document.createElement("span");
      badge.textContent = String(count);
      badge.className = "absolute -top-2 -right-2 grid min-w-6 h-6 place-items-center rounded-full bg-primary px-1.5 text-caption font-bold text-on-primary";
      ghost.append(badge);
    }
    document.body.append(ghost);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "grabbing";
    frame = requestAnimationFrame(tick);
  };
  const place = () => {
    if (ghost) ghost.style.transform = `translate(${x - grabX}px, ${y - grabY}px)`;
  };
  const cleanup = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", cancel);
    window.removeEventListener("keydown", key, true);
    cancelAnimationFrame(frame);
    ghost?.remove();
    document.body.style.userSelect = "";
    document.body.style.cursor = "";
  };
  // Vừa kéo xong thì cú click trình duyệt bắn theo không được tính là bấm thẻ
  const swallowClick = () => {
    const stop = (ev: MouseEvent) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    window.addEventListener("click", stop, { capture: true, once: true });
    setTimeout(() => window.removeEventListener("click", stop, true), 0);
  };

  function move(ev: PointerEvent) {
    x = ev.clientX;
    y = ev.clientY;
    if (!ghost) {
      if (Math.hypot(x - startX, y - startY) < DRAG_THRESHOLD) return;
      start();
    }
    place();
    over();
  }
  function up() {
    const dragged = ghost !== null;
    cleanup();
    if (!dragged) return;
    swallowClick();
    h.onDrop(current);
  }
  function cancel() {
    const dragged = ghost !== null;
    cleanup();
    if (dragged) h.onCancel();
  }
  function key(ev: KeyboardEvent) {
    if (ev.key !== "Escape" || !ghost) return;
    ev.preventDefault();
    ev.stopPropagation();
    cancel();
  }

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", cancel);
  window.addEventListener("keydown", key, true);
};
