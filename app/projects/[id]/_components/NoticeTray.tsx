"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";

interface NoticeTrayProps {
  /** Đang có việc cần chỗ trong khung chat (CR đang mở, bản xem trước) ⇒ thu các thẻ nhắc về một dòng. */
  collapsed: boolean;
  children: ReactNode;
}

/**
 * Khay thẻ nhắc phía trên ô chat (lưu cấu trúc thành mẫu, cờ nên xem, mẫu có bản mới…). Footer của khung chat cao theo nội
 * dung và vùng tin nhắn co lại theo footer, nên các thẻ này xếp chồng từng ép thread change request còn một khe. Khay giới
 * hạn chiều cao (cuộn bên trong) và thu thành một dòng khi `collapsed`; bấm dòng đó để mở. Thẻ con tự quyết có hiện hay
 * không, nên khay đo chiều cao thật của chúng: không còn thẻ nào ⇒ không hiện dòng thu gọn.
 */
export default function NoticeTray({ collapsed, children }: NoticeTrayProps) {
  const t = useTranslations("workspace.noticeTray");
  const innerRef = useRef<HTMLDivElement>(null);
  // Chưa đo ⇒ coi như có thẻ; ResizeObserver đo lại ngay khi bắt đầu theo dõi (không có / bản giả của test ⇒ giữ nguyên)
  const [hasContent, setHasContent] = useState(true);
  /** Số thẻ đang hiện (đếm thẻ con có chiều cao); chưa đo được ⇒ null, nút chỉ có chuông. */
  const [count, setCount] = useState<number | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = innerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    // ResizeObserver gọi lần đầu ngay khi bắt đầu theo dõi, rồi mỗi khi thẻ con hiện / ẩn
    const observer = new ResizeObserver(() => {
      setHasContent(el.offsetHeight > 0);
      const shown = Array.from(el.children).filter((c) => (c as HTMLElement).offsetHeight > 0).length;
      setCount(shown > 0 ? shown : el.offsetHeight > 0 ? 1 : 0);
    });
    observer.observe(el);
    // Thẻ con hiện / ẩn không đổi chiều cao khay khi khay đang thu (h-0) ⇒ theo dõi cả từng thẻ con
    Array.from(el.children).forEach((c) => observer.observe(c));
    return () => observer.disconnect();
  }, []);

  const expanded = !collapsed || open;
  return (
    <div className="relative">
      {collapsed && hasContent && (
        // Chỉ chuông + số thẻ đang chờ; nhãn đầy đủ nằm ở aria-label và tooltip
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={expanded}
          aria-label={expanded ? t("hide") : t("show")}
          title={expanded ? t("hide") : t("show")}
          className={`absolute bottom-full left-3 mb-2 z-10 size-9 grid place-items-center rounded-full shadow-[0_2px_8px_rgb(0_0_0/0.12)] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
            expanded ? "bg-primary-soft text-primary" : "bg-surface-container-lowest text-on-surface-variant hover:text-on-surface"
          }`}
        >
          <Icon name="bell" size={16} />
          {count !== null && count > 0 && (
            <span aria-hidden className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 grid place-items-center rounded-full bg-primary text-on-primary text-[11px] font-bold leading-none">
              {count}
            </span>
          )}
        </button>
      )}
      {/* Thu gọn: vẫn render (giữ state của thẻ, đo được chiều cao) nhưng không chiếm chỗ, không nhận focus */}
      <div className={expanded ? "max-h-[38vh] overflow-y-auto ff-scroll" : "h-0 overflow-hidden"} inert={!expanded} aria-hidden={!expanded || undefined}>
        <div ref={innerRef}>{children}</div>
      </div>
    </div>
  );
}
