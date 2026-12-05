import { useTranslations } from "next-intl";
import type { GateTable as GateTableData } from "@/types/pipeline";
import DisclosureChevron, { SUMMARY_RESET_CLASS } from "@/components/ui/disclosure-chevron";

/** Bảng thu gọn dưới tin gate (MoSCoW, ma trận quyền…): mở khi bấm, ô phân tách bằng khoảng trắng và nền fill, không kẻ viền. */
/** `defaultOpen`: bảng là nội dung cần soát (S-1.1 song ngữ) nên mở sẵn thay vì thu gọn. */
export default function GateTable({ table, defaultOpen = false }: { table: GateTableData; defaultOpen?: boolean }) {
  const t = useTranslations("workspace.gate");
  if (table.rows.length === 0) return null;
  return (
    <details open={defaultOpen || undefined} className="group bg-surface-container-low rounded-card px-3.5 py-2.5">
      <summary className={`${SUMMARY_RESET_CLASS} flex items-center gap-1 text-body font-semibold text-on-surface cursor-pointer focus-visible:outline-2 focus-visible:outline-primary`}>
        <DisclosureChevron />
        {t("tableSummary", { title: table.title_vi, count: table.rows.length + table.truncated })}
      </summary>
      <div className="ff-scroll overflow-x-auto mt-2">
        <table className="w-full border-separate border-spacing-0.5 text-body">
          <thead>
            <tr>
              {table.columns.map((column) => (
                <th key={column} className="bg-surface-container px-2 py-1 text-left font-semibold rounded-inner">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j} className="bg-surface-container-lowest px-2 py-1 align-top rounded-inner whitespace-pre-wrap break-words">
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.truncated > 0 && <p className="text-body text-on-surface-muted mt-1.5">{t("tableTruncated", { count: table.truncated })}</p>}
    </details>
  );
}
