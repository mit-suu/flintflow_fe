"use client";

import { useTranslations } from "next-intl";
import Icon from "@/components/ui/Icon";
import { Grip, PickBox } from "../template-migration/review/controls";
import type { DocNode } from "./doc-tree";

export interface DocRowProps {
  node: DocNode;
  /** Thụt so với chương (0 = chương). */
  depth: number;
  /** Số mục con khi dòng là chương có mục con. */
  kids?: number;
  /** Trang thô (trước / trong lúc quét): không vệt màu, không ô tích, không tay nắm. */
  raw?: boolean;
  /** Chỗ trống dòng để lại sau khi bị cắt ra. */
  hollow?: boolean;
  picked?: boolean;
  indeterminate?: boolean;
  /** Đang có dòng được chọn ⇒ mọi dòng hiện ô tích. */
  selecting?: boolean;
  /** Không sửa được (chỉ xem / đang ghi). */
  locked?: boolean;
  /** Mờ đi (spot thanh tối, rê nhóm, đang kéo cụm). */
  dim?: boolean;
  /** Dòng đang nổi vì cả chương đang nổi (không tự nổi riêng). */
  inLiftedChapter?: boolean;
  /** Dòng thuộc cụm (mục cấp dưới + mục con) đang được rê: cùng nổi để thấy kéo là kéo cả cụm. */
  inLiftedGroup?: boolean;
  /** Chương chứa dòng đã mang đúng nhãn soạn mới / chỉ giữ tiêu đề này ⇒ không lặp lại ở dòng. */
  inheritDrop?: boolean;
  /** Chỗ của dòng bên phải (nhóm · phần), hoặc "trùng với …" (`warn`). */
  where?: { text: string; warn: boolean } | null;
  onToggle?: (on: boolean) => void;
  onMove?: (anchor: HTMLElement) => void;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  onHover?: (on: boolean) => void;
  rowRef?: (el: HTMLDivElement | null) => void;
}

const DEPTH_PX = 28;

/** Vệt sau tên: cùng bộ màu đoán / không rõ của màn đổi mẫu (`review-*`, bản đậm để thấy rõ); ô chú thích phía trên cây dùng đúng màu này. */
export const MARK_TONE = { guess: "bg-review-guess-strong", none: "bg-review-none-strong" } as const;

/**
 * Một dòng của cây "Your document": phẳng kiểu mục lục (số mục mờ + tên); màu chỉ là vệt sau tên (vàng = đoán, đỏ = không rõ). Rê vào
 * thì dòng nổi, hiện ô tích bên trái và tay nắm bên phải. Bấm = tích / bỏ tích; Space tích; Enter / phím menu mở Move to….
 */
