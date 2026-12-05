"use client";

import { fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import { describe, expect, it, vi } from "vitest";
import DiffPreviewModal from "./DiffPreviewModal";
import type { PreviewResult } from "@/types/pipeline";
import type { Spine } from "@/types/spine";

const basePreview: PreviewResult = {
  ok: true,
  txn: "preview-1",
  base_version: 4,
  ops: [{ op: "set", path: "actors[id=A03].name", value: "Administrator" }],
  changes: [{ op: "set", path: "actors[id=A03].name", before: "Admin", value: "Administrator", reason: "typo" }],
  violations: [],
  referrers: [],
  preview_id: "pv1",
};

describe("DiffPreviewModal", () => {
  it("hiện bảng phần thay đổi (tên, không phải path) / trước / sau từ preview.changes", () => {
    renderWithIntl(<DiffPreviewModal preview={basePreview} onCancel={vi.fn()} onConfirm={vi.fn()} />);

    // FLF-411 #23: câu theo tên phần tử, không mã nội bộ / path
    expect(screen.getByRole("cell", { name: "Sửa tên của một tác nhân" })).toBeInTheDocument();
    expect(screen.queryByText(/A03/)).not.toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Phần thay đổi" })).toBeInTheDocument();
    expect(screen.getByText("Admin")).toBeInTheDocument();
    expect(screen.getByText("Administrator")).toBeInTheDocument();
  });

  it("FLF-493: removed_items ⇒ khối đỏ nêu mục bị xoá, nút xác nhận đổi nhãn nhưng vẫn bấm được", () => {
    const onConfirm = vi.fn();
    renderWithIntl(
      <DiffPreviewModal
        preview={{ ...basePreview, removed_items: [{ path: "business_rules[id=BR45]", label: "Doctor may edit treatment notes only within 24 hours" }] }}
        onCancel={vi.fn()}
        onConfirm={onConfirm}
      />
    );
    const box = screen.getByTestId("diff-removed-items");
    expect(box).toHaveTextContent("Lượt viết lại này sẽ xoá 1 mục:");
    expect(box).toHaveTextContent("Doctor may edit treatment notes only within 24 hours");
    expect(screen.queryByRole("button", { name: "Xác nhận" })).not.toBeInTheDocument();
    const confirm = screen.getByRole("button", { name: "Vẫn cập nhật (xoá 1 mục)" });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalled();
  });

  it("FLF-493: không có removed_items ⇒ không có khối đỏ, nút xác nhận như cũ", () => {
    renderWithIntl(<DiffPreviewModal preview={basePreview} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.queryByTestId("diff-removed-items")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xác nhận" })).toBeInTheDocument();
  });

  it("FLF-294: sau baseline phải có người yêu cầu + nguồn + lý do mới bấm được; onConfirm nhận change request", () => {
    const onConfirm = vi.fn();
    renderWithIntl(<DiffPreviewModal preview={{ ...basePreview, branch: "post_baseline" }} onCancel={vi.fn()} onConfirm={onConfirm} />);
    const confirm = screen.getByRole("button", { name: "Xác nhận" });

    fireEvent.change(screen.getByLabelText("Lý do thay đổi"), { target: { value: "Khách đổi tên vai trò" } });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Người yêu cầu"), { target: { value: "Chị Lan" } });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole("combobox", { name: "Nguồn" }));
    fireEvent.mouseDown(screen.getByRole("option", { name: "Biên bản họp" }));
    fireEvent.change(screen.getByLabelText("Tham chiếu nguồn (tuỳ chọn)"), { target: { value: "Biên bản 15/10" } });
    expect(confirm).toBeEnabled();

    fireEvent.click(confirm);
    expect(onConfirm).toHaveBeenCalledWith("Khách đổi tên vai trò", {
      requester: "Chị Lan",
      source: { kind: "meeting_minutes", ref: "Biên bản 15/10" },
    });
  });

  it("FLF-294: trước baseline không hỏi change request, onConfirm không kèm gì", () => {
    const onConfirm = vi.fn();
    renderWithIntl(<DiffPreviewModal preview={{ ...basePreview, branch: "dependent" }} onCancel={vi.fn()} onConfirm={onConfirm} />);

    expect(screen.queryByLabelText("Người yêu cầu")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận" }));
    expect(onConfirm).toHaveBeenCalledWith(undefined, undefined);
  });

  it("có violations thì hiện danh sách vi phạm và khoá nút Xác nhận", () => {
    const preview: PreviewResult = {
      ...basePreview,
      violations: [{ rule: "invariant_3_dead_reference", message: "Tham chiếu chết", path: "screens[id=S14].feature_id" }],
    };
    renderWithIntl(<DiffPreviewModal preview={preview} onCancel={vi.fn()} onConfirm={vi.fn()} />);

    // mã luật lạ ⇒ không in; path ⇒ tên phần tử
    expect(screen.queryByText(/invariant_3_dead_reference/)).not.toBeInTheDocument();
    expect(screen.getByText("Tham chiếu chết", { exact: false })).toBeInTheDocument();
    expect(screen.getByText(/Màn hình S14 - Tính năng/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Xác nhận" })).toBeDisabled();
  });

  it("không có preview_id thì khoá nút Xác nhận", () => {
    renderWithIntl(<DiffPreviewModal preview={{ ...basePreview, preview_id: undefined }} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Xác nhận" })).toBeDisabled();
  });

  it("preview hợp lệ (ok, không vi phạm, có preview_id) thì bấm Xác nhận gọi onConfirm", () => {
    const onConfirm = vi.fn();
    renderWithIntl(<DiffPreviewModal preview={basePreview} onCancel={vi.fn()} onConfirm={onConfirm} />);

    const confirmBtn = screen.getByRole("button", { name: "Xác nhận" });
    expect(confirmBtn).not.toBeDisabled();
    fireEvent.click(confirmBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("bấm Huỷ gọi onCancel", () => {
    const onCancel = vi.fn();
    renderWithIntl(<DiffPreviewModal preview={basePreview} onCancel={onCancel} onConfirm={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("hiện phạm vi ảnh hưởng: section / diagram / referrers", () => {
    const preview: PreviewResult = {
      ...basePreview,
      impact: {
        fields: ["actors[id=A03].name"],
        sections: [{ id: "fixed:2.1", relation: "owner" }],
        diagrams: ["D01"],
        referrers: [{ path: "use_cases[id=UC01].actor_ids", id: "A03" }],
      },
    };
    renderWithIntl(<DiffPreviewModal preview={preview} onCancel={vi.fn()} onConfirm={vi.fn()} />);

    expect(screen.getByText("2.1 Actors", { exact: false })).toBeInTheDocument();
    expect(screen.getByText("Sơ đồ sẽ vẽ lại: 1")).toBeInTheDocument();
    expect(screen.getByText(/Đang được nhắc tới ở: Use case “UC01”/)).toBeInTheDocument();
    expect(screen.queryByText(/fixed:|\[id=/)).not.toBeInTheDocument();
  });

  it("FLF-480: nơi tham chiếu trong sổ sách nội bộ (progress, cờ) và tên trường thô không lộ ra", () => {
    const preview: PreviewResult = {
      ...basePreview,
      changes: [{ op: "set", path: "entities[id=E01].feature_ids", before: ["F1"], value: [], reason: null }],
      impact: {
        fields: [],
        sections: [],
        diagrams: [],
        referrers: [
          { path: "progress.screen_queue[=S18]", id: "S18" },
          { path: "flags[id=FL1].target", id: "FL1" },
        ],
      },
    };
    renderWithIntl(<DiffPreviewModal preview={preview} onCancel={vi.fn()} onConfirm={vi.fn()} />);

    expect(screen.queryByText(/progress|screen_queue|feature_ids|flags/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Đang được nhắc tới/)).not.toBeInTheDocument();
  });

  it("FLF-411 #23 #24: xoá phần tử theo tên, giá trị chỉ phần đọc được, tham chiếu theo tên, tóm tắt từ thay đổi", () => {
    const spine = {
      actors: [{ id: "A04", name: "Patron", kind: "human" }, { id: "A02", name: "Menu Manager", kind: "human" }],
      use_cases: [{ id: "UC-06", name: "Order a Meal" }],
      entities: [{ id: "E01", name: "User" }],
    } as unknown as Spine;
    const preview: PreviewResult = {
      ...basePreview,
      changes: [
        { op: "set", path: "project.system_name", before: "Cafeteria Ordering System", value: "ShuttleBook", reason: null },
        { op: "remove", path: "actors[id=A04]", before: { id: "A04", name: "Patron", kind: "human", description: "", flows_in: ["payroll deduction"] }, value: { _absent: true }, reason: null },
        { op: "remove", path: "actors[id=A02]", before: { id: "A02", name: "Menu Manager", kind: "human", flows_out: ["menu"] }, value: { _absent: true }, reason: null },
        { op: "remove", path: "entities[id=E01]", before: { id: "E01", relation_optional: null, attributes: [] }, value: { _absent: true }, reason: null },
        { op: "set", path: "actors[id=A02].kind", before: "human", value: "system", reason: null },
      ],
      impact: { fields: [], sections: [{ id: "fixed:2.1", relation: "owner" }], diagrams: [], referrers: [{ path: "use_cases[id=UC-06].actor_ids", id: "A04" }, { path: "use_cases[id=UC-06].actor_ids", id: "A02" }] },
    };
    renderWithIntl(<DiffPreviewModal preview={preview} spine={spine} onCancel={vi.fn()} onConfirm={vi.fn()} />);

    expect(screen.getByText("Đổi tên hệ thống")).toBeInTheDocument();
    expect(screen.getByText("Xoá tác nhân “Patron”")).toBeInTheDocument();
    expect(screen.getByText("Xoá thực thể dữ liệu “User”")).toBeInTheDocument();
    expect(screen.getByText("Sửa loại của tác nhân “Menu Manager”")).toBeInTheDocument();
    expect(screen.getByText("Người dùng")).toBeInTheDocument();
    expect(screen.getByText("Hệ thống ngoài")).toBeInTheDocument();
    expect(screen.getByText(/Đang được nhắc tới ở: Use case “Order a Meal”$/)).toBeInTheDocument();
    expect(screen.getByTestId("diff-summary")).toHaveTextContent(
      "Xoá 2 tác nhân: Patron, Menu Manager; Xoá 1 thực thể dữ liệu: User; Đổi tên hệ thống; Sửa loại của tác nhân “Menu Manager”"
    );
    const dialogText = document.body.textContent ?? "";
    for (const raw of ["A04", "A02", "E01", "flows_in", "flows_out", "relation_optional", "Loại: human", "Mã:"]) expect(dialogText).not.toContain(raw);
  });

  it("không có thay đổi nào thì hiện thông báo trống", () => {
    renderWithIntl(<DiffPreviewModal preview={{ ...basePreview, changes: [] }} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByText("Không có thay đổi nào.")).toBeInTheDocument();
  });

  it("FLF-480 (B11): ẩn collection nội bộ (flags, steps…) khỏi bảng, tóm tắt số cảnh báo gỡ", () => {
    const preview: PreviewResult = {
      ...basePreview,
      changes: [
        { op: "set", path: "actors[id=A03].name", before: "Admin", value: "Administrator", reason: "typo" },
        { op: "remove", path: "flags[id=FL021]", before: { id: "FL021", status: "open" }, value: { _absent: true }, reason: null },
        { op: "set", path: "steps[id=S-5.1@SCR-09].status", before: "pending", value: "done", reason: null },
      ],
    };
    renderWithIntl(<DiffPreviewModal preview={preview} onCancel={vi.fn()} onConfirm={vi.fn()} />);

    const dialogText = document.body.textContent ?? "";
    expect(dialogText).not.toContain("[id=");
    expect(dialogText).not.toContain("FL021");
    expect(dialogText).not.toContain("S-5.1@SCR-09");
    expect(screen.getByTestId("diff-flags-removed")).toHaveTextContent("Gỡ 1 cảnh báo liên quan.");
    // thay đổi còn lại vẫn hiện bình thường
    expect(screen.getByRole("cell", { name: "Sửa tên của một tác nhân" })).toBeInTheDocument();
  });
});

describe("DiffPreviewModal - FLF-177", () => {
  it("BUG-27: diff rỗng thì KHÔNG có nút Xác nhận", () => {
    const empty: PreviewResult = { ...basePreview, ops: [], changes: [] };
    renderWithIntl(<DiffPreviewModal preview={empty} onCancel={vi.fn()} onConfirm={vi.fn()} />);

    expect(screen.getByText("Không có thay đổi nào.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Xác nhận/ })).not.toBeInTheDocument();
  });

  it("BUG-16: hoà giải không có gì cần đổi vẫn xác nhận được để gỡ cờ", () => {
    const onConfirm = vi.fn();
    const noChange: PreviewResult = { ...basePreview, ops: [], changes: [], no_change: true, notes: "2 section vẫn đúng nội dung" };
    renderWithIntl(<DiffPreviewModal preview={noChange} onCancel={vi.fn()} onConfirm={onConfirm} />);

    expect(screen.getByText("2 section vẫn đúng nội dung")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận không đổi" }));
    expect(onConfirm).toHaveBeenCalled();
  });

  describe("FLF-297 - thêm use case", () => {
    const spine = {
      actors: [{ id: "A01", name: "Lecturer", kind: "human", description: "" }],
      functions: [{ id: "F01", name: "Take Attendance" }],
    } as unknown as Spine;
    const addUc = (value: Record<string, unknown>): PreviewResult => ({
      ...basePreview,
      changes: [{ op: "add", path: "use_cases[]", before: null, value, reason: null }],
    });

    it("hiện tên tác nhân thay vì mã; chưa gắn chức năng ⇒ cảnh báo, vẫn cho áp dụng", () => {
      renderWithIntl(
        <DiffPreviewModal
          preview={addUc({ id: "UC27", name: "Send Absence Warning", actor_ids: ["A01"], function_ids: [] })}
          spine={spine}
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
        />
      );
      expect(screen.getByText(/Send Absence Warning; Tác nhân: Lecturer/)).toBeInTheDocument();
      expect(screen.getByText("Thêm use case “Send Absence Warning”")).toBeInTheDocument();
      expect(screen.queryByText(/Tác nhân: A01/)).not.toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("“Send Absence Warning” chưa gắn chức năng nào");
      expect(screen.getByRole("button", { name: "Xác nhận" })).toBeEnabled();
    });

    it("đã gắn chức năng ⇒ không cảnh báo, chức năng hiện tên; mã lạ giữ nguyên", () => {
      renderWithIntl(
        <DiffPreviewModal
          preview={addUc({ name: "Send Absence Warning", actor_ids: ["A09"], function_ids: ["F01"] })}
          spine={spine}
          onCancel={vi.fn()}
          onConfirm={vi.fn()}
        />
      );
      expect(screen.getByText(/Tác nhân: A09; Chức năng liên quan: Take Attendance/)).toBeInTheDocument();
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("sửa field tham chiếu: trước / sau đều hiện tên", () => {
      const preview: PreviewResult = {
        ...basePreview,
        changes: [{ op: "set", path: "use_cases[id=UC27].function_ids", before: ["F01"], value: [], reason: null }],
      };
      renderWithIntl(<DiffPreviewModal preview={preview} spine={spine} onCancel={vi.fn()} onConfirm={vi.fn()} />);
      expect(screen.getByText("Take Attendance")).toBeInTheDocument();
      expect(screen.getByRole("alert")).toHaveTextContent("“UC27” chưa gắn chức năng nào");
    });
  });
});

describe("P06 (BarberGo #23) - hộp xem trước có ngữ nghĩa hộp thoại", () => {
  it("role=dialog có tên theo tiêu đề; Escape ⇒ onCancel", () => {
    const onCancel = vi.fn();
    renderWithIntl(<DiffPreviewModal preview={basePreview} onCancel={onCancel} onConfirm={vi.fn()} />);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(dialog.getAttribute("aria-labelledby")).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(onCancel).toHaveBeenCalled();
  });
});

describe("DiffPreviewModal FLF-486 A2", () => {
  it("câu thêm cuối đoạn dài: ô Sau tô câu mới, hai ô khác nhau", () => {
    const A = Array.from({ length: 30 }, (_, i) => `tu${i}`).join(" ");
    const preview: PreviewResult = {
      ...basePreview,
      changes: [{ op: "set", path: "project.vision", before: A, value: `${A} Phiên bản 1.0 gồm 15 use case.`, reason: "" }],
    };
    const { container } = renderWithIntl(<DiffPreviewModal preview={preview} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    const ins = Array.from(container.querySelectorAll("ins")).map((e) => e.textContent).join(" ");
    expect(ins).toContain("Phiên bản 1.0 gồm 15 use case.");
    const cells = container.querySelectorAll("tbody td");
    expect(cells[1].textContent).not.toBe(cells[2].textContent);
  });

  it("FLF-486: mục thêm mới ghi (chưa có) ở cột Trước, mục bị xoá vẫn ghi (xoá) ở cột Sau", () => {
    const preview: PreviewResult = {
      ...basePreview,
      changes: [
        { op: "add", path: "use_cases[id=UC09]", before: { _absent: true }, value: { id: "UC09", name: "Send Reminder" }, reason: null },
        { op: "remove", path: "actors[id=A04]", before: { id: "A04", name: "Patron", kind: "human" }, value: { _absent: true }, reason: null },
      ],
    };
    renderWithIntl(<DiffPreviewModal preview={preview} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getAllByText("(chưa có)")).toHaveLength(1);
    expect(screen.getAllByText("(xoá)")).toHaveLength(1);
    const rows = screen.getAllByRole("row");
    const added = rows.find((r) => r.textContent?.includes("Send Reminder"))!;
    expect(added).toHaveTextContent("(chưa có)");
    expect(added).not.toHaveTextContent("(xoá)");
  });
});
