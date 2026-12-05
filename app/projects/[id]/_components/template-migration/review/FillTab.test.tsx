import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { FillRow } from "../review-model";
import FillTab from "./FillTab";
import { fillGroups, NOTHING } from "./fill-groups";

const rows: FillRow[] = [
  { key: "n2", number: "2.3", title: "Đối tượng sử dụng", sectionId: "unmapped", uncertain: true, alternatives: [{ section_id: "fixed:2.1", score: 0.6, matched_title: "Actors" }] },
  { key: "n3", number: "4", title: "Bảo mật", sectionId: "slot:security", uncertain: true, alternatives: [] },
  { key: "n0", number: "1", title: "Giới thiệu", sectionId: "fixed:1", uncertain: false, alternatives: [] },
];

describe("fillGroups", () => {
  it("6 nhóm; phần nhỏ thụt dưới loại cha; Không điền gì ở cuối nhóm Khác; không lặp loại nào", () => {
    const options = [NOTHING, "fixed:I", "fixed:1", "fixed:2.1", "fixed:2.2.1", "fixed:3.1.1", "fixed:5.2", "fixed:5.4", "slot:vision", "slot:analysis_models", "slot:security", "slot:risks", "slot:references"].map((id) => ({ id, label: `9.9 ${id}` }));
    const groups = fillGroups(options, "Không điền gì");
    expect(groups.map((g) => g.key)).toEqual(["overview", "actors", "screens", "quality", "rules", "other"]);
    const actors = groups.find((g) => g.key === "actors")!.kinds;
    expect(actors.map((k) => [k.id, k.parent])).toEqual([["fixed:2.1", null], ["fixed:2.2.1", null], ["slot:analysis_models", "fixed:2.2.1"]]);
    expect(groups.find((g) => g.key === "overview")!.kinds[0].label).toBe("fixed:1");
    const other = groups.find((g) => g.key === "other")!.kinds;
    expect(other.map((k) => k.id)).toEqual(["fixed:I", "slot:references", NOTHING]);
    expect(other.at(-1)!.label).toBe("Không điền gì");
    const ids = groups.flatMap((g) => g.kinds.map((k) => k.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("FillTab", () => {
  it("thẻ chưa chắc có lý do; gợi ý từ BE kèm lý do; chọn ⇒ đúng MappingEdit", () => {
    const onEdit = vi.fn();
    renderWithIntl(<FillTab rows={rows} editable busy={false} onEdit={onEdit} />);
    expect(screen.getByText("Vì: Tên mục giống “Actors”")).toBeInTheDocument();
    expect(screen.getByText("Hệ thống chưa chắc")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("combobox", { name: "Loại nội dung điền vào 2.3 Đối tượng sử dụng" }));
    const list = screen.getByRole("listbox");
    expect(within(list).getByText("Tên mục giống “Actors”")).toBeInTheDocument();
    fireEvent.click(within(list).getByText("Actors"));
    expect(onEdit).toHaveBeenCalledWith([{ key: "n2", section_id: "fixed:2.1" }]);
  });

  it("chọn 2 mục + Duyệt ⇒ gửi lại đúng loại hiện tại", () => {
    const onEdit = vi.fn();
    renderWithIntl(<FillTab rows={rows} editable busy={false} onEdit={onEdit} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn tất cả mục chưa chắc" }));
    fireEvent.click(within(screen.getByRole("toolbar")).getByRole("button", { name: /Duyệt 2 mục/ }));
    expect(onEdit).toHaveBeenCalledWith([
      { key: "n2", section_id: "unmapped" },
      { key: "n3", section_id: "slot:security" },
    ]);
  });

  it("modal: tìm làm mờ loại không khớp, chọn ⇒ PATCH và đóng, Esc đóng", () => {
    const onEdit = vi.fn();
    renderWithIntl(<FillTab rows={rows} editable busy={false} onEdit={onEdit} />);
    const open = () => {
      fireEvent.click(screen.getByRole("combobox", { name: "Loại nội dung điền vào 4 Bảo mật" }));
      fireEvent.click(screen.getByRole("button", { name: "Không đúng? Chọn loại khác…" }));
      return screen.getByRole("dialog", { name: "Mục “4 Bảo mật” điền bằng gì?" });
    };
    let dialog = open();
    expect(within(dialog).getByRole("region", { name: "Tác nhân và use case" })).toBeInTheDocument();
    fireEvent.change(within(dialog).getByRole("searchbox"), { target: { value: "actor" } });
    expect(dialog.querySelector('[data-kind="fixed:2.1"]')!.hasAttribute("data-dim")).toBe(false);
    expect(dialog.querySelector('[data-kind="fixed:1"]')!.hasAttribute("data-dim")).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();

    dialog = open();
    fireEvent.click(dialog.querySelector<HTMLElement>('[data-kind="fixed:2.1"]')!);
    expect(onEdit).toHaveBeenCalledWith([{ key: "n3", section_id: "fixed:2.1" }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("mẫu tổ chức: chỉ xem, không có ô chọn và ô tích", () => {
    renderWithIntl(<FillTab rows={rows} editable={false} busy={false} onEdit={vi.fn()} />);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.getByText(/chỉ xem/)).toBeInTheDocument();
  });
});
