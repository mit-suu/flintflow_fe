import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/intl";
import ChatBubble from "./ChatBubble";

const content = JSON.stringify({ reply: "Mình hỏi thêm:", questions: [{ question: "Ai được nhập điểm?" }] });

describe("câu hỏi đã trả lời (FLF-529)", () => {
  it("ghép được ⇒ từng cặp câu hỏi - đáp án, không còn dòng 'Đã trả lời: …'", () => {
    renderWithIntl(
      <ChatBubble message={{ role: "assistant", content } as never} answered={{ pairs: [{ question: "Ai được nhập điểm?", answer: "Giáo viên bộ môn" }], unpaired: [], extra: null }} />
    );
    expect(screen.getByText("Ai được nhập điểm?")).toBeInTheDocument();
    expect(screen.getByText("Giáo viên bộ môn")).toBeInTheDocument();
    expect(screen.queryByText(/Đã trả lời:/)).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Câu hỏi của AI" })).not.toBeInTheDocument();
  });
  it("không ghép được ⇒ liệt kê câu đã hỏi (không đánh số), không gập", () => {
    renderWithIntl(<ChatBubble message={{ role: "assistant", content } as never} answered={null} />);
    expect(screen.getByRole("list", { name: "Câu hỏi của AI" }).tagName).toBe("UL");
    expect(screen.getByText("Ai được nhập điểm?")).toBeVisible();
  });
  it("chưa trả lời ⇒ vẫn danh sách đánh số như cũ", () => {
    renderWithIntl(<ChatBubble message={{ role: "assistant", content } as never} />);
    expect(screen.getByRole("list", { name: "Câu hỏi của AI" }).tagName).toBe("OL");
  });
});
