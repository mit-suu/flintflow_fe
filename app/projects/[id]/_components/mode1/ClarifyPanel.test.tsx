import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { Cr } from "@/types/change-request";
import ClarifyPanel, { CrAskCard, crAskHasOptions, crAskQuestions } from "./ClarifyPanel";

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

/** Thẻ hỏi của CR dựng đúng như `CrAskPanel`: câu hỏi chuyển qua `crAskQuestions`, thẻ là `QuestionStepperInput`. */
const askCard = (c: Cr, pending: string[], onAnswer = vi.fn(), attached: { key: string; name: string }[] = [], onRemove?: (k: string) => void) => {
  const fromFile = attached.length ? `Lấy theo tài liệu vừa đính kèm: ${attached.map((a) => a.name).join(", ")}` : null;
  return <CrAskCard cardKey="k" questions={crAskQuestions(c, pending, "vi", fromFile)} onAnswer={onAnswer} busy={false} attached={attached} onRemoveAttached={onRemove} />;
};

describe("crAskHasOptions (FLF-551)", () => {
  it("có lựa chọn, hoặc có tài liệu thêm ở vòng này ⇒ thẻ hỏi; không thì là tin nhắn", () => {
    const open = { ...cr(2, []), materials: [] } as unknown as Cr;
    expect(crAskHasOptions(open)).toBe(false);
    expect(crAskHasOptions({ ...cr(2, ["A"]), materials: [] } as unknown as Cr)).toBe(true);
    expect(crAskHasOptions({ ...open, materials: [{ round: 1 }] } as unknown as Cr)).toBe(false);
    expect(crAskHasOptions({ ...open, materials: [{ round: 2 }] } as unknown as Cr)).toBe(true);
  });
});

