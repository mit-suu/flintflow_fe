import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "@/lib/api/client";
import { renderWithIntl } from "@/test/intl";
import { openCrsOf, type OpenCrConflict } from "../../hooks/useTemplateMigration";
import OpenCrNotice from "./OpenCrNotice";

describe("openCrsOf (FLF-527)", () => {
  it("đọc CR + heading mục bị chạm từ meta.open_crs, bỏ mục không có tên và CR thiếu mã", () => {
    const err = new ApiClientError(409, "TEMPLATE_MIGRATION_OPEN_CR", "x", {
      open_crs: [
        {
          cr_id: "CR-003",
          title: "CM-001: 3.8.2 Submit Student Request",
          status: "manual_fix",
          sections: [
            { section_id: "fixed:3.1.1", heading: "3.1.1 Screens Flow" },
            { section_id: "fixed:9.9", heading: "" },
          ],
        },
        { title: "không mã" },
      ],
    });
    expect(openCrsOf(err)).toEqual([{ crId: "CR-003", title: "CM-001: 3.8.2 Submit Student Request", sections: ["3.1.1 Screens Flow"] }]);
    expect(openCrsOf(new ApiClientError(409, "TEMPLATE_MIGRATION_OPEN_CR", "x"))).toEqual([]);
  });
});

describe("OpenCrNotice (FLF-527)", () => {
  it("không có CR ⇒ không hiện gì", () => {
    const { container } = renderWithIntl(<OpenCrNotice projectId="p1" items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("nêu từng CR có link mở CR + tên mục bị chạm, không hiện mã mục máy; quá 8 CR gộp thành và N change request khác", () => {
    const cr = (n: number): OpenCrConflict => ({ crId: `CR-${String(n).padStart(3, "0")}`, title: `CR số ${n}`, sections: n === 1 ? ["3.1.1 Screens Flow", "2.2.2 Use Case Descriptions"] : [] });
    renderWithIntl(<OpenCrNotice projectId="p1" items={Array.from({ length: 10 }, (_, i) => cr(i + 1))} />);
    expect(screen.getByRole("alert")).toHaveTextContent("change request đang mở");
    expect(screen.getByRole("link", { name: "CR-001" })).toHaveAttribute("href", "/projects/p1?panel=cr&cr=CR-001");
    expect(screen.getByText("Mục: 3.1.1 Screens Flow, 2.2.2 Use Case Descriptions")).toBeInTheDocument();
    expect(screen.queryByText(/fixed:/)).toBeNull();
    expect(screen.queryByRole("link", { name: "CR-009" })).toBeNull();
    expect(screen.getByText("và 2 change request khác")).toBeInTheDocument();
  });
});
