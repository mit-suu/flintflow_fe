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
