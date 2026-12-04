/**
 * Số thứ tự của một bản trong so sánh 3 cột "hai người sửa cùng lúc" (BF §3.2): 1 lúc AI soạn · 2 người khác sửa · 3 của bạn.
 * Số trên nền tròn cùng tông với nhãn của bản đó (thay cho ký tự ①②③ khó đọc).
 */
const TONES: Record<1 | 2 | 3, string> = {
  1: "bg-surface-container-high text-on-surface-variant",
  2: "bg-info-soft text-info",
  3: "bg-success-soft text-success",
};

export default function VersionBadge({ n }: { n: 1 | 2 | 3 }) {
  return (
    <span aria-hidden className={`inline-grid place-items-center size-5 shrink-0 rounded-full text-[11px] font-bold leading-none ${TONES[n]}`}>
      {n}
    </span>
  );
}

/** Nhãn của một bản: số tròn + chữ, chữ vẫn đọc được bằng trình đọc màn hình. */
export function VersionHead({ n, children }: { n: 1 | 2 | 3; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <VersionBadge n={n} />
      <span>{children}</span>
    </span>
  );
}
