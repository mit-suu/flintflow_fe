"use client";

import { useTranslations } from "next-intl";
import { tablePreview, type TableRow } from "../review-model";

/** Đầu bảng sau khi đổi: hàng tên cột + hàng cho biết mỗi cột lấy dữ liệu từ đâu, theo cách xếp đang chọn. */
export default function TablePreview({ row, value }: { row: Pick<TableRow, "oldColumns" | "newColumns">; value: string | null }) {
  const t = useTranslations("mode1.templateMigration.review.tables");
  const p = tablePreview(row, value);
  if (p.mode === "other") return <p className="text-caption text-on-surface-muted">{t("otherNote")}</p>;
  const sourceText = (source: string | null) =>
    p.mode === "keep" ? t("keepColumn") : p.mode === "ai" ? t("aiColumn") : source ? t("fromColumn", { column: source }) : t("emptyColumn");
  const cellTone = (source: string | null) =>
    p.mode === "map" && !source ? "bg-review-guess font-semibold text-accent-gold-text" : p.mode === "ai" ? "bg-surface-container-low font-semibold text-primary" : "bg-surface-container-low text-on-surface-variant";
  return (
    <div className="flex flex-col gap-1.5">
      <div role="table" className="grid overflow-x-auto rounded-inner text-caption" style={{ gridTemplateColumns: `repeat(${Math.max(1, p.cells.length)}, minmax(110px, 1fr))` }}>
        <div role="row" className="contents">
          {p.cells.map((c, i) => (
            <span role="columnheader" key={`h${i}`} className="bg-review-table-head px-2.5 py-1.5 font-bold text-on-surface">
              {c.header}
            </span>
          ))}
        </div>
        <div role="row" className="contents">
          {p.cells.map((c, i) => (
            <span role="cell" key={`c${i}`} className={`px-2.5 py-1.5 ${cellTone(c.source)}`}>
              {sourceText(c.source)}
            </span>
          ))}
        </div>
      </div>
      {p.mode === "map" && p.lost.length > 0 && <p className="text-caption text-error">{t("lost", { columns: p.lost.join(", ") })}</p>}
      {p.mode === "keep" && <p className="text-caption text-on-surface-muted">{t("keepNote")}</p>}
      {p.mode === "ai" && <p className="text-caption text-on-surface-muted">{t("aiNote")}</p>}
    </div>
  );
}
