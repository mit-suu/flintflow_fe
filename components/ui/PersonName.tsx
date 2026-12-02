/**
 * Tên tài khoản kèm email mờ phía sau (cắt bớt khi chật, đủ chữ ở tooltip) để phân biệt người trùng tên.
 * Không có tài khoản ⇒ `fallback`; không có gì ⇒ không render.
 */
export default function PersonName({
  name,
  email,
  fallback,
  className,
}: {
  name?: string | null;
  email?: string | null;
  fallback?: string | null;
  className?: string;
}) {
  const n = name?.trim() || null;
  const e = email?.trim() || null;
  const main = n || e || fallback?.trim() || null;
  if (!main) return null;
  const sub = n && e && n !== e ? e : null;
  return (
    // Không làm mờ email bằng opacity (tụt dưới 4.5:1); tách bằng dấu chấm giữa, màu do chỗ dùng quyết
    <span className={`inline-flex min-w-0 items-baseline gap-1 ${className ?? ""}`} title={sub ? `${main} (${sub})` : main}>
      <span className="shrink-0 max-w-[60%] truncate font-semibold">{main}</span>
      {sub && (
        <>
          <span aria-hidden>·</span>
          <span className="min-w-0 truncate">{sub}</span>
        </>
      )}
    </span>
  );
}
