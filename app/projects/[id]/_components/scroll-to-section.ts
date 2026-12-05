/**
 * FLF-514: cuộn tài liệu tới một mục. Cuộn mượt qua tài liệu dài, trong lúc đó sơ đồ / ảnh phía trên tải xong đẩy mục xuống ⇒ dừng sớm,
 * mục nằm dưới khung nhìn. Theo dõi tới khi vị trí mục đứng yên (hết cuộn) rồi canh lại đúng mục, không hiệu ứng (đã đúng chỗ thì không đổi gì).
 */
const POLL_MS = 150;
const MAX_POLLS = 40;

export const scrollToSection = (target: Element): void => {
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  let last = Number.NaN;
  let polls = 0;
  const tick = () => {
    if (!target.isConnected) return;
    const top = target.getBoundingClientRect().top;
    polls += 1;
    if (top === last || polls >= MAX_POLLS) {
      target.scrollIntoView({ block: "start" });
      return;
    }
    last = top;
    window.setTimeout(tick, POLL_MS);
  };
  window.setTimeout(tick, POLL_MS);
};

export const showSectionInDocument = (sectionId: string): void => {
  const target = document.querySelector(`[data-section-id="${CSS.escape(sectionId)}"]`);
  if (target) scrollToSection(target);
};

/** Lớp bôi chỗ của cờ đang xem (giữ tới khi xem cờ khác): phần tử bị cờ đậm, chỗ nhắc tới nó nhạt. Viết nguyên chuỗi để Tailwind sinh lớp. */
const FLAG_FOCUS_CLASSES = ["bg-accent-gold-soft", "outline-2", "outline-offset-2", "outline-accent-gold", "rounded-inner"];
const FLAG_RELATED_CLASSES = ["bg-accent-gold-soft", "rounded-inner"];
/** Cả mục (chức năng in thành một mục riêng, hay cờ trỏ mục): chỉ khoanh khung, không tô nền cả mục dài. */
const FLAG_SECTION_CLASSES = ["outline-2", "outline-offset-4", "outline-accent-gold", "rounded-inner"];
let flagFocused: Element[] = [];

const clearFlagFocus = () => {
  for (const el of flagFocused) el.classList.remove(...FLAG_FOCUS_CLASSES, ...FLAG_RELATED_CLASSES, ...FLAG_SECTION_CLASSES);
  flagFocused = [];
};

const sectionEl = (sectionId: string): Element | null => document.querySelector(`[data-section-id="${CSS.escape(sectionId)}"]`);

/**
 * Chỗ của một phần tử trên tài liệu: đoạn / dòng / mục gắn `data-entity-path`. Chức năng chi tiết in thành cả một mục
 * `function:<id>` (đoạn trong đó không gắn path) ⇒ lấy cả mục đó, đánh dấu `whole` để chỉ khoanh khung.
 */
const placesOf = (path: string): { el: Element; whole: boolean }[] => {
  const exact = Array.from(document.querySelectorAll(`[data-entity-path="${CSS.escape(path)}"]`));
  if (exact.length > 0) return exact.map((el) => ({ el, whole: false }));
  const fn = /^functions\[id=([^\]]+)\]$/.exec(path)?.[1];
  const sec = fn ? sectionEl(`function:${fn}`) : null;
  return sec ? [{ el: sec, whole: true }] : [];
};

/** `actors[id=A03].name` ⇒ `actors[id=A03]` - đoạn / dòng / mục trong tài liệu gắn đường dẫn phần tử, không gắn trường. */
export const elementPathOf = (targetId: string | null | undefined): string | null => /^[a-z_]+\[id=[^\]]+\]/.exec(targetId ?? "")?.[0] ?? null;

/**
 * Bấm một cờ: cuộn tới đúng đoạn / dòng bảng / mục thể hiện phần tử bị cờ (`data-entity-path`) và bôi vàng mọi chỗ của nó.
 * Không tìm thấy (cờ trỏ khối ảnh, phần tử không hiện trong tài liệu) ⇒ cuộn tới mục như cũ. Trả về số chỗ đã bôi.
 */
export const showFlagInDocument = (flag: { target_id?: string | null; section_id?: string | null }, relatedPaths: readonly string[] = []): number => {
  clearFlagFocus();
  const path = elementPathOf(flag.target_id);
  const target = path ? placesOf(path) : [];
  const related = relatedPaths.filter((p) => p !== path).flatMap(placesOf);
  // Chính chỗ bị cờ không hiện trên tài liệu (cờ trỏ mục, hình sơ đồ, đoạn văn của mẫu) ⇒ khoanh cả mục của cờ và cuộn tới đó;
  // chỗ liên quan chỉ tô thêm, không làm đích cuộn (kẻo hai cờ cùng nhắc một phần tử cuộn về cùng một chỗ)
  const fallback = target.length === 0 && flag.section_id ? sectionEl(flag.section_id) : null;
  const mark = ({ el, whole }: { el: Element; whole: boolean }, cls: string[]) => {
    el.classList.add(...(whole ? FLAG_SECTION_CLASSES : cls));
    flagFocused.push(el);
  };
  for (const t of target) mark(t, FLAG_FOCUS_CLASSES);
  for (const r of related) mark(r, FLAG_RELATED_CLASSES);
  if (fallback) mark({ el: fallback, whole: true }, FLAG_SECTION_CLASSES);
  const first = target[0]?.el ?? fallback ?? related[0]?.el;
  if (!first) return 0;
  // Nháy viền chỗ chính (bỏ lớp, ép reflow, gắn lại để chạy lại hiệu ứng khi bấm lần nữa / cờ khác cùng chỗ)
  for (const el of document.querySelectorAll(".ff-flag-flash")) el.classList.remove("ff-flag-flash");
  if (target.length > 0 || fallback) {
    void (first as HTMLElement).offsetWidth;
    first.classList.add("ff-flag-flash");
  }
  if (first === fallback || target[0]?.whole) scrollToSection(first);
  else first.scrollIntoView({ behavior: "smooth", block: "center" });
  return related.length;
};

/**
 * Cuộn tới hình trong một mục (khối ảnh gắn `data-doc-figure`, chú thích ở `data-caption`) và nháy viền nó. Chú thích khớp ⇒ đúng
 * các hình đó; mục có hình nhưng không khớp chú thích ⇒ mọi hình trong mục; mục không có hình ⇒ cuộn tới mục như `showSectionInDocument`.
 */
export const showFigureInDocument = (sectionId: string, captions: readonly string[]): void => {
  clearFlagFocus();
  const section = sectionEl(sectionId);
  if (!section) return;
  const figures = Array.from(section.querySelectorAll<HTMLElement>("[data-doc-figure]"));
  const wanted = new Set(captions.map((c) => c.trim()).filter(Boolean));
  const matched = figures.filter((el) => wanted.has((el.dataset.caption ?? "").trim()));
  const targets = matched.length > 0 ? matched : figures;
  if (targets.length === 0) {
    scrollToSection(section);
    return;
  }
  for (const el of targets) {
    el.classList.add(...FLAG_FOCUS_CLASSES);
    flagFocused.push(el);
  }
  for (const el of document.querySelectorAll(".ff-flag-flash")) el.classList.remove("ff-flag-flash");
  void targets[0].offsetWidth;
  targets[0].classList.add("ff-flag-flash");
  targets[0].scrollIntoView?.({ behavior: "smooth", block: "center" });
};
