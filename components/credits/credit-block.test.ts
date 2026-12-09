import { describe, it, expect, vi } from "vitest";
import { onCreditBlock, reportCreditBlock, toCreditBlock } from "@/lib/credit-block";
import { creditReturnQuery, safeNeed, safeReturnTo } from "./safe-return-to";

describe("toCreditBlock", () => {
  it("chuẩn hoá ba mã hết credit; mã khác ⇒ null", () => {
    expect(toCreditBlock({ code: "INSUFFICIENT_CREDIT", meta: { cost: 12, available: 3 } }, true)).toEqual({ cost: 12, available: 3, resumable: true });
    expect(toCreditBlock({ code: "INSUFFICIENT_CREDITS", meta: { required: 40, available: 5 } })).toEqual({ cost: 40, available: 5, resumable: false });
    expect(toCreditBlock({ code: "EXTRACTION_INSUFFICIENT_CREDIT" })).toEqual({ cost: null, available: null, resumable: true });
    expect(toCreditBlock({ code: "AI_PROVIDER_ERROR", meta: { cost: 1 } })).toBeNull();
    expect(toCreditBlock(null)).toBeNull();
  });

  it("báo tới hộp đang nghe; huỷ nghe thì thôi", () => {
    const listener = vi.fn();
    const off = onCreditBlock(listener);
    reportCreditBlock({ cost: 1, available: 0, resumable: false });
    off();
    reportCreditBlock({ cost: 2, available: 0, resumable: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("safeReturnTo / safeNeed", () => {
  it("chỉ nhận đường dẫn tới dự án trong app", () => {
    expect(safeReturnTo("/projects/abc123")).toBe("/projects/abc123");
    expect(safeReturnTo("/projects/abc123?tab=doc")).toBe("/projects/abc123?tab=doc");
    for (const bad of ["//evil.com", "https://evil.com/projects/x", "/home/billing", "/projects/x\\y", "/projects%2f..", "", null]) expect(safeReturnTo(bad)).toBeNull();
  });

  it("need là số nguyên 1..100000", () => {
    expect(safeNeed("250")).toBe(250);
    for (const bad of ["0", "-5", "1.5", "abc", "100001", null]) expect(safeNeed(bad)).toBeNull();
    expect(creditReturnQuery(250, "/projects/p1")).toBe("need=250&returnTo=%2Fprojects%2Fp1");
    expect(creditReturnQuery(null, null)).toBe("");
  });
});
