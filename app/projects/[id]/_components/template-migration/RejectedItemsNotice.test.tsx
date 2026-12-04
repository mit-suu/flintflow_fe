import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "@/lib/api/client";
import { renderWithIntl } from "@/test/intl";
import { rejectedItemsOf, type RejectedItem } from "../../hooks/useTemplateMigration";
import RejectedItemsNotice from "./RejectedItemsNotice";

const item = (over: Partial<RejectedItem>): RejectedItem => ({ group: "entities", elementId: "E04", elementName: "Course", field: "relation_verbs", ...over });

describe("rejectedItemsOf (FLF-526)", () => {
  it("gộp vi phạm trùng phần tử + field; BE cũ không có target ⇒ một dòng không rõ vị trí", () => {
    const err = new ApiClientError(409, "TEMPLATE_MIGRATION_SPINE_REJECTED", "x", {
      violations: [
        { rule: "schema_invalid", path: "entities.3.relation_verbs.E06", message: "m", target: { group: "entities", element_id: "E04", element_name: "Course", field: "relation_verbs" } },
        { rule: "schema_invalid", path: "entities.3.relation_verbs.E07", message: "m", target: { group: "entities", element_id: "E04", element_name: "Course", field: "relation_verbs" } },
        { rule: "schema_invalid", path: "x", message: "m" },
      ],
    });
    expect(rejectedItemsOf(err)).toEqual([item({}), { group: null, elementId: null, elementName: null, field: null }]);
    expect(rejectedItemsOf(new ApiClientError(409, "TEMPLATE_MIGRATION_SPINE_REJECTED", "x"))).toEqual([]);
  });
});

describe("RejectedItemsNotice (FLF-526)", () => {
  it("không có mục ⇒ không hiện gì", () => {
    const { container } = renderWithIntl(<RejectedItemsNotice items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("nêu phần tử theo tên + nhãn field, không hiện mã field máy; quá 8 dòng gộp thành và N mục khác", () => {
    const many = Array.from({ length: 10 }, (_, i) => item({ elementId: `E${i + 10}`, elementName: `Entity ${i}` }));
    renderWithIntl(<RejectedItemsNotice items={[item({}), item({ elementId: "E05", elementName: null, field: "some_code" }), ...many]} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Các mục sau không ghi được vào tài liệu theo mẫu mới:");
    expect(screen.getByText("Thực thể dữ liệu E04 (Course) — Động từ quan hệ")).toBeInTheDocument();
    expect(screen.getByText("Thực thể dữ liệu E05")).toBeInTheDocument();
    expect(screen.queryByText(/some_code|relation_verbs/)).toBeNull();
    expect(screen.getByText("và 4 mục khác")).toBeInTheDocument();
  });
});
