import { screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/intl";
import CrStepProgress, { stepOfBusy } from "./cr-step-progress";

describe("CrStepProgress (FLF-519)", () => {
  it("việc đang chạy ⇒ đúng bước; việc ngoài các bước ⇒ null", () => {
    expect(stepOfBusy("create")).toBe("clarify");
    expect(stepOfBusy("answers")).toBe("clarify");
    expect(stepOfBusy("impact")).toBe("impact");
    expect(stepOfBusy("redraft")).toBe("propose");
    expect(stepOfBusy("verify")).toBe("verify");
    expect(stepOfBusy("cancel")).toBeNull();
    expect(stepOfBusy(null)).toBeNull();
  });

  it("bước trước đã xong (kèm số câu / số vị trí), bước hiện tại đang chạy, bước sau chưa tới", () => {
    renderWithIntl(<CrStepProgress step="propose" answered={3} locations={4} />);
    const list = screen.getByRole("status", { name: "Tiến trình change request" });
    // Chỉ dòng bước (li con trực tiếp của danh sách), không tính dòng chi tiết bên trong
    const rows = Array.from(list.querySelectorAll("ol > li")) as HTMLElement[];
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveTextContent("Làm rõ yêu cầu");
    expect(rows[0]).toHaveTextContent("đã trả lời 3 câu");
    expect(rows[1]).toHaveTextContent("4 vị trí");
    expect(rows[2]).toHaveTextContent("Viết đề xuất cho từng vị trí");
    expect(rows[2]).toHaveTextContent("0:00");
    expect(rows[4]).toHaveTextContent("Chờ bạn duyệt");
    expect(within(rows[3]).queryByText("0:00")).not.toBeInTheDocument();
  });
});
