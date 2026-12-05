"use client";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ExportPanel from "./ExportPanel";
import BackgroundDownloads from "@/components/layout/BackgroundDownloads";
import { resetDownloadsForTest } from "@/lib/background-downloads";
import * as exportApi from "@/lib/api/export";
import * as translationsApi from "@/lib/api/translations";
import { ApiClientError } from "@/lib/api/client";
import type { RenderedDocument } from "@/types/document";
import type { Baseline } from "@/types/spine";

// Câu 11 (P09): mặc định không còn mục nào chưa dịch ⇒ bấm tải không hỏi (test riêng đặt lại)
vi.mock("@/lib/api/translations", () => ({
  getTranslationStatus: vi.fn(async () => ({ data: { locale: "vi", source_locale: "en", total: 10, missing: 0, batches: 0, estimated_credits: 0 }, error: null })),
  runTranslation: vi.fn(),
}));

vi.mock("@/lib/api/export", () => ({
  getDocument: vi.fn(),
  downloadWordExport: vi.fn(),
  downloadPdfExport: vi.fn(),
  listBaselines: vi.fn(),
}));

const fixture: RenderedDocument = {
  projectId: "p1",
  projectName: "FlintFlow",
  version: "v0.3",
  source: "draft",
  watermark: "DRAFT",
  generatedAt: "2026-09-15T00:00:00.000Z",
  sections: [],
  recordOfChanges: [],
  flagsAppendix: {
    redOpen: [{ id: "FL01", rule_id: "array_empty", section: "2.1 Actors", message: "Actors rỗng" }],
    staleCount: 0,
    waived: [],
  },
};

// Lượt tải chạy ngầm: lỗi / tiến độ hiện ở thẻ góc màn hình (gắn ở layout gốc) ⇒ test vẽ kèm thẻ đó
beforeEach(() => {
  resetDownloadsForTest();
  renderWithIntl(<BackgroundDownloads />);
});

