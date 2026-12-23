import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { API_BASE_URL } from "@/lib/api/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { mockServer } from "@/mocks/server";
import { mode1Handlers, resetMode1Extraction, MODE1_DOC_ID } from "@/mocks/mode1/handlers";
import { resetMode1MockState, MODE1_PROJECT_ID } from "@/mocks/mode1/state";
import { useProjectDocuments } from "../../hooks/useProjectDocuments";
import type { ProjectDocument } from "@/types/document";
import ReferenceDocumentsPanel from "./ReferenceDocumentsPanel";

/** Danh sách lấy qua hook thật (như nút Tài liệu ở đầu khung chat). */
function Harness({ onCrsCreated, canExtract = true }: { onCrsCreated: () => void; canExtract?: boolean }) {
  const { docs, remove } = useProjectDocuments(MODE1_PROJECT_ID);
  return docs ? <ReferenceDocumentsPanel projectId={MODE1_PROJECT_ID} docs={docs} onRemove={remove} onCrsCreated={onCrsCreated} canExtract={canExtract} /> : null;
}

beforeAll(() => mockServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => {
  resetMode1MockState();
  resetMode1Extraction();
  mockServer.use(...mode1Handlers);
});
afterEach(() => mockServer.resetHandlers());
afterAll(() => mockServer.close());