export default function DocRow({ node, depth, kids = 0, raw = false, hollow = false, picked = false, indeterminate = false, selecting = false, locked = false, dim = false, inLiftedChapter = false, inLiftedGroup = false, inheritDrop = false, where = null, onToggle, onMove, onDragStart, onDragEnd, onHover, rowRef }: DocRowProps) {
  const t = useTranslations("workspace.import.tree");
  const chapter = depth === 0;
  const interactive = !raw && !locked && !node.added;
  const mark = raw ? null : node.state === "guess" ? MARK_TONE.guess : node.state === "none" ? MARK_TONE.none : null;
  const tip = node.added
    ? t("tip.added")
    : [
        node.state === "guess" ? t("tip.guess") : node.state === "none" ? t("tip.none") : node.state === "oos" ? t("tip.oos") : t("tip.ok"),
        node.overlap ? t("tip.overlap") : null,
        chapter && kids > 0 ? t("tip.chapter", { count: kids }) : null,
        node.excerpt ? `"${node.excerpt}"` : null,
      ]
        .filter(Boolean)
        .join("\n");

  return (
    <div
      ref={rowRef}
      data-row={node.key}
      draggable={interactive}
      tabIndex={interactive ? 0 : -1}
      role={interactive ? "button" : undefined}
      aria-pressed={interactive ? picked : undefined}
      title={raw ? undefined : tip}
      onClick={() => interactive && onToggle?.(!picked)}
      onKeyDown={(e) => {
        if (!interactive) return;
        if (e.key === " ") {
          e.preventDefault();
          onToggle?.(!picked);
        } else if (e.key === "Enter" || e.key === "ContextMenu") {
          e.preventDefault();
          onMove?.(e.currentTarget);
        }
      }}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
      className={`group/row relative flex items-center gap-2.5 rounded-control py-[5px] pr-2.5 pl-3 transition-[opacity,background-color,box-shadow,transform] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
        interactive ? "cursor-grab active:cursor-grabbing" : "cursor-default"
      } ${picked && !inLiftedChapter ? "bg-primary-soft" : inLiftedGroup ? "bg-surface-container" : ""} ${
        interactive && !picked && !inLiftedChapter && !inLiftedGroup ? "hover:bg-surface-container-lowest hover:shadow-[0_2px_10px_rgba(25,24,23,0.10)] hover:-translate-y-px" : ""
      } ${dim ? "opacity-30" : "opacity-100"}`}
      style={{ marginLeft: depth * DEPTH_PX }}
    >
      <span className={`flex w-full min-w-0 items-center gap-2.5 ${hollow ? "invisible" : ""}`}>
        {/* Ô tích: chỉ hiện khi rê vào, khi đã tích hoặc khi đang chọn */}
        <span className="flex size-[18px] shrink-0 items-center justify-center">
          {interactive && (
            <PickBox
              checked={picked}
              indeterminate={indeterminate}
              label={t("select", { title: node.title || t("untitled") })}
              onChange={(on) => onToggle?.(on)}
              className={picked || indeterminate || selecting ? "opacity-100" : "opacity-0 group-hover/row:opacity-100 group-focus-visible/row:opacity-100"}
            />
          )}
          {node.added && !raw && <Icon name="plus" size={14} className="text-primary" />}
        </span>
        {node.number && <span className={`shrink-0 tabular-nums ${chapter ? "text-[15px] font-bold text-on-surface" : "min-w-[30px] text-caption font-medium text-on-surface-muted"}`}>{node.number}</span>}
        <span className={`min-w-0 truncate ${chapter ? "text-[15px] font-bold" : "text-body"} ${node.added || node.state === "oos" || node.dropped ? "text-on-surface-muted" : "text-on-surface"}`}>
          <span className={mark ? `-ml-1.5 rounded px-1.5 py-px ${mark}` : ""}>{node.title || t("untitled")}</span>
          {mark && <span className="sr-only">{node.state === "guess" ? t("srGuess") : t("srNone")}</span>}
        </span>
        {!raw && node.empty && !node.added && <Tag>{t("tag.empty")}</Tag>}
        {!raw && node.state === "oos" && <Tag>{t("tag.oos")}</Tag>}
        {/* Bớt nhãn lặp: mục trống thì "trống" đã đủ (không có gì để dùng lại); mục con cùng trạng thái với chương thì chương nói thay */}
        {!raw && node.dropped && !node.empty && !inheritDrop && <Tag tone="primary">{node.headingOnly ? t("tag.headingOnly") : t("tag.dropped")}</Tag>}
        {!raw && node.overlap && <Tag tone="error">{t("tag.overlap")}</Tag>}
        {!raw && node.added && <Tag tone="primary">{t("tag.new")}</Tag>}
        {chapter && kids > 0 && <span className="shrink-0 text-caption font-medium text-on-surface-muted">{t("sections", { count: kids })}</span>}
        {/* Chỗ của dòng bên phải: chữ thường (không phải nhãn có nền) để không thêm rối; trùng thì màu lỗi */}
        {where && (
          <span title={where.text} className={`ml-auto min-w-0 truncate pl-3 text-caption ${where.warn ? "font-semibold text-error" : "text-on-surface-muted"}`}>
            {where.text}
          </span>
        )}
        <span className={`${where ? "" : "ml-auto"} flex shrink-0 pl-3 text-on-surface-muted opacity-0 transition-opacity group-hover/row:opacity-100`}>{interactive && <Grip />}</span>
      </span>
    </div>
  );
}

const TAG_TONE = {
  muted: "bg-surface-container-high text-on-surface-muted",
  primary: "bg-primary-soft text-primary",
  error: "bg-error-container text-on-error-container",
} as const;

function Tag({ tone = "muted", children }: { tone?: keyof typeof TAG_TONE; children: React.ReactNode }) {
  return <span className={`shrink-0 rounded-full px-[7px] text-[11px] font-bold ${TAG_TONE[tone]}`}>{children}</span>;
}