describe("ExportPanel", () => {
  const getDocument = vi.mocked(exportApi.getDocument);
  const downloadWordExport = vi.mocked(exportApi.downloadWordExport);
  const listBaselines = vi.mocked(exportApi.listBaselines);

  beforeEach(() => {
    // Mặc định: chưa ghép tài liệu — ca không tự đặt getDocument vẫn có Promise (không lỗi `.then` of undefined)
    getDocument.mockReset().mockResolvedValue({ data: null, error: null, meta: { state: "not_assembled" } });
    downloadWordExport.mockReset();
    listBaselines.mockReset();
    listBaselines.mockResolvedValue({ data: [], error: null });
  });

  it("tải blob thành công: tạo <a> với blob URL rồi gọi click() (triggerDownload)", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { assembled_at_version: 3, spine_version: 3, stale: false } });
    downloadWordExport.mockResolvedValue({ blob: new Blob(["x"]), filename: "FlintFlow-v0.3-draft.docx" });
    const createObjectURL = vi.fn(() => "blob:mock-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderWithIntl(<ExportPanel projectId="p1" projectName="FlintFlow" onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));

    await waitFor(() => expect(downloadWordExport).toHaveBeenCalledWith("p1", "draft", undefined, undefined));
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(createObjectURL).toHaveBeenCalledTimes(1);

    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("FLF-318: có nhiều baseline (1.0 rồi release 2.0) ⇒ tab Bản baseline tải bản MỚI NHẤT, nút ghi rõ số version", async () => {
    const baseline = (id: string, version: string, type: Baseline["type"]): Baseline =>
      ({ id, version, type, doc_version: type === "release" ? version : null, at: "2026-10-26T00:00:00.000Z", snapshot_ref: id, checked_at_version: 1, waived_count: 0 }) as Baseline;
    listBaselines.mockResolvedValue({ data: [baseline("BL001", "v1.0", "generated"), baseline("BL002", "2.0", "release")], error: null });
    getDocument.mockResolvedValue({ data: { ...fixture, source: "baseline", version: "2.0" }, error: null, meta: {} });
    downloadWordExport.mockResolvedValue({ blob: new Blob(["x"]), filename: "FlintFlow-v2.0.docx" });
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:mock-url"), revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderWithIntl(<ExportPanel projectId="p1" projectName="FlintFlow" onClose={vi.fn()} />);
    const tab = await screen.findByRole("tab", { name: "Bản baseline" });
    await waitFor(() => expect(tab).not.toBeDisabled());
    fireEvent.click(tab);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản baseline 2\.0/ }));
    await waitFor(() => expect(downloadWordExport).toHaveBeenCalledWith("p1", "baseline", "BL002", undefined));

    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("FLF-431: có baseline ⇒ mặc định Bản baseline; người dùng đã chọn Bản nháp thì giữ", async () => {
    listBaselines.mockResolvedValue({ data: [{ id: "BL001", version: "v1.0" } as Baseline], error: null });
    renderWithIntl(<ExportPanel projectId="p1" projectName="FlintFlow" onClose={vi.fn()} />);
    const baselineTab = await screen.findByRole("tab", { name: "Bản baseline" });
    await waitFor(() => expect(baselineTab).toHaveAttribute("aria-selected", "true"));
    fireEvent.click(screen.getByRole("tab", { name: "Bản nháp (DRAFT)" }));
    expect(screen.getByRole("tab", { name: "Bản nháp (DRAFT)" })).toHaveAttribute("aria-selected", "true");
  });

  it("FLF-334: BE không gửi tên ⇒ tên dự phòng theo quy tắc chung (chưa baseline / nháp sau baseline / baseline)", async () => {
    const names: string[] = [];
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:mock-url"), revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { assembled_at_version: 3, spine_version: 3, stale: false } });
    downloadWordExport.mockResolvedValue({ blob: new Blob(["x"]), filename: null });

    const first = renderWithIntl(<ExportPanel projectId="p1" projectName="FlintFlow" onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));
    await waitFor(() => expect(names).toEqual(["FlintFlow_PP1_DRAFT.docx"]));
    first.unmount();

    const baseline = { id: "BL001", version: "v1.0", type: "generated", doc_version: null, at: "2026-10-26T00:00:00.000Z", snapshot_ref: "BL001", checked_at_version: 1, waived_count: 0 } as Baseline;
    listBaselines.mockResolvedValue({ data: [baseline], error: null });
    renderWithIntl(<ExportPanel projectId="p1" projectName="FlintFlow" onClose={vi.fn()} />);
    const tab = await screen.findByRole("tab", { name: "Bản baseline" });
    await waitFor(() => expect(tab).not.toBeDisabled());
    // FLF-431: có baseline ⇒ mặc định tab baseline; bản nháp phải chọn tab
    fireEvent.click(screen.getByRole("tab", { name: "Bản nháp (DRAFT)" }));
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));
    await waitFor(() => expect(names).toHaveLength(2));
    fireEvent.click(tab);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản baseline/ }));
    await waitFor(() => expect(names).toEqual(["FlintFlow_PP1_DRAFT.docx", "FlintFlow_PP1_v1.0_DRAFT.docx", "FlintFlow_PP1_v1.0.docx"]));

    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("FLF-356: dự án import (baseline 0.1) ⇒ draft _v0.1_DRAFT, baseline _v0.1 - không gộp về _v0", async () => {
    const names: string[] = [];
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:mock-url"), revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { assembled_at_version: 3, spine_version: 3, stale: false } });
    downloadWordExport.mockResolvedValue({ blob: new Blob(["x"]), filename: null });
    const imported = { id: "BL001", version: "0.1", type: "imported", doc_version: "0.1", at: "2026-10-26T00:00:00.000Z", snapshot_ref: "BL001", checked_at_version: 1, waived_count: 0 } as Baseline;
    listBaselines.mockResolvedValue({ data: [imported], error: null });

    renderWithIntl(<ExportPanel projectId="p1" projectName="FAP" onClose={vi.fn()} />);
    const tab = await screen.findByRole("tab", { name: "Bản baseline" });
    await waitFor(() => expect(tab).not.toBeDisabled());
    // FLF-431: có baseline ⇒ mặc định tab baseline; bản nháp phải chọn tab
    fireEvent.click(screen.getByRole("tab", { name: "Bản nháp (DRAFT)" }));
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));
    await waitFor(() => expect(names).toHaveLength(1));
    fireEvent.click(tab);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản baseline/ }));
    await waitFor(() => expect(names).toEqual(["FAP_PP1_v0.1_DRAFT.docx", "FAP_PP1_v0.1.docx"]));

    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("dự án chưa có nội dung: báo lý do, không mời bấm sang bước nào", async () => {
    getDocument.mockResolvedValue({ data: null, error: null, meta: { state: "not_assembled" } });

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} />);

    expect(await screen.findByText(/chưa có nội dung nào để xuất/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Ghép/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Tải bản nháp/ })).toBeDisabled();
  });

  it("export/word trả 409 NO_WORKING_DRAFT: hiện lý do tiếng Việt (không phải message thô)", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { assembled_at_version: 3, spine_version: 3, stale: false } });
    downloadWordExport.mockRejectedValue(new ApiClientError(409, "NO_WORKING_DRAFT", "thông điệp thô từ BE"));

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));

    expect(await screen.findByText("Dự án chưa có nội dung nào để xuất ra tài liệu.")).toBeInTheDocument();
    expect(screen.queryByText(/thông điệp thô từ BE/)).not.toBeInTheDocument();
  });

  it("kiểm tra baseline lỗi hiện lỗi nhỏ thay vì nuốt lặng lẽ", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { assembled_at_version: 3, spine_version: 3, stale: false } });
    listBaselines.mockRejectedValue(new Error("Không kết nối được máy chủ"));

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} />);

    expect(await screen.findByText(/Không kiểm tra được baseline/)).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Bản baseline" })).toBeDisabled();
  });

  it("hiện số cờ đỏ sẽ in vào §I từ flagsAppendix", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { assembled_at_version: 3, spine_version: 3, stale: false } });

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} />);

    expect(await screen.findByText("Số cờ đỏ sẽ in vào mục Record of Changes")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
  });
});

