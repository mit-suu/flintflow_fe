import { beforeEach, describe, expect, it } from "vitest";
import { setAppliedNotice, takeAppliedNotice } from "./applied-notice";

beforeEach(() => sessionStorage.clear());

describe("applied-notice", () => {
  it("đọc một lần rồi xoá, tách theo dự án", () => {
    setAppliedNotice("p1", "Đã chuyển");
    expect(takeAppliedNotice("p2")).toBeNull();
    expect(takeAppliedNotice("p1")).toBe("Đã chuyển");
    expect(takeAppliedNotice("p1")).toBeNull();
  });
});
