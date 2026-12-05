import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { ConflictItem } from "@/types/template-migration";
import { emptyGroups, migrationFixture } from "../migration-fixture.test-helper";
import ReviewShell from "./ReviewShell";
import TablePreview from "./TablePreview";

const table = (over: Partial<ConflictItem>): ConflictItem => ({
  id: "c:table_columns:o0",
  kind: "table_columns",
  old_key: "o0",
  new_key: "n0",
  candidate_keys: [],
  old_columns: [["Version", "Date", "Description"]],
  new_columns: [["Version", "Date", "Author"]],
  choices: ["map_by_header", "keep_old_table", "ai_resolve"],
  ai_choices: ["ai_resolve"],
  decision_required: true,
  suggested: "map_by_header",
  ...over,
});

const row = { oldColumns: ["Version", "Date", "Description"], newColumns: ["Version", "Date", "Author"] };

describe("TablePreview", () => {
  it("xếp theo cột mới: cột trùng tên lấy từ cột cũ, cột mới không nguồn để trống, cột cũ thừa không in", () => {
    renderWithIntl(<TablePreview row={row} value="map_by_header" />);
    expect(screen.getAllByText(/← lấy từ cột/)).toHaveLength(2);
    expect(screen.getByText("trống, chưa có dữ liệu")).toBeInTheDocument();
    expect(screen.getByText("Cột cũ không có trong bảng mới, sẽ không in ra: Description")).toBeInTheDocument();
  });

  it("giữ bảng cũ: đủ cột cũ, mỗi cột giữ nguyên; AI xếp: cột mới kèm câu tính credit", () => {
    const { unmount } = renderWithIntl(<TablePreview row={row} value="keep_old_table" />);
    expect(screen.getAllByText("giữ nguyên")).toHaveLength(3);
    expect(screen.getByRole("columnheader", { name: "Description" })).toBeInTheDocument();
    unmount();
    renderWithIntl(<TablePreview row={row} value="ai_resolve" />);
    expect(screen.getAllByText("AI xếp")).toHaveLength(3);
    expect(screen.getByText(/Tính credit/)).toBeInTheDocument();
  });
});

describe("TablesTab", () => {
  it("tích 2 bảng + Giữ bảng cũ ⇒ một PATCH chứa 2 quyết định", async () => {
    const onDecide = vi.fn().mockResolvedValue(null);
    const m = migrationFixture({
      undecided: [],
      groups: emptyGroups({ conflict: [table({}), table({ id: "c:table_columns:o1", old_key: "o1", new_key: "n1" })] }),
    });
    renderWithIntl(<ReviewShell migration={m} busy={false} onDecide={onDecide} onEditPairs={vi.fn()} onRevertPlacements={vi.fn()} onContinue={() => {}} onCancel={() => {}} />);
    fireEvent.click(screen.getByRole("tab", { name: /Bảng đổi cột/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn tất cả bảng" }));
    const bar = screen.getByRole("toolbar", { name: "2 bảng đã chọn" });
    expect(within(bar).getByRole("button", { name: /AI xếp cột/ })).toHaveTextContent("credit");
    fireEvent.click(within(bar).getByRole("button", { name: /Giữ bảng cũ/ }));
    await act(async () => {});
    expect(onDecide).toHaveBeenCalledTimes(1);
    expect(onDecide).toHaveBeenCalledWith({
      decisions: [
        { id: "c:table_columns:o0", choice: "keep_old_table" },
        { id: "c:table_columns:o1", choice: "keep_old_table" },
      ],
    });
  });
});