describe("ReferenceDocumentsPanel (FLF-338 - tài liệu tham khảo ⇒ rút yêu cầu)", () => {
  it("liệt kê tài liệu; Rút yêu cầu ⇒ hỏi credit trước (cổng cứng §3.6); Chạy ⇒ danh sách rút hiện ra; duyệt ⇒ onCrsCreated", async () => {
    const onCrsCreated = vi.fn();
    renderWithIntl(<Harness onCrsCreated={onCrsCreated} />);
    expect(await screen.findByText("minutes.txt")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rút yêu cầu" }));
    const dialog = await screen.findByRole("dialog", { name: "Xác nhận credit trước khi rút yêu cầu" });
    expect(dialog).toHaveTextContent(/tốn ~1 credit/);
    fireEvent.click(screen.getByRole("button", { name: "Chạy" }));

    expect(await screen.findByRole("heading", { name: /minutes.txt - 3 yêu cầu/ })).toBeInTheDocument();
    expect(screen.getByText("3 yêu cầu chờ duyệt")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rút lại" })).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Ai đưa ra yêu cầu/), { target: { value: "PM Lan" } });
    fireEvent.click(screen.getByRole("button", { name: "Under 2 seconds" }));
    fireEvent.click(screen.getByRole("button", { name: "Tạo 2 change request" }));
    await waitFor(() => expect(onCrsCreated).toHaveBeenCalledTimes(1));
    expect(screen.getByText("đã duyệt")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CR-001" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Rút lại" })).toBeNull();
  });

  it("đang xoá ⇒ không hiện chữ rút yêu cầu; đang rút ⇒ dòng chờ mang tên đúng tài liệu", async () => {
    const never = () => new Promise<never>(() => {});
    const view = renderWithIntl(<Harness onCrsCreated={vi.fn()} />);
    await screen.findByText("minutes.txt");
    mockServer.use(http.delete(`${API_BASE_URL}/projects/:projectId/documents/:documentId`, never), http.post(`${API_BASE_URL}/projects/:projectId/documents/:documentId/extract`, never));
    fireEvent.click(screen.getAllByRole("button", { name: "Xoá" })[0]);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Xác nhận xoá tài liệu" })).getByRole("button", { name: "Xoá" }));
    expect(await screen.findByRole("button", { name: "Đang xoá…" })).toBeInTheDocument();
    expect(screen.queryByText("Đang rút…")).toBeNull();
    expect(screen.queryByText(/^Tìm yêu cầu trong/)).toBeNull();
    view.unmount();

    renderWithIntl(<Harness onCrsCreated={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name: "Rút yêu cầu" }));
    fireEvent.click(await screen.findByRole("button", { name: "Chạy" }));
    expect(await screen.findByText("Tìm yêu cầu trong minutes.txt")).toBeInTheDocument();
  });

  it("FLF-509: đổi loại tài liệu sang Phản hồi ⇒ gọi PATCH kind; BE lỗi ⇒ báo lỗi, ô chọn giữ loại cũ", async () => {
    const bodies: unknown[] = [];
    mockServer.use(
      http.patch(`${API_BASE_URL}/projects/:projectId/documents/:documentId/kind`, async ({ request, params }) => {
        bodies.push(await request.json());
        return HttpResponse.json({ data: { _id: params.documentId, kind: "feedback" }, error: null });
      }),
    );
    renderWithIntl(<Harness onCrsCreated={vi.fn()} />);
    await screen.findByText("minutes.txt");
    // Ô chọn là FilterSelect: mở nút combobox rồi chọn mục (mục chọn bằng mousedown)
    const select = screen.getByRole("combobox", { name: "Loại tài liệu minutes.txt" });
    expect(select).toHaveTextContent("Tài liệu tham khảo");
    fireEvent.click(select);
    fireEvent.mouseDown(screen.getByRole("option", { name: "Phản hồi (UAT, ticket, review)" }));
    await waitFor(() => expect(select).toHaveTextContent("Phản hồi (UAT, ticket, review)"));
    expect(bodies).toEqual([{ kind: "feedback" }]);

    mockServer.use(http.patch(`${API_BASE_URL}/projects/:projectId/documents/:documentId/kind`, () => HttpResponse.json({ data: null, error: { code: "X", message: "x" } }, { status: 500 })));
    fireEvent.click(select);
    fireEvent.mouseDown(screen.getByRole("option", { name: "Tài liệu tham khảo" }));
    expect(await screen.findByText("Chưa đổi được loại tài liệu - thử lại.")).toBeInTheDocument();
    expect(select).toHaveTextContent("Phản hồi (UAT, ticket, review)");
  });

  it("FLF-449: tài liệu dài nhiều lô ⇒ thẻ credit báo số lượt và tổng credit theo ước tính của BE", async () => {
    mockServer.use(http.get(`${API_BASE_URL}/projects/:projectId/documents/:documentId/extract/estimate`, () => HttpResponse.json({ data: { batches: 3, credits: 9, cost_per_batch: 3 }, error: null })));
    renderWithIntl(<Harness onCrsCreated={vi.fn()} />);
    await screen.findByText("minutes.txt");
    fireEvent.click(screen.getByRole("button", { name: "Rút yêu cầu" }));
    const dialog = await screen.findByRole("dialog", { name: "Xác nhận credit trước khi rút yêu cầu" });
    expect(dialog).toHaveTextContent("Tài liệu dài, AI đọc thành 3 lượt, tốn ~9 credit. Chạy chứ?");
  });

  it("Huỷ ở thẻ credit ⇒ không gọi AI; Xoá tài liệu ⇒ biến mất", async () => {
    renderWithIntl(<Harness onCrsCreated={vi.fn()} />);
    await screen.findByText("minutes.txt");
    fireEvent.click(screen.getByRole("button", { name: "Rút yêu cầu" }));
    fireEvent.click(await screen.findByRole("button", { name: "Huỷ" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/yêu cầu chờ duyệt/)).toBeNull();

    // Xoá hỏi xác nhận trước; huỷ thì tài liệu còn nguyên
    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    expect(screen.getByRole("dialog", { name: "Xác nhận xoá tài liệu" })).toHaveTextContent("Xoá \"minutes.txt\" khỏi dự án?");
    fireEvent.click(screen.getByRole("button", { name: "Huỷ" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText("minutes.txt")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Xoá" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Xoá" }));
    await waitFor(() => expect(screen.queryByText("minutes.txt")).toBeNull());
    expect(MODE1_DOC_ID).toBeTruthy();
  });

  it("dự án AI soạn (canExtract = false) ⇒ không có Rút yêu cầu, vẫn Xoá được", async () => {
    renderWithIntl(<Harness onCrsCreated={vi.fn()} canExtract={false} />);
    await screen.findByText("minutes.txt");
    expect(screen.queryByRole("button", { name: "Rút yêu cầu" })).toBeNull();
    expect(screen.getByRole("button", { name: "Xoá" })).toBeInTheDocument();
  });
});