describe("ExportPanel - chọn định dạng Word / PDF (FLF-316)", () => {
  const getDocument = vi.mocked(exportApi.getDocument);
  const downloadWordExport = vi.mocked(exportApi.downloadWordExport);
  const downloadPdfExport = vi.mocked(exportApi.downloadPdfExport);
  const listBaselines = vi.mocked(exportApi.listBaselines);
  const draftMeta = { assembled_at_version: 3, spine_version: 3, stale: false };

  beforeEach(() => {
    getDocument.mockReset().mockResolvedValue({ data: fixture, error: null, meta: draftMeta });
    downloadWordExport.mockReset();
    downloadPdfExport.mockReset();
    listBaselines.mockReset();
    listBaselines.mockResolvedValue({ data: [], error: null });
  });

  it("mặc định Word; chọn PDF ⇒ nút đổi đuôi và tải qua downloadPdfExport, giữ nguồn đang chọn", async () => {
    listBaselines.mockResolvedValue({ data: [{ id: "BL001" } as Baseline], error: null });
    downloadPdfExport.mockResolvedValue({ blob: new Blob(["%PDF"]), filename: "FlintFlow-v1.0.pdf" });
    const createObjectURL = vi.fn(() => "blob:mock-url");
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderWithIntl(<ExportPanel projectId="p1" projectName="FlintFlow" onClose={vi.fn()} />);

    expect(await screen.findByRole("radio", { name: /Word/ })).toHaveAttribute("aria-checked", "true");

    const baselineTab = screen.getByRole("tab", { name: "Bản baseline" });
    await waitFor(() => expect(baselineTab).toBeEnabled());
    // FLF-431: có baseline ⇒ tự chọn tab baseline
    await waitFor(() => expect(baselineTab).toHaveAttribute("aria-selected", "true"));
    fireEvent.click(screen.getByRole("radio", { name: /PDF/ }));
    expect(screen.getByRole("radio", { name: /PDF/ })).toHaveAttribute("aria-checked", "true");
    expect(screen.getByRole("tab", { name: "Bản baseline" })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(await screen.findByRole("button", { name: "Tải bản baseline (.pdf)" }));

    await waitFor(() => expect(downloadPdfExport).toHaveBeenCalledWith("p1", "baseline", "BL001", undefined));
    expect(downloadWordExport).not.toHaveBeenCalled();
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));

    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("503 PDF_EXPORT_UNAVAILABLE ⇒ câu cho user, gợi ý tải Word", async () => {
    downloadPdfExport.mockRejectedValue(
      new ApiClientError(503, "PDF_EXPORT_UNAVAILABLE", "Chưa xuất được PDF lúc này. Bạn hãy thử lại sau ít phút, hoặc tải bản Word.")
    );

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole("radio", { name: /PDF/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tải bản nháp (.pdf)" }));

    expect(await screen.findByText(/Chưa xuất được PDF lúc này/)).toBeInTheDocument();
    expect(screen.queryByText(/PDF_EXPORT_UNAVAILABLE/)).not.toBeInTheDocument();
  });

  it("tải chạy ngầm: bấm tải là đóng hộp, lỗi nằm ở thẻ góc kèm Thử lại tải đúng file đó", async () => {
    downloadPdfExport.mockRejectedValueOnce(new ApiClientError(503, "PDF_EXPORT_UNAVAILABLE", "Chưa xuất được PDF lúc này."));
    const onClose = vi.fn();

    renderWithIntl(<ExportPanel projectId="p1" onClose={onClose} />);
    fireEvent.click(await screen.findByRole("radio", { name: /PDF/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tải bản nháp (.pdf)" }));
    expect(onClose).toHaveBeenCalled();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/Chưa xuất được PDF lúc này/);

    fireEvent.click(within(alert).getByRole("button", { name: "Thử lại" }));
    await waitFor(() => expect(downloadPdfExport).toHaveBeenCalledTimes(2));
    expect(downloadPdfExport).toHaveBeenLastCalledWith("p1", "draft", undefined, undefined);
  });
});

describe("ExportPanel - ngôn ngữ tài liệu (FLF-265)", () => {
  const getDocument = vi.mocked(exportApi.getDocument);
  const downloadWordExport = vi.mocked(exportApi.downloadWordExport);
  const listBaselines = vi.mocked(exportApi.listBaselines);
  const draftMeta = { assembled_at_version: 3, spine_version: 3, stale: false };
  /** Giá trị của dòng "Ngôn ngữ" trong khung thông tin bản xuất. */
  const languageRow = () => screen.getByText("Ngôn ngữ").nextElementSibling;

  beforeEach(() => {
    // Mặc định: chưa ghép tài liệu — ca không tự đặt getDocument vẫn có Promise (không lỗi `.then` of undefined)
    getDocument.mockReset().mockResolvedValue({ data: null, error: null, meta: { state: "not_assembled" } });
    downloadWordExport.mockReset();
    listBaselines.mockReset();
    listBaselines.mockResolvedValue({ data: [], error: null });
  });

  it("còn mục chưa dịch ⇒ dòng Ngôn ngữ + cảnh báo vàng, nhưng KHÔNG chặn tải", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { ...draftMeta, translation: { locale: "vi", source_locale: "en", missing: 5 } } });
    downloadWordExport.mockResolvedValue({ blob: new Blob(["x"]), filename: "FlintFlow-v0.3-draft.docx" });
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:mock-url"), revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="vi" />);

    const warning = await screen.findByRole("status");
    expect(warning).toHaveTextContent("Còn 5 mục chưa dịch");
    // Không truyền onTranslate (Viewer) ⇒ chỉ báo, không có lối dịch
    expect(within(warning).queryByRole("button")).toBeNull();
    expect(languageRow()).toHaveTextContent("Tiếng Việt");
    const download = screen.getByRole("button", { name: /Tải bản nháp/ });
    expect(download).toBeEnabled();
    fireEvent.click(download);
    await waitFor(() => expect(downloadWordExport).toHaveBeenCalledWith("p1", "draft", undefined, undefined));
    await waitFor(() => expect(clickSpy).toHaveBeenCalledTimes(1));

    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("Lead/Analyst (có onTranslate) ⇒ cảnh báo kèm “Dịch 5 mục còn thiếu”", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { ...draftMeta, translation: { locale: "vi", source_locale: "en", missing: 5 } } });
    const onTranslate = vi.fn();

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="vi" onTranslate={onTranslate} />);

    fireEvent.click(within(await screen.findByRole("status")).getByRole("button", { name: "Dịch 5 mục còn thiếu" }));
    expect(onTranslate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Tải bản nháp/ })).toBeEnabled();
  });

  it("tài liệu ở ngôn ngữ gốc ⇒ dòng Ngôn ngữ theo dự án, không cảnh báo", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: draftMeta });

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="en" />);

    await screen.findByText("Ngôn ngữ");
    expect(languageRow()).toHaveTextContent("English");
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("mode 1 chưa biết ngôn ngữ file (null, không meta.translation) ⇒ không có dòng Ngôn ngữ", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: draftMeta });

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage={null} />);

    await screen.findByText("Số cờ đỏ sẽ in vào mục Record of Changes");
    expect(screen.queryByText("Ngôn ngữ")).toBeNull();
  });
});

