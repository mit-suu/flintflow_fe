/**
 * Danh mục hình / bảng (Table of Figures, Table of Tables…) của mẫu tải lên: không có nội dung để soạn — bản Word xuất
 * ra tự dựng lại danh mục (link tới chú thích + số trang) ngay dưới tiêu đề này. Màn hình không hiện các mục này, như
 * Record of Changes; dữ liệu giữ nguyên vì bản xuất cần đúng tiêu đề. Cùng bộ tiêu đề với BE
 * `src/shared/utils/figure-table-lists.ts`.
 */
const LIST_TITLES = new Set([
  "table of figures",
  "list of figures",
  "list of illustrations",
  "danh mục hình",
  "danh mục hình ảnh",
  "danh sách hình",
  "table of tables",
  "list of tables",
  "danh mục bảng",
  "danh mục bảng biểu",
  "danh sách bảng",
]);

const normalizeHeadingTitle = (text: string): string =>
  text
    .trim()
    .replace(/^[\dIVXivx]+(\.[\dIVXivx]+)*\.?\s+/, "")
    .replace(/\s+/g, " ")
    .normalize("NFC")
    .toLowerCase();

export const isFigureTableListHeading = (heading: string): boolean => LIST_TITLES.has(normalizeHeadingTitle(heading));
