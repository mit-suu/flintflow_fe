"use client";

import { useTranslations } from "next-intl";
import type { CrLocation } from "@/types/change-request";
import type { OriginalDiagramKind } from "@/types/spine";

/**
 * Vị trí "sơ đồ gốc" của CR (contract §4.13, `found_by: diagram`): phần nối đang giữ hình người dùng vẽ sẵn (draw.io…).
 * BE tự đề xuất (không qua AI): dữ liệu hình thể hiện đổi theo CR ⇒ bỏ ảnh gốc, tài liệu in sơ đồ FlintFlow vẽ lại;
 * không đổi ⇒ không liên quan. Hiển thị bằng lời thay cho diff JSON của khối ảnh.
 */

/** Translator của namespace `mode1.originalDiagram` — tên loại sơ đồ + tiêu đề vị trí. */
export type DiagramTranslator = ReturnType<typeof useTranslations<"mode1.originalDiagram">>;

export const isDiagramLocation = (loc: Pick<CrLocation, "found_by">): boolean => loc.found_by.includes("diagram");

type Block = {
  kind?: string;
  text?: string;
  image_ref?: string | null;
  diagram?: { kind: OriginalDiagramKind; owner_id?: string | null; members?: string[]; caption?: string } | null;
};

const blocksOf = (text: string | null | undefined): Block[] => {
  if (!text) return [];
  try {
    const value = JSON.parse(text) as { blocks?: Block[] };
    return Array.isArray(value.blocks) ? value.blocks : [];
  } catch {
    return [];
  }
};

/** Một hình gốc trong hộp "Hình gốc sẽ đổi". */
export interface ReplacedDiagram {
  kind: OriginalDiagramKind;
  ownerId: string | null;
  caption: string;
  /** Khoá chỗ `<custom_id>:<thứ tự>` (FLF-511); không có ⇒ khối import cũ, chưa biết hình chứa phần tử nào. */
  slot?: string;
  /** Chỗ hình MỚI do CR thêm: chưa có ảnh gốc, chỉ có hình sau CR. */
  added?: boolean;
}

/** Mã mục riêng của vị trí (`custom_sections[id=CS04]` ⇒ `CS04`). */
const customIdOf = (path: string | undefined): string | null => /\[id=([^\]]+)\]/.exec(path ?? "")?.[1] ?? null;

/** Chú thích của khối ảnh: `diagram.caption`, không có thì đoạn ngắn ngay sau khối (cách file đặt chú thích). */
const captionOf = (blocks: Block[], index: number): string => {
  const own = blocks[index].diagram?.caption?.trim();
  if (own) return own;
  const next = blocks[index + 1];
  const text = next?.kind === "paragraph" ? (next.text ?? "").trim() : "";
  return text.length > 0 && text.length <= 200 ? text : (blocks[index].text ?? "").trim();
};

/** Mọi chỗ hình (khối ảnh có `diagram`) của một giá trị, kèm thứ tự đếm đúng như BE (`originalSlots`). */
const slotsOf = (blocks: Block[], customId: string | null) => {
  let ordinal = -1;
  return blocks.flatMap((b, index) => {
    if (b.kind !== "image" || !b.diagram) return [];
    ordinal += 1;
    return [{ block: b, caption: captionOf(blocks, index), slot: customId && b.diagram.members?.length ? `${customId}:${ordinal}` : undefined }];
  });
};

/** Một hình (khối ảnh có `diagram`) của một bản giá trị mục: ảnh gốc (`imageRef`) hoặc chỗ vẽ lại (`imageRef = null`). */
export interface FigureSlot {
  kind: OriginalDiagramKind;
  ownerId: string | null;
  caption: string;
  imageRef: string | null;
  /** Khoá chỗ khi hình có danh sách phần tử (FLF-511); BE chỉ tách ảnh theo chỗ với loại hình này. */
  slot: string | null;
}

/** Mọi hình của một bản giá trị mục (JSON), theo thứ tự trong mục — dùng cho so sánh 3 cột khi hai người sửa cùng lúc. */
export const figureSlotsOf = (text: string | null | undefined, path: string): FigureSlot[] =>
  slotsOf(blocksOf(text), customIdOf(path)).map((s) => ({
    kind: s.block.diagram!.kind,
    ownerId: s.block.diagram!.owner_id ?? null,
    caption: s.caption,
    imageRef: s.block.image_ref ?? null,
    slot: s.slot ?? null,
  }));

/**
 * Hình gốc có trong giá trị cũ mà giá trị mới không còn (theo `image_ref`), cộng chỗ hình MỚI do CR thêm (khối giữ chỗ
 * chưa có trong giá trị cũ, nhận theo chú thích). Mỗi chỗ một mục, kèm khoá chỗ để lấy đúng ảnh.
 */
export const replacedDiagrams = (loc: Pick<CrLocation, "proposal" | "current_text"> & { path?: string }): ReplacedDiagram[] => {
  const customId = customIdOf(loc.path);
  const before = slotsOf(blocksOf(loc.proposal?.old_text ?? loc.current_text), customId);
  const after = slotsOf(blocksOf(loc.proposal?.new_text), customId);
  const kept = new Set(blocksOf(loc.proposal?.new_text).map((b) => b.image_ref));
  const replaced = before
    .filter((s) => s.block.image_ref && !kept.has(s.block.image_ref))
    .map((s): ReplacedDiagram => ({ kind: s.block.diagram!.kind, ownerId: s.block.diagram!.owner_id ?? null, caption: s.caption, ...(s.slot ? { slot: s.slot } : {}) }));
  const oldCaptions = new Set(before.map((s) => s.caption));
  const added = after
    .filter((s) => !s.block.image_ref && s.block.diagram!.members?.length && !oldCaptions.has(s.caption))
    .map((s): ReplacedDiagram => ({ kind: s.block.diagram!.kind, ownerId: s.block.diagram!.owner_id ?? null, caption: s.caption, added: true, ...(s.slot ? { slot: s.slot } : {}) }));
  return [...replaced, ...added];
};

/** Tên hiển thị của vị trí: "Hình gốc — Sơ đồ use case" thay cho "Mục riêng CS03". */
export const diagramLocationTitle = (loc: Pick<CrLocation, "proposal" | "current_text">, t: DiagramTranslator): string => {
  const kinds = [...new Set(blocksOf(loc.proposal?.old_text ?? loc.current_text).flatMap((b) => (b.kind === "image" && b.diagram ? [b.diagram.kind] : [])))];
  return kinds.length ? t("title", { kinds: kinds.map((k) => t(`kinds.${k}`)).join(", ") }) : t("titleFallback");
};

/** Nội dung đề xuất `edit` của vị trí sơ đồ gốc: hình nào bị thay, thay bằng gì. */
export default function OriginalDiagramChange({ loc }: { loc: Pick<CrLocation, "proposal" | "current_text"> }) {
  const t = useTranslations("mode1.originalDiagram");
  const replaced = replacedDiagrams(loc);
  if (!replaced.length) return null;
  return (
    <div className="rounded-inner bg-primary-soft px-2.5 py-1.5 text-body text-primary-hover" aria-label={t("aria")}>
      <p className="font-bold">{t("replace")}</p>
      <ul className="list-disc pl-5">
        {replaced.map((r, i) => (
          <li key={i}>
            {t(`kinds.${r.kind}`)}
            {r.caption ? t("caption", { caption: r.caption }) : ""}
          </li>
        ))}
      </ul>
      <p className="text-body text-on-surface-variant">{t("decline")}</p>
    </div>
  );
}