describe("ExportPanel - tải theo ngôn ngữ còn lại (FLF-334 B)", () => {
  const getDocument = vi.mocked(exportApi.getDocument);
  const downloadWordExport = vi.mocked(exportApi.downloadWordExport);
  const listBaselines = vi.mocked(exportApi.listBaselines);
  const draftMeta = { assembled_at_version: 3, spine_version: 3, stale: false };

  beforeEach(() => {
    // Mặc định: chưa ghép tài liệu — ca không tự đặt getDocument vẫn có Promise (không lỗi `.then` of undefined)
    getDocument.mockReset().mockResolvedValue({ data: null, error: null, meta: { state: "not_assembled" } });
    downloadWordExport.mockReset();
    listBaselines.mockReset();
    listBaselines.mockResolvedValue({ data: [], error: null });
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: draftMeta });
  });

  it("không bật (mode 1) hoặc chưa biết ngôn ngữ ⇒ không có lựa chọn ngôn ngữ file", async () => {
    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="vi" />);
    await screen.findByText("Số cờ đỏ sẽ in vào mục Record of Changes");
    expect(screen.queryByRole("radiogroup", { name: "Ngôn ngữ file" })).toBeNull();
  });

  it("mặc định ngôn ngữ tài liệu (không gửi lang); chọn ngôn ngữ còn lại ⇒ gửi lang, tên dự phòng có hậu tố", async () => {
    const names: string[] = [];
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:mock-url"), revokeObjectURL: vi.fn() });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    downloadWordExport.mockResolvedValue({ blob: new Blob(["x"]), filename: null });

    renderWithIntl(<ExportPanel projectId="p1" projectName="Lumen" onClose={vi.fn()} documentLanguage="vi" otherLanguageAvailable />);
    const group = await screen.findByRole("radiogroup", { name: "Ngôn ngữ file" });
    expect(within(group).getByRole("radio", { name: "Tiếng Việt" })).toHaveAttribute("aria-checked", "true");

    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));
    await waitFor(() => expect(downloadWordExport).toHaveBeenLastCalledWith("p1", "draft", undefined, undefined));

    fireEvent.click(within(group).getByRole("radio", { name: "English" }));
    fireEvent.click(screen.getByRole("button", { name: /Tải bản nháp/ }));
    await waitFor(() => expect(downloadWordExport).toHaveBeenLastCalledWith("p1", "draft", undefined, "en"));
    await waitFor(() => expect(names).toHaveLength(2));
    expect(names[1]).toBe("Lumen_PP1_DRAFT_EN.docx");

    clickSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("409 TRANSLATION_INCOMPLETE ⇒ báo số mục còn thiếu + “Dịch nốt” mở hộp dịch đúng ngôn ngữ", async () => {
    const onTranslate = vi.fn();
    downloadWordExport.mockRejectedValue(new ApiClientError(409, "TRANSLATION_INCOMPLETE", "thiếu", { locale: "vi", missing: 12, total: 80 }));

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="en" otherLanguageAvailable onTranslate={onTranslate} />);
    fireEvent.click(within(await screen.findByRole("radiogroup", { name: "Ngôn ngữ file" })).getByRole("radio", { name: "Tiếng Việt" }));
    fireEvent.click(screen.getByRole("button", { name: /Tải bản nháp/ }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Còn 12 mục chưa dịch sang Tiếng Việt");
    fireEvent.click(within(alert).getByRole("button", { name: "Dịch nốt" }));
    expect(onTranslate).toHaveBeenCalledWith("vi", undefined);
    // Mở hộp dịch ⇒ cảnh báo cũ biến mất (sau khi dịch nó không còn đúng)
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Viewer (không onTranslate) ⇒ 409 báo số mục + nhờ Lead/Analyst dịch nốt, không có nút", async () => {
    downloadWordExport.mockRejectedValue(new ApiClientError(409, "TRANSLATION_INCOMPLETE", "thiếu", { locale: "vi", missing: 3, total: 80 }));
    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="en" otherLanguageAvailable />);
    fireEvent.click(within(await screen.findByRole("radiogroup", { name: "Ngôn ngữ file" })).getByRole("radio", { name: "Tiếng Việt" }));
    fireEvent.click(screen.getByRole("button", { name: /Tải bản nháp/ }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Còn 3 mục chưa dịch sang Tiếng Việt");
    expect(alert).toHaveTextContent("Nhờ Lead hoặc Analyst của dự án dịch nốt phần còn lại rồi tải lại.");
    expect(within(alert).queryByRole("button", { name: "Dịch nốt" })).toBeNull();
  });

  it("baseline 409 ⇒ “Dịch nốt” mang đúng baseline vừa tải; meta không có số ⇒ câu chung, không “0”", async () => {
    listBaselines.mockResolvedValue({
      data: [{ id: "BL002", version: "v2.0", type: "generated", doc_version: null, at: "2026-10-26T00:00:00.000Z", snapshot_ref: "BL002", checked_at_version: 1, waived_count: 0 }] as never,
      error: null,
    });
    const onTranslate = vi.fn();
    downloadWordExport.mockRejectedValue(new ApiClientError(409, "TRANSLATION_INCOMPLETE", "thiếu"));

    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="en" otherLanguageAvailable onTranslate={onTranslate} />);
    const tab = await screen.findByRole("tab", { name: "Bản baseline" });
    await waitFor(() => expect(tab).not.toBeDisabled());
    fireEvent.click(tab);
    fireEvent.click(within(await screen.findByRole("radiogroup", { name: "Ngôn ngữ file" })).getByRole("radio", { name: "Tiếng Việt" }));
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản baseline/ }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Tài liệu còn mục chưa dịch sang ngôn ngữ này");
    expect(alert).not.toHaveTextContent(/Còn 0 mục/);
    fireEvent.click(within(alert).getByRole("button", { name: "Dịch nốt" }));
    expect(onTranslate).toHaveBeenCalledWith("vi", { baselineId: "BL002" });
  });

  it("409 DOCUMENT_LANGUAGE_UNAVAILABLE ⇒ câu cho user", async () => {
    downloadWordExport.mockRejectedValue(new ApiClientError(409, "DOCUMENT_LANGUAGE_UNAVAILABLE", "x"));
    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="en" otherLanguageAvailable />);
    fireEvent.click(within(await screen.findByRole("radiogroup", { name: "Ngôn ngữ file" })).getByRole("radio", { name: "Tiếng Việt" }));
    fireEvent.click(screen.getByRole("button", { name: /Tải bản nháp/ }));
    expect(await screen.findByText(/chưa tải được bằng ngôn ngữ khác/)).toBeInTheDocument();
  });

  it("còn cờ đỏ mục thiếu sau đổi mẫu ⇒ cảnh báo chưa phát hành được (vẫn tải bản nháp)", async () => {
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { assembled_at_version: 3, spine_version: 3, stale: false } });
    const flag = { id: "F1", level: "red" as const, rule_id: "template_section_empty", section_id: "custom:new", message: "m", remediation_step: "", opened_at_version: 1, resolved_at: null, waived_by_user: false, waive_reason: null, waived_at_version: null };
    renderWithIntl(<ExportPanel projectId="p1" onClose={() => {}} flags={[flag]} />);
    expect(await screen.findByText(/Còn 1 mục của mẫu chưa có nội dung/)).toBeInTheDocument();
  });
});

