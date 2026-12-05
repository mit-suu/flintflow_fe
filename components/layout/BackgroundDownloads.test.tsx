import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { saveBlob } from "@/lib/api/files";
import { getDownloads, resetDownloadsForTest, startDownload } from "@/lib/background-downloads";
import BackgroundDownloads from "./BackgroundDownloads";

vi.mock("@/lib/api/files", async (importOriginal) => ({ ...(await importOriginal<object>()), saveBlob: vi.fn() }));

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe("BackgroundDownloads - thẻ tải ngầm ở góc màn hình", () => {
  beforeEach(() => {
    resetDownloadsForTest();
    vi.mocked(saveBlob).mockClear();
  });

  it("đang tạo ⇒ thanh chạy; xong ⇒ giao file cho trình duyệt bằng tên BE, \"Bấm vào đây\" giao lại, đóng thì bỏ thẻ", async () => {
    const job = deferred<{ blob: Blob; filename: string | null }>();
    renderWithIntl(<BackgroundDownloads />);
    act(() => {
      startDownload({ name: "FAP_v0.1.pdf", run: () => job.promise });
    });
    expect(screen.getByText("FAP_v0.1.pdf")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    expect(saveBlob).not.toHaveBeenCalled();

    const blob = new Blob(["pdf"]);
    await act(async () => job.resolve({ blob, filename: "FAP_P001_v0.1.pdf" }));
    expect(saveBlob).toHaveBeenCalledWith(blob, "FAP_P001_v0.1.pdf");
    expect(screen.getByText("Đã hoàn tất")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Bấm vào đây" }));
    expect(saveBlob).toHaveBeenCalledTimes(2);
    expect(vi.mocked(saveBlob).mock.calls[1]).toEqual([blob, "FAP_P001_v0.1.pdf"]);

    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    expect(screen.queryByText("FAP_P001_v0.1.pdf")).toBeNull();
    expect(getDownloads()).toHaveLength(0);
  });

  it("lỗi ⇒ câu lỗi + Thử lại chạy lại đúng lượt đó; lỗi nơi gọi diễn đạt có thao tác riêng thay cho Thử lại", async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ blob: new Blob(["x"]), filename: null });
    const action = vi.fn();
    renderWithIntl(<BackgroundDownloads />);
    act(() => {
      startDownload({ name: "a.docx", run });
      startDownload({
        name: "b.docx",
        run: () => Promise.reject(new Error("thiếu")),
        describeError: () => ({ message: "Còn 3 mục chưa dịch", action: { label: "Dịch nốt", run: action } }),
      });
    });
    const alerts = await screen.findAllByRole("alert");
    expect(alerts).toHaveLength(2);
    const translate = alerts.find((a) => a.textContent?.includes("Còn 3 mục chưa dịch"))!;
    expect(within(translate).queryByRole("button", { name: "Thử lại" })).toBeNull();
    fireEvent.click(within(translate).getByRole("button", { name: "Dịch nốt" }));
    expect(action).toHaveBeenCalledTimes(1);

    const retry = screen.getByRole("alert");
    fireEvent.click(within(retry).getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(saveBlob).toHaveBeenCalledWith(expect.any(Blob), "a.docx"));
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("đóng thẻ khi đang tạo ⇒ file về sau không tự lưu", async () => {
    const job = deferred<{ blob: Blob; filename: string | null }>();
    renderWithIntl(<BackgroundDownloads />);
    act(() => {
      startDownload({ name: "c.docx", run: () => job.promise });
    });
    fireEvent.click(screen.getByRole("button", { name: "Đóng" }));
    await act(async () => job.resolve({ blob: new Blob(["x"]), filename: null }));
    expect(saveBlob).not.toHaveBeenCalled();
    expect(screen.queryByText("c.docx")).toBeNull();
  });
});
