/** Phần cuối của tên (trước đuôi tệp) luôn giữ: hay mang số lần / phiên bản ("lan-3", "v2"). */
const KEEP_STEM_END = 5;
/** Đuôi dài hơn ngần này không phải đuôi tệp ("Biên bản. Cuộc họp ngày 12"). */
const MAX_EXTENSION = 6;

/** Rút tên tệp dài ở GIỮA, giữ đuôi: `Bien-ban-hop…lan-3.docx`. Tên đủ do nơi gọi đặt ở tooltip. */
export const shortenFileName = (name: string, max = 36): string => {
  // NFC: tên tệp từ macOS tách rời dấu tiếng Việt, cắt giữa chữ và dấu sẽ ra chữ sai
  const chars = Array.from(name.normalize("NFC"));
  if (chars.length <= max) return chars.join("");
  const dot = chars.lastIndexOf(".");
  const extension = dot > 0 && chars.length - dot <= MAX_EXTENSION ? chars.length - dot : 0;
  const tail = KEEP_STEM_END + extension;
  return `${chars.slice(0, Math.max(1, max - tail - 1)).join("")}…${chars.slice(-tail).join("")}`;
};
