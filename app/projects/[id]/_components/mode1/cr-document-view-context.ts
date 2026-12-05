"use client";

import { createContext, useContext } from "react";

/**
 * FLF-495: khung chat nhờ pane tài liệu hiện đề xuất của CR. `locationId` = cuộn tới vị trí đó; `null` = chỉ bật chế độ xem.
 * Không có Provider (chat dùng ngoài workspace, test) ⇒ `null` và các nút "Xem trên tài liệu" tự ẩn.
 */
export type ViewOnDocument = (locationId: string | null) => void;

export const CrDocumentViewContext = createContext<ViewOnDocument | null>(null);

export const useViewOnDocument = (): ViewOnDocument | null => useContext(CrDocumentViewContext);

/** Rê chuột lên một đề xuất trong khung chat ⇒ viền tím hiện lại ở chỗ đó trên tài liệu (`null` = rời chuột). */
export type HoverOnDocument = (locationId: string | null) => void;

export const CrDocumentHoverContext = createContext<HoverOnDocument | null>(null);

export const useHoverOnDocument = (): HoverOnDocument | null => useContext(CrDocumentHoverContext);

/**
 * Hình gốc AI giữ nguyên (không có đề xuất để tô) ⇒ bấm tên hình trong khung chat cuộn tài liệu thường tới đúng hình đó.
 * `captions` = chú thích các hình của vị trí; không khớp hình nào thì cuộn tới mục chứa nó.
 */
export type ShowFigureOnDocument = (sectionId: string, captions: readonly string[]) => void;

export const CrDocumentFigureContext = createContext<ShowFigureOnDocument | null>(null);

export const useShowFigureOnDocument = (): ShowFigureOnDocument | null => useContext(CrDocumentFigureContext);
