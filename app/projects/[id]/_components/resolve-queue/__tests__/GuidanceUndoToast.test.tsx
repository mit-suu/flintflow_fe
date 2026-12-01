import { describe, expect, it, vi, afterEach } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import GuidanceUndoToast, { GUIDANCE_UNDO_MS } from "../GuidanceUndoToast";

afterEach(() => vi.useRealTimers());

describe("GuidanceUndoToast", () => {
  it("hiện Đã xoá đoạn + Hoàn tác; bấm Hoàn tác gọi onUndo", () => {
    const onUndo = vi.fn();
    renderWithIntl(<GuidanceUndoToast busy={false} onUndo={onUndo} onClose={() => {}} />);
    expect(screen.getByText("Đã xoá đoạn khỏi tài liệu")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Hoàn tác" }));
    expect(onUndo).toHaveBeenCalled();
  });

  it("tự đóng sau vài giây; đang hoàn tác thì không tự đóng", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const { rerender } = renderWithIntl(<GuidanceUndoToast busy={true} onUndo={() => {}} onClose={onClose} />);
    act(() => vi.advanceTimersByTime(GUIDANCE_UNDO_MS + 1));
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Đang hoàn tác..." })).toBeDisabled();
    rerender(<GuidanceUndoToast busy={false} onUndo={() => {}} onClose={onClose} />);
    act(() => vi.advanceTimersByTime(GUIDANCE_UNDO_MS + 1));
    expect(onClose).toHaveBeenCalled();
  });
});
