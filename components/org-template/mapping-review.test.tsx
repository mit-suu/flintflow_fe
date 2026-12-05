import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import MappingReview, { useSectionOptions } from "./mapping-review";

const options = [
  { id: "unmapped", label: "Không khớp" },
  { id: "fixed:1", label: "1 Product Overview" },
  { id: "fixed:2.1", label: "2.1 Actors" },
];
const headings = [
  { index: 0, heading_text: "Introduction", section_id: "fixed:1" },
  { index: 1, heading_text: "Người dùng hệ thống", section_id: "unmapped", needs_review: true },
];

/** Ô chọn tự dựng (combobox): bấm nút rồi chọn mục trong danh sách. */
const choose = (label: string, option: string) => {
  fireEvent.click(screen.getByRole("combobox", { name: label }));
  fireEvent.mouseDown(screen.getByRole("option", { name: option }));
};

describe("MappingReview — rà mapping heading → section", () => {
  it("mục Cần xem lên đầu, đổi section báo đúng vị trí heading", () => {
    const onChange = vi.fn();
    renderWithIntl(<MappingReview headings={headings} sectionOptions={options} onChange={onChange} />);
    const rows = screen.getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("Người dùng hệ thống");
    expect(rows[0]).toHaveTextContent("Cần xem");
    choose("Người dùng hệ thống", options.find((o) => o.id === "fixed:2.1")!.label);
    expect(onChange).toHaveBeenCalledWith(1, "fixed:2.1");
  });

  it("lọc chỉ mục cần xem", () => {
    renderWithIntl(<MappingReview headings={headings} sectionOptions={options} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /Chỉ hiện mục cần xem \(1\)/ }));
    expect(screen.queryByText("Introduction")).not.toBeInTheDocument();
    expect(screen.getByText("Người dùng hệ thống")).toBeInTheDocument();
  });

  it("dòng chọn sẵn slot của mẫu khách hiện tên mục, không hiện mã slot", () => {
    const Harness = () => (
      <MappingReview headings={[{ index: 0, heading_text: "5.1 Business Rules", section_id: "slot:business_rules" }]} sectionOptions={useSectionOptions()} onChange={() => {}} />
    );
    renderWithIntl(<Harness />);
    const select = screen.getByRole("combobox", { name: "5.1 Business Rules" });
    expect(select).toHaveTextContent("Quy tắc nghiệp vụ");
    expect(select).not.toHaveTextContent("slot:business_rules");
  });
});