describe("ExportPanel - hỏi dịch phần còn thiếu trước khi xuất (câu 11, P09)", () => {
  const getDocument = vi.mocked(exportApi.getDocument);
  const downloadWordExport = vi.mocked(exportApi.downloadWordExport);
  const listBaselines = vi.mocked(exportApi.listBaselines);
  const getTranslationStatus = vi.mocked(translationsApi.getTranslationStatus);
  const runTranslation = vi.mocked(translationsApi.runTranslation);
  const status = (missing: number) => ({ data: { locale: "vi" as const, source_locale: "en" as const, total: 40, missing, batches: 2, estimated_credits: 4 }, error: null });

  beforeEach(() => {
    getDocument.mockReset();
    downloadWordExport.mockReset();
    runTranslation.mockReset();
    getTranslationStatus.mockReset();
    listBaselines.mockResolvedValue({ data: [], error: null });
    getDocument.mockResolvedValue({ data: fixture, error: null, meta: { assembled_at_version: 3, spine_version: 3, stale: false } });
    downloadWordExport.mockResolvedValue({ blob: new Blob(["x"]), filename: "x.docx" });
    vi.stubGlobal("URL", { ...URL, createObjectURL: vi.fn(() => "blob:mock-url"), revokeObjectURL: vi.fn() });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  it("còn mục chưa dịch ⇒ hỏi số mục + credit, không tự dịch; “Xuất luôn” tải ngay", async () => {
    getTranslationStatus.mockResolvedValue(status(7));
    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="vi" onTranslate={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));

    const ask = await screen.findByRole("alert");
    expect(ask).toHaveTextContent("Dịch 7 mục còn thiếu (~4 credit) rồi xuất?");
    expect(runTranslation).not.toHaveBeenCalled();
    expect(downloadWordExport).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Xuất luôn (giữ chữ gốc)" }));
    await waitFor(() => expect(downloadWordExport).toHaveBeenCalledWith("p1", "draft", undefined, undefined));
    expect(runTranslation).not.toHaveBeenCalled();
  });

  it("“Dịch rồi xuất” ⇒ chạy lô tới khi remaining = 0 rồi mới tải", async () => {
    getTranslationStatus.mockResolvedValue(status(7));
    runTranslation.mockResolvedValueOnce({ data: { translated: 5, remaining: 2, credits_used: 2 }, error: null })
      .mockResolvedValueOnce({ data: { translated: 2, remaining: 0, credits_used: 2 }, error: null });
    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="vi" onTranslate={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));
    fireEvent.click(within(await screen.findByRole("alert")).getByRole("button", { name: "Dịch rồi xuất" }));

    await waitFor(() => expect(downloadWordExport).toHaveBeenCalledTimes(1));
    expect(runTranslation).toHaveBeenCalledTimes(2);
    expect(runTranslation.mock.invocationCallOrder[1]).toBeLessThan(downloadWordExport.mock.invocationCallOrder[0]);
  });

  it("lô không tiến (translated = 0) ⇒ dừng lặp, vẫn xuất; hết credit ⇒ báo lỗi, không xuất", async () => {
    getTranslationStatus.mockResolvedValue(status(3));
    runTranslation.mockResolvedValue({ data: { translated: 0, remaining: 3, credits_used: 0 }, error: null });
    const { unmount } = renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="vi" onTranslate={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));
    fireEvent.click(within(await screen.findByRole("alert")).getByRole("button", { name: "Dịch rồi xuất" }));
    await waitFor(() => expect(downloadWordExport).toHaveBeenCalledTimes(1));
    expect(runTranslation).toHaveBeenCalledTimes(1);
    unmount();

    downloadWordExport.mockClear();
    runTranslation.mockRejectedValue(new ApiClientError(402, "INSUFFICIENT_CREDIT", "hết credit"));
    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="vi" onTranslate={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));
    fireEvent.click(within(await screen.findByRole("alert")).getByRole("button", { name: "Dịch rồi xuất" }));
    await waitFor(() => expect(runTranslation).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole("button", { name: /Tải bản nháp/ })).toBeEnabled());
    expect(downloadWordExport).not.toHaveBeenCalled();
  });

  it("Viewer (không onTranslate) ⇒ không hỏi, tải như cũ", async () => {
    getTranslationStatus.mockResolvedValue(status(7));
    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="vi" />);
    fireEvent.click(await screen.findByRole("button", { name: /Tải bản nháp/ }));
    await waitFor(() => expect(downloadWordExport).toHaveBeenCalledTimes(1));
    expect(getTranslationStatus).not.toHaveBeenCalled();
  });

  it("ngôn ngữ còn lại thiếu bản dịch ⇒ hỏi với đúng locale; nút thứ hai là “Thôi” (BE không xuất khi thiếu)", async () => {
    getTranslationStatus.mockResolvedValue(status(4));
    renderWithIntl(<ExportPanel projectId="p1" onClose={vi.fn()} documentLanguage="en" otherLanguageAvailable onTranslate={vi.fn()} />);
    fireEvent.click(within(await screen.findByRole("radiogroup", { name: "Ngôn ngữ file" })).getByRole("radio", { name: "Tiếng Việt" }));
    fireEvent.click(screen.getByRole("button", { name: /Tải bản nháp/ }));
    const ask = await screen.findByRole("alert");
    expect(getTranslationStatus).toHaveBeenCalledWith("p1", { locale: "vi" });
    fireEvent.click(within(ask).getByRole("button", { name: "Thôi" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(downloadWordExport).not.toHaveBeenCalled();
  });
});
