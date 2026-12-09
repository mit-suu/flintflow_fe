import { describe, expect, it } from "vitest";
import { isFigureTableListHeading } from "./figure-table-lists";

describe("isFigureTableListHeading", () => {
  it("nhận tiêu đề danh mục hình / bảng (có số mục, hoa thường, tiếng Việt)", () => {
    for (const h of ["Table of Figures", "TABLE OF TABLES", "2. List of Figures", "Danh mục hình", "Danh mục bảng biểu", "  List  of tables "])
      expect(isFigureTableListHeading(h)).toBe(true);
  });
  it("không nhận mục thường", () => {
    for (const h of ["Table of Contents", "Record of Changes", "Figures", "3.1 Data Tables", ""]) expect(isFigureTableListHeading(h)).toBe(false);
  });
});
