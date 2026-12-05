import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import MissingSectionsCard from "./MissingSectionsCard";

const items = [{ id: "f1", label: "Phạm vi", guidance: "[Nêu phạm vi]" }];

describe("MissingSectionsCard", () => {
  // FLF-375: change request chỉ tạo bằng chat ⇒ "Viết" mở khung chat với câu yêu cầu điền sẵn (`crdraft`), không còn form CR
  it("nút Viết mở khung chat với câu yêu cầu change request điền sẵn tên mục", () => {
    renderWithIntl(<MissingSectionsCard projectId="p1" items={items} canWrite />);
    expect(screen.getByText("Chặn phát hành")).toBeInTheDocument();
    const href = screen.getByRole("link", { name: "Viết" }).getAttribute("href") ?? "";
    const params = new URL(href, "http://localhost").searchParams;
    expect(params.get("crdraft")).toBe("1");
    expect(params.get("text")).toContain("Phạm vi");
    expect(params.get("ref")).toBe("Phạm vi");
    expect(params.get("source")).toBe("gap_report");
  });

  it("có sectionId thì tham chiếu nguồn của CR là mã mục, để biết đúng mục cần viết", () => {
    renderWithIntl(<MissingSectionsCard projectId="p1" items={[{ ...items[0], sectionId: "fixed:5.4" }]} canWrite />);
    const href = screen.getByRole("link", { name: "Viết" }).getAttribute("href") ?? "";
    expect(new URL(href, "http://localhost").searchParams.get("ref")).toBe("fixed:5.4");
  });

  it("có đường Nhờ AI soạn (mẫu cố định) ⇒ nút điền sẵn lệnh soạn mục, thay cho Viết", () => {
    const onDraft = vi.fn();
    renderWithIntl(<MissingSectionsCard projectId="p1" items={items} canWrite onDraft={onDraft} />);
    expect(screen.queryByRole("link", { name: "Viết" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nhờ AI soạn" }));
    expect(onDraft).toHaveBeenCalledWith("Phạm vi");
  });

  it("Viewer không có nút viết; không có mục thiếu thì không hiện gì", () => {
    const { container, rerender } = renderWithIntl(<MissingSectionsCard projectId="p1" items={items} canWrite={false} />);
    expect(screen.queryByRole("link", { name: "Viết" })).not.toBeInTheDocument();
    rerender(<MissingSectionsCard projectId="p1" items={[]} canWrite />);
    expect(container).toBeEmptyDOMElement();
  });
});
