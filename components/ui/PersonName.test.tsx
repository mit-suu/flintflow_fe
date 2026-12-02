import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import PersonName from "./PersonName";

describe("PersonName", () => {
  it("hiện tên và email, tooltip đủ cả hai", () => {
    render(<PersonName name="Lan" email="lan@acme.vn" />);
    expect(screen.getByText("Lan")).toBeInTheDocument();
    expect(screen.getByText("lan@acme.vn")).toBeInTheDocument();
    expect(screen.getByTitle("Lan (lan@acme.vn)")).toBeInTheDocument();
  });

  it("không có tài khoản ⇒ chữ dự phòng, không có gì ⇒ không render", () => {
    const { container, rerender } = render(<PersonName fallback="Khách hàng A" />);
    expect(screen.getByText("Khách hàng A")).toBeInTheDocument();
    rerender(<PersonName />);
    expect(container).toBeEmptyDOMElement();
  });
});