describe("ReferenceDocumentsPanel - cảnh báo sau khi tải (FLF-449 việc 27)", () => {
  const doc = (id: string, name: string, extra: Partial<ProjectDocument> = {}): ProjectDocument => ({
    _id: id,
    projectId: MODE1_PROJECT_ID,
    uploadedBy: "u1",
    originalName: name,
    mimeType: "x",
    size: 1,
    extension: name.slice(name.lastIndexOf(".")),
    parseStatus: "success",
    summaryStatus: "success",
    createdAt: "",
    updatedAt: "",
    ...extra,
  });

  it("ảnh trong .docx bị bỏ / PDF không có chữ / .doc cũ ⇒ nhãn riêng từng dòng; BE cũ không có parseWarnings ⇒ không nhãn", () => {
    const docs = [
      doc("d1", "email.docx", { parseWarnings: ["images_skipped"] }),
      doc("d2", "ban-scan.pdf", { parseStatus: "failed", parseWarnings: ["pdf_no_text"] }),
      doc("d3", "yeu-cau-cu.doc", { parseStatus: "failed", parseWarnings: [] }),
      doc("d4", "minutes.txt"),
    ];
    renderWithIntl(<ReferenceDocumentsPanel projectId={MODE1_PROJECT_ID} docs={docs} onRemove={vi.fn()} onCrsCreated={vi.fn()} canExtract={false} />);
    const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;
    expect(row("email.docx")).toHaveTextContent("Hình / sơ đồ trong file không được đọc");
    expect(row("ban-scan.pdf")).toHaveTextContent("Không đọc được chữ trong file");
    expect(row("ban-scan.pdf")).not.toHaveTextContent("chưa đọc được chữ");
    expect(row("yeu-cau-cu.doc")).toHaveTextContent("Chưa đọc được file .doc, hãy lưu lại thành .docx");
    expect(row("minutes.txt")).not.toHaveTextContent(/không được đọc|Không đọc được|chưa đọc được/);
  });

  it("FLF-458: tài liệu chưa đọc ⇒ nút Đọc bằng AI; báo credit, xác nhận mới gọi API tóm tắt", async () => {
    mockServer.use(
      http.post(`${API_BASE_URL}/projects/:projectId/documents/summarize`, async ({ request }) => {
        const body = (await request.json()) as { document_ids: string[] };
        return HttpResponse.json({ data: [{ _id: body.document_ids[0], summaryStatus: "success" }], error: null });
      }),
    );
    const docs = [doc("d1", "minutes.txt", { summaryStatus: "pending" })];
    renderWithIntl(<ReferenceDocumentsPanel projectId={MODE1_PROJECT_ID} docs={docs} onRemove={vi.fn()} onCrsCreated={vi.fn()} canExtract={false} />);
    expect(screen.getByText("chưa đọc bằng AI")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Đọc bằng AI" }));
    const dialog = await screen.findByRole("dialog", { name: "Xác nhận credit trước khi AI đọc tài liệu" });
    expect(dialog).toHaveTextContent(/tốn ~1 credit/);

    fireEvent.click(screen.getByRole("button", { name: "Chạy" }));
    await waitFor(() => expect(screen.queryByText("chưa đọc bằng AI")).toBeNull());
    expect(screen.queryByRole("button", { name: "Đọc bằng AI" })).toBeNull();
  });

  it("bản tiếng Anh", () => {
    renderWithIntl(
      <ReferenceDocumentsPanel
        projectId={MODE1_PROJECT_ID}
        docs={[doc("d1", "email.docx", { parseWarnings: ["images_skipped"] }), doc("d2", "scan.pdf", { parseStatus: "failed", parseWarnings: ["pdf_no_text"] })]}
        onRemove={vi.fn()}
        onCrsCreated={vi.fn()}
        canExtract={false}
      />,
      "en",
    );
    expect(screen.getByText("Images / diagrams in the file are not read")).toBeInTheDocument();
    expect(screen.getByText("No readable text in the file")).toBeInTheDocument();
  });
});
