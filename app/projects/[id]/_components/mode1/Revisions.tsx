"use client";

import type { DocBlock } from "@/types/import";

/** Track Changes do CR ghi (bản draft): đoạn xoá gạch đỏ, đoạn chèn gạch chân xanh, kèm tác giả (CR id). */
export const Revisions = ({ revisions }: { revisions: NonNullable<DocBlock["revisions"]> }) => (
  <div className="mt-1 flex flex-col gap-0.5 text-body" aria-label="Track Changes">
    {revisions.map((r, i) => (
      <div key={`${r.kind}-${i}`} className="flex items-start gap-2">
        <span className="text-caption font-bold text-on-surface-variant shrink-0 w-[58px]">{r.author}</span>
        {r.kind === "del" ? (
          <del className="text-error bg-error-container px-1 rounded">{r.text}</del>
        ) : (
          <ins className="text-success bg-success-soft px-1 rounded underline">{r.text}</ins>
        )}
      </div>
    ))}
  </div>
);
