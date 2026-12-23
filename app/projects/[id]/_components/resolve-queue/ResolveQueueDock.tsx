"use client";

import { useTranslations } from "next-intl";
import Button from "@/components/ui/Button";
import ResolveQueueCard from "./ResolveQueueCard";
import type { ResolveQueueController } from "./useResolveQueue";

interface ResolveQueueDockProps {
  controller: ResolveQueueController;
  onShowSection: (sectionId: string) => void;
  /** Dự án import: không có dải "N cờ nên xem" thường trực - chỉ hiện thẻ khi người dùng bấm nút cờ ở đầu tài liệu. */
  cardOnly?: boolean;
}

const BAR = "mx-3 mb-2 bg-primary-soft rounded-control px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-body text-on-surface";

/** Chấm + số cờ đỏ / vàng, cùng kiểu chấm ở đầu mục của tài liệu. Hết cờ mức nào thì ẩn chấm mức đó. */
function FlagDots({ red, yellow }: { red: number; yellow: number }) {
  const t = useTranslations("workspace.resolveQueue.dock");
  if (red === 0 && yellow === 0) return null;
  const pill = "flex items-center gap-1 text-caption font-bold px-2 py-0.5 rounded-full";
  return (
    <span className="flex items-center gap-1.5">
      {red > 0 && (
        <span className={`${pill} bg-error-container text-error`} title={t("redTitle", { count: red })} aria-label={t("redTitle", { count: red })}>
          <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-error" />
          {red}
        </span>
      )}
      {yellow > 0 && (
        <span className={`${pill} bg-accent-gold-soft text-accent-gold-text`} title={t("yellowTitle", { count: yellow })} aria-label={t("yellowTitle", { count: yellow })}>
          <span aria-hidden className="w-1.5 h-1.5 rounded-full bg-accent-gold" />
          {yellow}
        </span>
      )}
    </span>
  );
}

/**
 * "N việc chờ bạn quyết · Giải quyết lần lượt" ở vùng ô nhập (slot `inputNotice` của ChatPane). Bấm mở thẻ một việc mỗi
 * lần. Ẩn hẳn khi AI hỏi / thẻ duyệt mở (controller.visible = false), và khi AI đang chạy; đang mở dở một thẻ thì giữ một dòng khoá.
 */
export default function ResolveQueueDock({ controller: c, onShowSection, cardOnly = false }: ResolveQueueDockProps) {
  const t = useTranslations("workspace.resolveQueue");
  if (!c.visible) return null;

  const cardOpen = (c.phase === "queue" || c.phase === "single") && c.current !== null;
  // Chế độ 1 (FLF-445): dải nói theo số cờ ("N cờ nên xem"), thẻ là một nhóm cờ
  const pendingText = c.mode1 ? t("mode1.dock.pending", { count: c.flagCount }) : t("dock.pending", { count: c.total });

  if (cardOnly && !cardOpen && c.phase !== "afterSingle") return null;

  if (c.locked) {
    // Thanh không bấm được thì không chiếm chỗ; AI dừng là hiện lại
    if (!cardOpen) return null;
    return (
      <p role="status" className={BAR}>
        <FlagDots red={c.redFlagCount} yellow={c.yellowFlagCount} />
        <span className="font-bold">{pendingText}</span>
        <span className="text-on-surface-variant">{t("dock.locked")}</span>
      </p>
    );
  }

  if (c.phase === "afterSingle") {
    return (
      <div className={BAR}>
        <span className="font-bold flex-1 min-w-0">{t("afterSingle.text", { count: c.total })}</span>
        <Button size="sm" onClick={c.continueQueue}>
          {t("afterSingle.continue")}
        </Button>
        <Button size="sm" variant="ghost" onClick={c.collapse}>
          {t("afterSingle.later")}
        </Button>
      </div>
    );
  }

  if (cardOpen) return <ResolveQueueCard key={c.current?.key} controller={c} onShowSection={onShowSection} />;

  // Mọi việc còn lại đều đã "Để sau" ⇒ dải đổi lời, "Xem lại" mở lại từ đầu
  const allDeferred = c.activeCount === 0;
  return (
    <div className={BAR}>
      <FlagDots red={c.redFlagCount} yellow={c.yellowFlagCount} />
      <span className="font-bold flex-1 min-w-0">{allDeferred ? t("dock.deferred", { count: c.total }) : pendingText}</span>
      <Button size="sm" onClick={allDeferred ? c.reviewLater : c.open}>
        {t(allDeferred ? "dock.review" : "dock.start")}
      </Button>
    </div>
  );
}
