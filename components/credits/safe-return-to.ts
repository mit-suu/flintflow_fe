/**
 * Đường quay lại sau khi nạp credit (`returnTo`) và số credit cần (`need`) đi qua query của trang nạp / thanh toán.
 * Chỉ nhận đường dẫn trong app tới một dự án; mọi thứ khác bị bỏ để link không đưa người dùng ra ngoài.
 */

const PROJECT_PATH = /^\/projects\/[A-Za-z0-9_-]+(?:[/?#][^\\]*)?$/;
export const NEED_MAX = 100_000;

export const safeReturnTo = (value: string | null | undefined): string | null => {
  if (!value || value.startsWith("//") || value.includes("\\") || /%2f|%5c/i.test(value)) return null;
  return PROJECT_PATH.test(value) ? value : null;
};

export const safeNeed = (value: string | null | undefined): number | null => {
  if (!value || !/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= 1 && n <= NEED_MAX ? n : null;
};

/** Query giữ lại khi chuyển giữa trang nạp và trang thanh toán. */
export const creditReturnQuery = (need: number | null, returnTo: string | null): string => {
  const params = new URLSearchParams();
  if (need !== null) params.set("need", String(need));
  if (returnTo !== null) params.set("returnTo", returnTo);
  return params.toString();
};

/** Link của thông báo: chỉ đi theo đường dẫn trong app (một dấu `/` đầu, không `//`, không `\`, không tab / xuống dòng). */
export const isInternalPath = (link: string | null | undefined): link is string =>
  !!link && link.startsWith("/") && !link.startsWith("//") && !/[\\\t\r\n]/.test(link);
