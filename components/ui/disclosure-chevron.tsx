import Icon from "@/components/ui/Icon";

/**
 * Tắt marker tam giác mặc định của `<summary>` (Chrome, Firefox, Safari) để dùng `DisclosureChevron` thay vào. Đặt
 * `<details className="group">` để chevron xoay theo `group-open:`.
 */
export const SUMMARY_RESET_CLASS = "list-none [&::-webkit-details-marker]:hidden";

interface DisclosureChevronProps {
  /** Nút tự quản trạng thái (`aria-expanded`): truyền `open`. Trong `<summary>` thì bỏ trống, xoay theo `group-open:`. */
  open?: boolean;
  size?: number;
  className?: string;
}

/** Icon mở/thu dùng chung: mũi tên phải, xoay 90° khi mở; giảm chuyển động ⇒ đổi ngay, không xoay dần. */
export default function DisclosureChevron({ open, size = 14, className = "" }: DisclosureChevronProps) {
  const rotate = open === undefined ? "group-open:rotate-90" : open ? "rotate-90" : "";
  return (
    <span aria-hidden className={`inline-grid place-items-center transition-transform duration-150 motion-reduce:transition-none ${rotate} ${className}`.trim()}>
      <Icon name="caret-right" size={size} />
    </span>
  );
}