describe("ClarifyPanel - câu đã trả lời (FLF-529)", () => {
  it("vòng đã trả lời hiện từng cặp câu hỏi - đáp án; câu đang hỏi không nằm trong luồng tin", () => {
    renderWithIntl(<ClarifyPanel cr={cr(3, [])} pendingQuestions={["Câu 3?"]} />);
    expect(screen.getByText("Câu 1?")).toBeInTheDocument();
    expect(screen.getByText("Đáp 1")).toBeInTheDocument();
    expect(screen.getByText("Đáp 2")).toBeInTheDocument();
    expect(screen.queryByText("Câu 3?")).not.toBeInTheDocument();
    expect(screen.queryByText(/Vòng \d/)).not.toBeInTheDocument();
  });

  it("vòng trả lời tự do (FLF-546) ⇒ các câu của vòng rồi chữ đã gõ một lần, không câu nào 'Bỏ qua'", () => {
    const free = { cr_id: "CR-001", clarifications: [{ round: 1, questions: ["Đổi phần nào?", "Mức nào?"], answers: [], suggestions: [[], []], free_reply: "vẽ lại sơ đồ thôi" }] } as unknown as Cr;
    renderWithIntl(<ClarifyPanel cr={free} pendingQuestions={[]} />);
    expect(screen.getByText("Đổi phần nào?")).toBeInTheDocument();
    expect(screen.getByText("Mức nào?")).toBeInTheDocument();
    expect(screen.getAllByText("vẽ lại sơ đồ thôi")).toHaveLength(1);
    expect(screen.queryByText("Bỏ qua")).not.toBeInTheDocument();
  });

  it("câu trả lời bỏ trống: câu mơ hồ ⇒ 'Bỏ qua', câu mâu thuẫn ⇒ 'Giữ như cũ'", () => {
    const answeredBlank = (kind: "contradiction" | "ambiguous") =>
      ({ cr_id: "CR-001", clarifications: [{ round: 1, questions: ["Q?"], answers: [""], suggestions: [[]], kinds: [kind] }] }) as unknown as Cr;
    const { unmount } = renderWithIntl(<ClarifyPanel cr={answeredBlank("ambiguous")} pendingQuestions={[]} />);
    expect(screen.getByText("Bỏ qua")).toBeInTheDocument();
    unmount();
    renderWithIntl(<ClarifyPanel cr={answeredBlank("contradiction")} pendingQuestions={[]} />);
    expect(screen.getByText("Giữ như cũ")).toBeInTheDocument();
  });

  it("đang gửi câu trả lời ⇒ câu đang hỏi + đáp án vừa gửi hiện ngay thành cặp", () => {
    renderWithIntl(<ClarifyPanel cr={cr(1, ["A"])} pendingQuestions={["Câu 1?"]} sending={["A"]} />);
    expect(screen.getByText("Câu 1?")).toBeInTheDocument();
    expect(screen.getByText("A")).toBeInTheDocument();
  });

  it("chưa có vòng nào trả lời và không đang gửi ⇒ không vẽ gì", () => {
    const { container } = renderWithIntl(<ClarifyPanel cr={cr(1, [])} pendingQuestions={["Câu 1?"]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("crAskQuestions", () => {
  it("lựa chọn giữ nguyên văn, câu mâu thuẫn là bắt buộc, có tài liệu ⇒ thêm đáp án lấy theo tài liệu", () => {
    const qs = crAskQuestions(withKinds("contradiction"), ["NFR-27 (Job / Job định kỳ) cần đo gì?"], "vi", "Lấy theo tài liệu: a.docx");
    expect(qs[0].options.map((o) => o.label)).toEqual(["Giữ như cũ", "Lấy theo tài liệu: a.docx"]);
    expect(qs[0].required).toBe(true);
    expect(qs[0].header).toBe("NFR-27");
    expect(crAskQuestions(withKinds("ambiguous"), ["Màn nào?"], "vi", null)[0]).toMatchObject({ required: false, options: [{ label: "Giữ như cũ" }] });
  });
});

describe("CrAskCard - thẻ hỏi dùng chung của chat thường", () => {
  it("nhiều câu: chọn lựa chọn / gõ Khác… rồi gửi đúng chữ", () => {
    const onAnswer = vi.fn();
    const two = { cr_id: "CR-001", clarifications: [{ round: 1, questions: ["A?", "B?"], answers: [], suggestions: [["Một", "Hai"], ["X"]] }] } as unknown as Cr;
    renderWithIntl(askCard(two, ["A?", "B?"], onAnswer));
    fireEvent.click(screen.getByRole("radio", { name: /Hai/ }));
    fireEvent.change(screen.getByLabelText("Câu trả lời khác"), { target: { value: "Tự gõ" } });
    fireEvent.click(screen.getByRole("button", { name: "Tiếp" }));
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu trả lời" }));
    expect(onAnswer).toHaveBeenCalledWith(["Hai", "Tự gõ"]);
  });

  it("câu mâu thuẫn: không có Bỏ qua, chưa chọn thì khoá Gửi", () => {
    renderWithIntl(askCard(withKinds("contradiction"), ["Áp dụng số nào?"]));
    expect(screen.queryByRole("button", { name: "Bỏ qua" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Gửi câu trả lời" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Giữ như cũ/ }));
    expect(screen.getByRole("button", { name: "Gửi câu trả lời" })).toBeEnabled();
  });

  it("có tài liệu vừa đính kèm ⇒ dòng 'Đã thêm' gỡ được + đáp án 'Lấy theo tài liệu vừa đính kèm: <tên>'", () => {
    const onAnswer = vi.fn();
    const onRemove = vi.fn();
    renderWithIntl(askCard(withKinds("contradiction"), ["Áp dụng số nào?"], onAnswer, [{ key: "M1", name: "yeu-cau-v2.docx" }], onRemove));
    expect(screen.getByText("yeu-cau-v2.docx")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /Lấy theo tài liệu vừa đính kèm/ }));
    fireEvent.click(screen.getByRole("button", { name: "Gửi câu trả lời" }));
    expect(onAnswer).toHaveBeenCalledWith(["Lấy theo tài liệu vừa đính kèm: yeu-cau-v2.docx"]);
    fireEvent.click(screen.getByRole("button", { name: "Gỡ tài liệu yeu-cau-v2.docx" }));
    expect(onRemove).toHaveBeenCalledWith("M1");
  });
});
