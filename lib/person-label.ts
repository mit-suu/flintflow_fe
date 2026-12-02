/**
 * Nhãn một dòng cho một tài khoản trên UI: "Tên (email)" để phân biệt người trùng tên; thiếu tên ⇒ email; thiếu cả hai
 * ⇒ `fallback` (vd người yêu cầu ghi trên CR). Không bao giờ hiện mã tài khoản thô.
 */
export const personLabel = (name?: string | null, email?: string | null, fallback?: string | null): string | null => {
  const n = name?.trim() || null;
  const e = email?.trim() || null;
  if (n && e && n !== e) return `${n} (${e})`;
  return n || e || fallback?.trim() || null;
};
