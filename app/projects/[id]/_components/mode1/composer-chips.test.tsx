import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { ComposerChips, SentFlagLine } from "./composer-chips";

const flag = { id: "F1", title: "NFR-01 · Thiếu tiêu chí đo", text: "NFR-01 chưa có tiêu chí đo được", meta: "Mục: 4.2 · Loại: Thiếu tiêu chí đo" };

describe("ComposerChips (FLF-519)", () => {
  it("chip gọn có 'Từ cờ:' + tên ngắn; bấm mở đoạn chữ đầy đủ kèm dòng Mục/Loại, bấm lại thu về chip", () => {
    renderWithIntl(<ComposerChips flags={[flag]} onRemoveFlag={vi.fn()} removedAll={false} />);
    expect(screen.getByText("Từ cờ:")).toBeInTheDocument();
    expect(screen.queryByText(flag.text)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText(flag.text)).toBeInTheDocument();
    expect(screen.getByText(flag.meta)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { expanded: true }));
    expect(screen.queryByText(flag.text)).not.toBeInTheDocument();
  });

  it("✕ ở góc gỡ đúng cờ đó; gỡ hết thì có dòng nhắc cách gắn lại", () => {
    const onRemove = vi.fn();
    const { rerender } = renderWithIntl(<ComposerChips flags={[flag]} onRemoveFlag={onRemove} removedAll={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Gỡ cờ NFR-01 · Thiếu tiêu chí đo khỏi yêu cầu" }));
    expect(onRemove).toHaveBeenCalledWith("F1");
    rerender(<ComposerChips flags={[]} onRemoveFlag={onRemove} removedAll />);
    expect(screen.getByText(/Đã gỡ cờ\. Bấm "Tạo CR" ở cờ trong panel phải để gắn lại\./)).toBeInTheDocument();
  });

  it("chip 'Đang trả lời' hiện tên mục, ✕ huỷ; không có gì thì không render", () => {
    const onCancel = vi.fn();
    const { container, rerender } = renderWithIntl(<ComposerChips flags={[]} onRemoveFlag={vi.fn()} removedAll={false} reply={{ title: "FR-3.7.5", onCancel }} />);
    expect(screen.getByText("Đang trả lời:")).toBeInTheDocument();
    expect(screen.getByText("FR-3.7.5")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Huỷ trả lời" }));
    expect(onCancel).toHaveBeenCalled();
    rerender(<ComposerChips flags={[]} onRemoveFlag={vi.fn()} removedAll={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("dòng chip trên bong bóng đã gửi: tên cờ, không tìm thấy cờ thì 'Từ N cờ'", () => {
    const { rerender } = renderWithIntl(<SentFlagLine titles={["NFR-01 · Thiếu tiêu chí đo"]} count={1} />);
    expect(screen.getByText("NFR-01 · Thiếu tiêu chí đo")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    rerender(<SentFlagLine titles={[]} count={2} />);
    expect(screen.getByText("Từ 2 cờ")).toBeInTheDocument();
  });
});
