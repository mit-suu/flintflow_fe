import { describe, expect, it } from "vitest";
import type { CrLocation } from "@/types/change-request";
import { visibleLines } from "./ConflictCompare";
import { changeSummary, isDeletedConflict } from "./ConflictClusters";

/** Translator giả: trả `key` kèm tham số để kiểm nhánh nào được chọn. */
const t = ((key: string, values?: Record<string, unknown>) => (values ? `${key}:${JSON.stringify(values)}` : key)) as unknown as Parameters<typeof changeSummary>[1];

const loc = (over: Partial<CrLocation> & { conflict: NonNullable<CrLocation["conflict"]> }): CrLocation =>
  ({ location_id: "L1", path: "nfrs[id=NFR-01]", found_by: ["graph"], current_text: "{}", ...over }) as CrLocation;

const conflict = (at: string, current: string) => ({ at_proposal: at, current, proposal: at, changed_by: "Minh", changed_at: null, proposed_at: null });

describe("visibleLines - gom dòng giống nhau ở cả ba bản", () => {
  it("không dòng nào khác ⇒ hiện hết", () => {
    expect(visibleLines([false, false])).toEqual([{ index: 0 }, { index: 1 }]);
  });

  it("giữ dòng khác + 1 dòng quanh nó, phần còn lại thành khoảng trống", () => {
    expect(visibleLines([false, false, false, true, false, false])).toEqual([{ gap: 2 }, { index: 2 }, { index: 3 }, { index: 4 }, { gap: 1 }]);
  });
});

describe("changeSummary - một dòng tóm tắt người kia đã đổi gì", () => {
  it("phần tử không còn ⇒ đã bị xoá (ô thêm mới không tính)", () => {
    const gone = loc({ current_text: "", conflict: conflict("A", "") });
    expect(isDeletedConflict(gone)).toBe(true);
    expect(changeSummary(gone, t)).toBe("sumDeleted");
    expect(isDeletedConflict({ ...gone, path: "nfrs[]" })).toBe(false);
  });

  it("vị trí hình gốc ⇒ đổi hình", () => {
    expect(changeSummary(loc({ found_by: ["diagram"], conflict: conflict("[hình]", "[hình vẽ lại từ dữ liệu]") }), t)).toBe("sumFigure");
  });

  it("dòng 'Nhãn: giá trị' đổi ⇒ nêu nhãn; chữ thường đổi ⇒ đổi nội dung", () => {
    expect(changeSummary(loc({ conflict: conflict("UC04\nActor: A01", "UC04\nActor: A01, A02") }), t)).toBe('sumFields:{"fields":"Actor"}');
    expect(changeSummary(loc({ conflict: conflict("Ngưỡng 2 giây", "Ngưỡng 3 giây") }), t)).toBe("sumText");
  });
});
