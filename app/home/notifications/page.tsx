"use client";

import { isInternalPath } from "@/components/credits/safe-return-to";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TopBar from "@/components/layout/TopBar";
import { EmptyState, InfiniteDataList } from "@/components/ui";
import NotificationsShell, { NOTIFICATION_SKELETON_ROWS, NotificationRowSkeleton, type NotificationFilter } from "@/components/page-shells/NotificationsShell";
import type { Locale } from "@/lib/i18n";
import { useNotificationText } from "@/lib/notification-text";
import { formatNotificationTime, type TimeTranslator } from "@/lib/time-ago";
import {
  fetchNotifications,
  fetchUnreadCount,
  markAllNotificationsRead,
  markNotificationRead,
  onNotificationsChanged,
  type AppNotification,
} from "@/lib/api/notifications";
import { userErrorMessage } from "@/lib/api/error-messages";
import { useInfiniteList } from "@/lib/hooks/use-infinite-list";

type Filter = NotificationFilter;

const PAGE_SIZE = 20;

/**
 * Trang Thông báo: danh sách **tải dần khi cuộn** (`useInfiniteList` + `InfiniteDataList`, FLF-404), thanh lọc dính ở đầu vùng
 * cuộn. Đánh dấu một mục đã đọc ngay trên trang ⇒ sửa tại chỗ (không tải lại, giữ các trang đã nối); thay đổi từ nơi khác
 * (chuông, đọc tất cả) ⇒ tải lại từ trang 1.
 */
export default function NotificationsPage() {
  const t = useTranslations("app.notifications");
  const tc = useTranslations("app.common");
  const tTime = useTranslations("app.time");
  const locale = useLocale() as Locale;
  const notificationText = useNotificationText();
  const router = useRouter();
  /** Vùng cuộn của trang — gốc để dò "đã cuộn gần cuối". State (không phải ref) để đọc được lúc render. */
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [unreadCount, setUnreadCount] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  /** Đang đánh dấu một mục ngay trên trang — sự kiện "đã đổi" do chính lần gọi đó phát ra thì không tải lại. */
  const ownChange = useRef(false);

  const list = useInfiniteList<AppNotification>({
    key: filter,
    root: scrollEl,
    fetchPage: async (page) => {
      const res = await fetchNotifications({ unread: filter === "unread", page, limit: PAGE_SIZE });
      setUnreadCount(res.meta.unreadCount ?? 0);
      return res;
    },
  });
  const { reload, updateItems } = list;

  // Bell / đánh dấu ở nơi khác ⇒ tải lại; tự đánh dấu một mục ⇒ chỉ cập nhật số chưa đọc
  useEffect(
    () =>
      onNotificationsChanged(() => {
        if (!ownChange.current) reload();
        fetchUnreadCount()
          .then(setUnreadCount)
          .catch(() => undefined);
      }),
    [reload],
  );

  const markOne = async (notification: AppNotification) => {
    ownChange.current = true;
    try {
      await markNotificationRead(notification._id);
    } finally {
      ownChange.current = false;
    }
    const readAt = new Date().toISOString();
    updateItems((n) => (n._id === notification._id && !n.readAt ? { ...n, readAt } : n));
  };

  const handleMarkOne = async (notification: AppNotification) => {
    try {
      await markOne(notification);
    } catch (err) {
      setActionError(userErrorMessage(err, t("markFailed")));
    }
  };

  const handleOpen = async (notification: AppNotification) => {
    if (!notification.readAt) {
      try {
        await markOne(notification);
      } catch (err) {
        setActionError(userErrorMessage(err, t("markFailed")));
        return;
      }
    }
    if (isInternalPath(notification.link)) router.push(notification.link);
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsRead();
    } catch (err) {
      setActionError(userErrorMessage(err, t("markFailed")));
    }
  };

  // Chuỗi rỗng từ `userErrorMessage` = không có câu của BE ⇒ câu chung
  const loadError = list.error ? userErrorMessage(list.error) || t("loadFailed") : null;
  const error = actionError ?? loadError;

  return (
    <>
      <TopBar trail={[tc("account"), t("title")]} />

      <NotificationsShell
        scrollRef={setScrollEl}
        unreadCount={unreadCount}
        filter={filter}
        onFilterChange={setFilter}
        onMarkAll={() => void handleMarkAll()}
        alert={
          error !== null && (
            <div role="alert" className="flex items-center gap-3 rounded-control bg-error-container px-3 py-2 text-body text-on-error-container">
              <span className="flex-1">{error}</span>
              {actionError !== null && (
                <button type="button" onClick={() => setActionError(null)} aria-label={tc("dismiss")} className="font-bold hover:opacity-75 cursor-pointer">
                  ✕
                </button>
              )}
            </div>
          )
        }
      >
        <InfiniteDataList
          list={list}
          getKey={(n) => n._id}
          loadingLabel={t("loadingList")}
          // Chưa đọc có nền riêng, giữ nguyên khi rê chuột — nếu không sẽ mất dấu "chưa đọc"
          rowClassName={(n) => `flex gap-3 !px-4 ${n.readAt ? "" : "!bg-primary-soft"}`}
          renderSkeletonRow={NotificationRowSkeleton}
          skeletonRows={NOTIFICATION_SKELETON_ROWS}
          empty={
            !list.error && (
              <EmptyState icon="bell" title={filter === "unread" ? t("allRead") : t("empty")} className="rounded-card bg-surface-container-low" />
            )
          }
          renderItem={(n) => {
            const text = notificationText(n);
            return (
              <>
                <span aria-hidden className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.readAt ? "bg-surface-container-highest" : "bg-primary"}`} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <span className="text-body font-bold text-on-surface">{text.title}</span>
                    <span className="text-caption text-on-surface-subtle ml-auto shrink-0">
                      {formatNotificationTime(n.createdAt, tTime as TimeTranslator, locale)}
                    </span>
                  </div>
                  <p className="text-body text-on-surface-variant leading-[1.55] mt-0.5">{text.body}</p>
                  <div className="flex gap-3 mt-2">
                    {n.link && (
                      <button type="button" onClick={() => void handleOpen(n)} className="text-body font-semibold text-primary hover:underline cursor-pointer">
                        {t("viewDetail")}
                      </button>
                    )}
                    {!n.readAt && (
                      <button
                        type="button"
                        onClick={() => void handleMarkOne(n)}
                        className="text-body font-semibold text-on-surface-variant hover:text-on-surface cursor-pointer"
                      >
                        {t("markRead")}
                      </button>
                    )}
                  </div>
                </div>
              </>
            );
          }}
        />
      </NotificationsShell>
    </>
  );
}
