"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { hasSession } from "@/lib/api/token-store";
import { updateMyLocale } from "@/lib/api/users";
import { markAccountLocaleSettled } from "@/lib/hooks/use-account-locale";
import { LOCALES, persistLocale, type Locale } from "@/lib/i18n";

export { persistLocale };

/**
 * Chặn trên cho lúc chờ `router.refresh()` bên trong một view transition. Trong lúc transition chạy, trình
 * duyệt hiển thị ảnh chụp và đóng băng trang — mạng chậm mà chờ vô hạn thì trang như treo. Hết hạn này thì
 * cứ cross-fade, chữ mới hiện ngay sau đó.
 */
const REFRESH_TIMEOUT_MS = 800;

/** Thời gian khối nền trượt sang ngôn ngữ mới; đổi ngôn ngữ sau đó (view transition đóng băng trang, trượt cùng lúc sẽ không thấy). */
const SLIDE_MS = 200;

type WithViewTransition = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => { finished: Promise<void> };
};

/**
 * Nút chuyển VI / EN. Đổi cookie rồi `router.refresh()` — server render lại bằng locale mới, URL và vị trí
 * cuộn giữ nguyên.
 *
 * `router.refresh()` tráo cả cây server component trong một nhịp nên chữ nhảy thẳng sang ngôn ngữ mới, nhìn
 * ra thành một cú nháy. Bọc trong `document.startViewTransition()`: trình duyệt chụp trang trước và sau khi
 * tráo rồi **cross-fade** giữa hai ảnh — bản cũ mờ đi, bản mới hiện lên (thời lượng ở `app/globals.css`).
 * Trình duyệt không có API này thì chạy thẳng như cũ; bật "giảm chuyển động" thì CSS tắt phần động.
 *
 * Hình thức công tắc: rãnh xám ấm, khối nền `primary-fixed` trượt sang mục được chọn (chữ `primary`). Phẳng, không viền.
 */
export default function LocaleSwitcher({ className = "" }: { className?: string }) {
  const t = useTranslations("common.localeSwitcher");
  const current = useLocale();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  /** Kết thúc lần chờ hiện tại — gọi khi `router.refresh()` đã commit xong cây mới. */
  const settleRefresh = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (pending) return;
    settleRefresh.current?.();
    settleRefresh.current = null;
  }, [pending]);

  const choose = (locale: Locale) => {
    if (locale === current) return;
    persistLocale(locale);
    // Lựa chọn vừa bấm thắng ngôn ngữ tài khoản mà /home có thể còn đang đọc về.
    markAccountLocaleSettled();
    // Đã đăng nhập ⇒ lưu vào tài khoản (lần đăng nhập sau, thiết bị khác theo lựa chọn này). Lỗi không chặn đổi
    // ngôn ngữ trên thiết bị này, nhưng phải để lại dấu vết.
    if (hasSession()) {
      void updateMyLocale(locale).catch((err: unknown) => {
        console.error("[LocaleSwitcher] Failed to save locale to account:", err);
      });
    }

    const refresh = () => startTransition(() => router.refresh());
    const startViewTransition = (document as WithViewTransition).startViewTransition;
    if (!startViewTransition) {
      refresh();
      return;
    }

    // Ảnh chụp "sau" chỉ đúng khi cây mới đã lên màn hình ⇒ giữ promise tới lúc `pending` về false.
    startViewTransition.call(document, () => {
      refresh();
      return new Promise<void>((resolve) => {
        const timer = window.setTimeout(resolve, REFRESH_TIMEOUT_MS);
        settleRefresh.current = () => {
          window.clearTimeout(timer);
          resolve();
        };
      });
    });
  };

  // Hai ngôn ngữ ⇒ bấm đâu trên nút (kể cả mục đang chọn, phần rãnh) cũng chuyển sang ngôn ngữ còn lại, như công tắc thường.
  // Xử lý một lần ở rãnh: click của nút con nổi lên đây, không gọi `choose` hai lần.
  const other = LOCALES.find((l) => l !== current) ?? current;
  // Khối nền trượt ngay khi bấm (trước khi trang đổi ngôn ngữ); ngôn ngữ đã đổi xong thì về theo `current`
  const [target, setTarget] = useState<Locale | null>(null);
  const [seen, setSeen] = useState(current);
  if (seen !== current) {
    setSeen(current);
    setTarget(null);
  }
  const shown = target ?? current;
  const flip = () => {
    if (pending || target) return;
    setTarget(other);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    window.setTimeout(() => choose(other), reduce ? 0 : SLIDE_MS);
  };

  return (
    <div
      role="group"
      aria-label={t("label")}
      aria-busy={pending}
      onClick={flip}
      className={`relative inline-grid cursor-pointer grid-cols-2 items-center rounded-full bg-surface-sidebar p-1 ${className}`}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-full bg-primary-fixed shadow-[0_1px_2px_rgba(25,24,23,0.12)] transition-transform duration-200 ease-out motion-reduce:transition-none"
        style={{ transform: `translateX(${LOCALES.indexOf(shown as Locale) * 100}%)` }}
      />
      {LOCALES.map((locale) => {
        const active = locale === shown;
        return (
          <button
            key={locale}
            type="button"
            lang={locale}
            aria-pressed={active}
            aria-label={t(locale)}
            title={t(locale)}
            disabled={pending}
            className={`relative cursor-pointer rounded-full px-2.5 py-1 text-center text-body uppercase transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
              active ? "font-bold text-primary" : "font-semibold text-on-surface-variant hover:text-on-surface"
            }`}
          >
            {locale}
          </button>
        );
      })}
    </div>
  );
}
