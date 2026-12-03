import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { Cr } from "@/types/change-request";
import ClarifyPanel from "./ClarifyPanel";

const round = (n: number, answered: boolean) => ({ round: n, questions: [`Câu ${n}?`], answers: answered ? [`Đáp ${n}`] : [], suggestions: [[]] });

const cr = (rounds: number, pendingSuggestions: string[]) =>
  ({
    cr_id: "CR-001",
    clarifications: [...Array.from({ length: rounds - 1 }, (_, i) => round(i + 1, true)), { ...round(rounds, false), suggestions: [pendingSuggestions] }],
  }) as unknown as Cr;

const withKinds = (kind: "contradiction" | "ambiguous") => {
  const base = cr(1, ["Giữ như cũ"]);
  return { ...base, clarifications: [{ ...base.clarifications[0], kinds: [kind] }] } as Cr;
};

describe("ClarifyPanel (FLF-519)", () => {
  it("vòng đã trả lời hiện như chat: câu hỏi + câu trả lời, không nhãn vòng, không 'AI hỏi'; không in vòng x/3", () => {
    renderWithIntl(<ClarifyPanel cr={cr(4, [])} pendingQuestions={["Câu 4?"]} onAnswer={vi.fn()} />);
    expect(screen.getByText("Câu 1?")).toBeInTheDocument();
    expect(screen.getByText("Đáp 1")).toBeInTheDocument();
    expect(screen.queryByText(/Vòng \d/)).not.toBeInTheDocument();
    expect(screen.queryByText(/AI hỏi/)).not.toBeInTheDocument();
    expect(screen.queryByText(/\d\/3/)).not.toBeInTheDocument();
    expect(screen.getByText("AI cần bạn chọn")).toBeInTheDocument();
    expect(screen.getByText(/Câu 1\/1/)).toBeInTheDocument();
  });

  it("câu trả lời bỏ trống: câu mơ hồ ⇒ 'Bỏ qua', câu mâu thuẫn ⇒ 'Giữ như cũ'", () => {
    const answeredBlank = (kind: "contradiction" | "ambiguous") =>
      ({ cr_id: "CR-001", clarifications: [{ round: 1, questions: ["Q?"], answers: [""], suggestions: [[]], kinds: [kind] }] }) as unknown as Cr;
    const { unmount } = renderWithIntl(<ClarifyPanel cr={answeredBlank("ambiguous")} pendingQuestions={[]} onAnswer={vi.fn()} />);
    expect(screen.getByText("Bỏ qua")).toBeInTheDocument();
    unmount();
    renderWithIntl(<ClarifyPanel cr={answeredBlank("contradiction")} pendingQuestions={[]} onAnswer={vi.fn()} />);
    expect(screen.getByText("Giữ như cũ")).toBeInTheDocument();
  });

  it("đáp án là hàng chọn; 'Khác...' mở ô gõ; câu cuối gửi đúng chữ đã chọn / gõ", () => {
    const onAnswer = vi.fn();
    const two = { cr_id: "CR-001", clarifications: [{ round: 1, questions: ["A?", "B?"], answers: [], suggestions: [["Một", "Hai"], []] }] } as unknown as Cr;
    renderWithIntl(<ClarifyPanel cr={two} pendingQuestions={["A?", "B?"]} onAnswer={onAnswer} />);
    fireEvent.click(screen.getByRole("radio", { name: "Hai" }));
    expect(screen.getByRole("radio", { name: "Hai" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("button", { name: "Tiếp" }));
    expect(screen.getByText("B?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Khác..." }));
    fireEvent.change(screen.getByRole("textbox", { name: "Câu trả lời khác" }), { target: { value: "Tự gõ" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi trả lời" }));
    expect(onAnswer).toHaveBeenCalledWith(["Hai", "Tự gõ"]);
  });

  it("Bỏ qua ⇒ câu đó gửi trống (AI giả định)", () => {
    const onAnswer = vi.fn();
    renderWithIntl(<ClarifyPanel cr={withKinds("ambiguous")} pendingQuestions={["Màn nào?"]} onAnswer={onAnswer} />);
    fireEvent.click(screen.getByRole("button", { name: "Bỏ qua" }));
    expect(onAnswer).toHaveBeenCalledWith([""]);
  });

  it("câu mâu thuẫn: không có Bỏ qua, nút gửi khoá khi chưa chọn, mở khi đã chọn", () => {
    renderWithIntl(<ClarifyPanel cr={withKinds("contradiction")} pendingQuestions={["Áp dụng số nào?"]} onAnswer={vi.fn()} />);
    expect(screen.queryByRole("button", { name: "Bỏ qua" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gửi trả lời" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "Giữ như cũ" }));
    expect(screen.getByRole("button", { name: "Gửi trả lời" })).toBeEnabled();
  });

  it("có tài liệu vừa đính kèm ⇒ dòng 'Đã thêm' gỡ được + đáp án 'Lấy theo tài liệu vừa đính kèm: <tên>'", () => {
    const onAnswer = vi.fn();
    const onRemove = vi.fn();
    renderWithIntl(
      <ClarifyPanel cr={withKinds("contradiction")} pendingQuestions={["Áp dụng số nào?"]} onAnswer={onAnswer} attached={[{ key: "M1", name: "yeu-cau-v2.docx" }]} onRemoveAttached={onRemove} />
    );
    expect(screen.getByText("yeu-cau-v2.docx")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Lấy theo tài liệu vừa đính kèm/ }));
    fireEvent.click(screen.getByRole("button", { name: "Gửi trả lời" }));
    expect(onAnswer).toHaveBeenCalledWith(["Lấy theo tài liệu vừa đính kèm: yeu-cau-v2.docx"]);
    fireEvent.click(screen.getByRole("button", { name: "Gỡ tài liệu yeu-cau-v2.docx" }));
    expect(onRemove).toHaveBeenCalledWith("M1");
  });

  it("câu mâu thuẫn trước mất đáp án (gỡ tài liệu đang làm đáp án) ⇒ Gửi quay lại câu đó, không gửi trống thành 'giữ như cũ'", () => {
    const onAnswer = vi.fn();
    const two = {
      cr_id: "CR-001",
      clarifications: [{ round: 1, questions: ["Áp dụng số nào?", "Màn nào?"], answers: [], suggestions: [["3 lần"], ["A"]], kinds: ["contradiction", "ambiguous"] }],
    } as unknown as Cr;
    const view = (attached: { key: string; name: string }[]) => (
      <ClarifyPanel cr={two} pendingQuestions={["Áp dụng số nào?", "Màn nào?"]} onAnswer={onAnswer} attached={attached} onRemoveAttached={vi.fn()} />
    );
    const { rerender } = renderWithIntl(view([{ key: "M1", name: "v2.docx" }]));
    fireEvent.click(screen.getByRole("radio", { name: /Lấy theo tài liệu vừa đính kèm/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tiếp" }));
    rerender(view([]));
    fireEvent.click(screen.getByRole("radio", { name: "A" }));
    fireEvent.click(screen.getByRole("button", { name: "Gửi trả lời" }));
    expect(onAnswer).not.toHaveBeenCalled();
    expect(screen.getByText("Áp dụng số nào?")).toBeInTheDocument();
  });
});
