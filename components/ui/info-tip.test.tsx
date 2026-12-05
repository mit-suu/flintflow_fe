import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/intl";
import InfoTip, { DisabledReasonTip } from "./info-tip";

describe("InfoTip", () => {
  it("chỉ hiện icon; câu giải thích nằm trong nhãn của nút (trình đọc màn hình đọc được, không cần rê chuột)", () => {
    renderWithIntl(<InfoTip text="Release được khi hết cờ đỏ." />);
    expect(screen.getByRole("button", { name: "Giải thích: Release được khi hết cờ đỏ." })).toBeInTheDocument();
    expect(screen.queryByText("Release được khi hết cờ đỏ.")).not.toBeInTheDocument();
  });

  it("bản tiếng Anh dùng nhãn tiếng Anh", () => {
    renderWithIntl(<InfoTip text="Released once no red flags remain." />, "en");
    expect(screen.getByRole("button", { name: "More info: Released once no red flags remain." })).toBeInTheDocument();
  });
});

describe("DisabledReasonTip", () => {
  it("có lý do ⇒ bọc nút bằng vùng focus được mang lý do; không có lý do ⇒ để nguyên nút", () => {
    const { rerender } = renderWithIntl(
      <DisabledReasonTip reason="Chưa có thay đổi nào để gửi duyệt.">
        <button type="button" disabled>
          Gửi
        </button>
      </DisabledReasonTip>
    );
    expect(screen.getByLabelText("Chưa có thay đổi nào để gửi duyệt.")).toContainElement(screen.getByRole("button", { name: "Gửi" }));
    rerender(
      <DisabledReasonTip reason={null}>
        <button type="button">Gửi</button>
      </DisabledReasonTip>
    );
    expect(screen.queryByLabelText("Chưa có thay đổi nào để gửi duyệt.")).not.toBeInTheDocument();
  });
});
