import { describe, expect, it } from "vitest";
import { personLabel } from "./person-label";

describe("personLabel", () => {
  it("tên kèm email để phân biệt người trùng tên", () => {
    expect(personLabel("Lan", "lan@acme.vn")).toBe("Lan (lan@acme.vn)");
  });

  it("thiếu tên ⇒ email; tên trùng email ⇒ chỉ một lần", () => {
    expect(personLabel(null, "lan@acme.vn")).toBe("lan@acme.vn");
    expect(personLabel("lan@acme.vn", "lan@acme.vn")).toBe("lan@acme.vn");
  });

  it("không có tài khoản ⇒ chữ dự phòng, rỗng ⇒ null", () => {
    expect(personLabel(null, null, "Khách hàng A")).toBe("Khách hàng A");
    expect(personLabel(" ", undefined)).toBeNull();
  });
});
