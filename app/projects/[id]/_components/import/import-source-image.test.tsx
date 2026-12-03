import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl, vietnameseLeftovers } from "@/test/intl";
import { ApiClientError } from "@/lib/api/client";
import SourceImage, { ImportImageContext } from "./import-source-image";
import { FoundTotals } from "./import-source-pane";

const fetchImportImage = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/document-images", async (orig) => ({ ...(await orig<typeof import("@/lib/api/document-images")>()), fetchImportImage }));

const show = (props: React.ComponentProps<typeof SourceImage>, locale: "vi" | "en" = "vi") =>
  renderWithIntl(
    <ImportImageContext.Provider value={{ projectId: "p1", importId: "i1" }}>
      <SourceImage {...props} />
    </ImportImageContext.Provider>,
    locale
  );

describe("SourceImage - ảnh thật trong khung tài liệu của màn đọc file", () => {
  beforeEach(() => {
    fetchImportImage.mockReset();
    URL.createObjectURL = vi.fn(() => "blob:img");
    URL.revokeObjectURL = vi.fn();
  });

  it("tải được ⇒ hiện ảnh của file (đúng dự án, lần import, part) kèm dòng AI đã đọc sơ đồ gì", async () => {
    fetchImportImage.mockResolvedValue(new Blob(["x"], { type: "image/png" }));
    show({ part: "word/media/image1.png", readKind: "usecase", sectionReading: false });
    expect(await screen.findByRole("img", { name: "Hình trong file" })).toHaveAttribute("src", "blob:img");
    expect(fetchImportImage).toHaveBeenCalledWith("p1", "i1", "word/media/image1.png");
    expect(screen.getByText("Đã đọc sơ đồ use case")).toBeInTheDocument();
  });

  it("định dạng không xem trước được (415) ⇒ nói rõ lý do, không nút thử lại", async () => {
    fetchImportImage.mockRejectedValue(new ApiClientError(415, "MEDIA_NOT_EMBEDDABLE", "x"));
    show({ part: "word/media/image2.emf", readKind: "other", sectionReading: false });
    expect(await screen.findByText(/không xem trước được/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Thử lại" })).not.toBeInTheDocument();
    expect(screen.getByText("Không phải sơ đồ, bỏ qua")).toBeInTheDocument();
  });

  it("lỗi tạm (503) ⇒ báo chỉ là lỗi hiển thị + Thử lại tải lại", async () => {
    fetchImportImage.mockRejectedValueOnce(new ApiClientError(503, "IMAGE_UNAVAILABLE", "x")).mockResolvedValueOnce(new Blob(["x"]));
    show({ part: "word/media/image3.png", sectionReading: false });
    fireEvent.click(await screen.findByRole("button", { name: "Thử lại" }));
    expect(await screen.findByRole("img", { name: "Hình trong file" })).toBeInTheDocument();
    expect(fetchImportImage).toHaveBeenCalledTimes(2);
  });

  it("AI không đọc được ảnh ⇒ cảnh báo nội dung trong hình chưa có trong tài liệu", async () => {
    fetchImportImage.mockResolvedValue(new Blob(["x"]));
    show({ part: "word/media/image4.png", readKind: "failed", sectionReading: false });
    expect(await screen.findByText(/nội dung trong hình chưa có trong tài liệu/)).toBeInTheDocument();
  });

  it("mục đang đọc mà ảnh chưa có kết quả ⇒ Đang đọc hình; không có part ⇒ chỗ giữ, không gọi API", () => {
    show({ sectionReading: true });
    expect(screen.getByText("Đang đọc hình…")).toBeInTheDocument();
    expect(screen.getByText("Hình")).toBeInTheDocument();
    expect(fetchImportImage).not.toHaveBeenCalled();
  });

  it("bản tiếng Anh không sót tiếng Việt", async () => {
    fetchImportImage.mockRejectedValue(new ApiClientError(503, "IMAGE_UNAVAILABLE", "x"));
    const { container } = show({ part: "word/media/image5.png", readKind: "failed", sectionReading: false }, "en");
    await screen.findByRole("button", { name: "Try again" });
    expect(vietnameseLeftovers(container)).toEqual([]);
  });
});

describe("FoundTotals", () => {
  it("có tổng của cả file từ BE ⇒ dùng tổng đó, không cộng trùng các mục", () => {
    const sections = [{ found: [{ entity: "actors", count: 13, names: [] }] }, { found: [{ entity: "actors", count: 13, names: [] }] }];
    renderWithIntl(<FoundTotals sections={sections} totals={[{ entity: "actors", count: 13, names: [] }]} />);
    expect(screen.getByText("13")).toBeInTheDocument();
    expect(screen.queryByText("26")).not.toBeInTheDocument();
  });
});
