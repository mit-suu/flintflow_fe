import { afterEach, describe, expect, it, vi } from "vitest";
import { scrollToSection, showSectionInDocument } from "./scroll-to-section";

describe("scrollToSection (FLF-514)", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
  });

  it("cuộn mượt; nội dung phía trên tải xong đẩy mục đi ⇒ hết cuộn thì canh lại đúng mục, không hiệu ứng", () => {
    vi.useFakeTimers();
    const el = document.createElement("article");
    document.body.appendChild(el);
    const scroll = vi.fn();
    el.scrollIntoView = scroll;
    // Vị trí mục qua từng nhịp: đang cuộn (đổi liên tục) rồi đứng yên dưới khung nhìn (ảnh phía trên vừa tải xong)
    const tops = [5000, 2000, 669, 669];
    let i = 0;
    el.getBoundingClientRect = () => ({ top: tops[Math.min(i++, tops.length - 1)] }) as DOMRect;
    scrollToSection(el);
    expect(scroll).toHaveBeenNthCalledWith(1, { behavior: "smooth", block: "start" });
    vi.advanceTimersByTime(150 * 3);
    expect(scroll).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(150);
    expect(scroll).toHaveBeenCalledTimes(2);
    expect(scroll).toHaveBeenNthCalledWith(2, { block: "start" });
    vi.advanceTimersByTime(150 * 50);
    expect(scroll).toHaveBeenCalledTimes(2);
  });

  it("mục bị gỡ khỏi tài liệu giữa chừng ⇒ dừng, không cuộn lại", () => {
    vi.useFakeTimers();
    const el = document.createElement("article");
    document.body.appendChild(el);
    const scroll = vi.fn();
    el.scrollIntoView = scroll;
    scrollToSection(el);
    el.remove();
    vi.advanceTimersByTime(150 * 50);
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it("showSectionInDocument tìm mục theo data-section-id (id có ký tự đặc biệt); không có mục ⇒ không làm gì", () => {
    vi.useFakeTimers();
    const el = document.createElement("article");
    el.setAttribute("data-section-id", "custom:CS74");
    document.body.appendChild(el);
    const scroll = vi.fn();
    el.scrollIntoView = scroll;
    showSectionInDocument("custom:CS74");
    expect(scroll).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
    expect(() => showSectionInDocument("fixed:9.9")).not.toThrow();
  });
});
