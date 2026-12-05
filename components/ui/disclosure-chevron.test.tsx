import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import DisclosureChevron, { SUMMARY_RESET_CLASS } from "./disclosure-chevron";

describe("DisclosureChevron", () => {
  it("nút tự quản: xoay 90° khi mở, không xoay khi đóng; ẩn khỏi trình đọc màn hình", () => {
    const { container, rerender } = render(<DisclosureChevron open={false} />);
    const icon = container.firstElementChild!;
    expect(icon).toHaveAttribute("aria-hidden");
    expect(icon.className).not.toContain("rotate-90");
    rerender(<DisclosureChevron open />);
    expect(container.firstElementChild!.className).toContain("rotate-90");
  });

  it("trong <summary>: xoay theo group-open, marker mặc định bị tắt", () => {
    const { container } = render(
      <details className="group">
        <summary className={SUMMARY_RESET_CLASS}>
          <DisclosureChevron />
          Mở
        </summary>
      </details>
    );
    expect(container.querySelector("summary span")!.className).toContain("group-open:rotate-90");
    expect(SUMMARY_RESET_CLASS).toContain("list-none");
  });
});
