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

describe("showFigureInDocument - hình gốc AI giữ nguyên", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  const figure = (caption: string) => {
    const el = document.createElement("div");
    el.setAttribute("data-doc-figure", "");
    el.dataset.caption = caption;
    el.scrollIntoView = vi.fn();
    return el;
  };

  it("chú thích khớp ⇒ cuộn tới đúng hình đó và khoanh nó, hình khác trong mục không bị đụng", async () => {
    const { showFigureInDocument } = await import("./scroll-to-section");
    const section = document.createElement("section");
    section.dataset.sectionId = "custom:CS04";
    const usecase = figure("Figure 1: Use case diagram");
    const context = figure("Figure 2: Context diagram");
    section.append(usecase, context);
    document.body.appendChild(section);

    showFigureInDocument("custom:CS04", ["Figure 2: Context diagram"]);
    expect(context.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "center" });
    expect(context.classList.contains("outline-accent-gold")).toBe(true);
    expect(usecase.scrollIntoView).not.toHaveBeenCalled();
    expect(usecase.classList.contains("outline-accent-gold")).toBe(false);
  });

  it("chú thích không khớp ⇒ khoanh mọi hình trong mục; mục không có hình ⇒ cuộn tới mục", async () => {
    const { showFigureInDocument } = await import("./scroll-to-section");
    const section = document.createElement("section");
    section.dataset.sectionId = "custom:CS05";
    const a = figure("A");
    const b = figure("B");
    section.append(a, b);
    const empty = document.createElement("section");
    empty.dataset.sectionId = "custom:CS06";
    empty.scrollIntoView = vi.fn();
    empty.getBoundingClientRect = () => ({ top: 0 }) as DOMRect;
    document.body.append(section, empty);

    showFigureInDocument("custom:CS05", ["Khác hẳn"]);
    expect(a.classList.contains("outline-accent-gold")).toBe(true);
    expect(b.classList.contains("outline-accent-gold")).toBe(true);
    expect(a.scrollIntoView).toHaveBeenCalled();

    showFigureInDocument("custom:CS06", ["A"]);
    expect(empty.scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
  });
});
