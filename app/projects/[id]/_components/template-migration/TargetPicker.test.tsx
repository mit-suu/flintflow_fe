import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { listOrgTemplatesPage } from "@/lib/api/org-library";
import TargetPicker from "./TargetPicker";

vi.mock("@/lib/api/token-store", async (importOriginal) => ({ ...(await importOriginal<object>()), getActiveOrgId: () => "o1" }));
const BANK = vi.hoisted(() => ({
  id: "t1",
  name: "Mẫu ngân hàng",
  source_file_name: "bank.docx",
  heading_count: 42,
  custom_count: 9,
  template_family: null,
  uses: 2,
  created_at: "2026-10-20T00:00:00.000Z",
  latest_version: 3,
  project_count: 1,
  pending_count: 0,
  skeleton: false,
  versions: [
    { version: 4, status: "draft" },
    { version: 3, status: "published", source_file_name: "bank-v3.docx", heading_count: 42 },
    { version: 2, status: "published", source_file_name: "bank-v2.docx", heading_count: 40 },
    { version: 1, status: "published", source_file_name: "bank-v1.docx", heading_count: 30 },
  ],
}));
vi.mock("@/lib/api/org-library", () => {
  // Tìm ở BE: không phân biệt dấu / hoa thường như BE thật
  const fold = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
  return {
    listOrgTemplates: vi.fn(async () => [BANK]),
    // Org "o-empty": tổ chức chưa đăng mẫu nào
    listOrgTemplatesPage: vi.fn(async (org: string, query: { page: number; limit?: number; q?: string }) => {
      const items = org === "o-empty" ? [] : query.q ? [BANK].filter((tpl) => fold(tpl.name).includes(fold(query.q!))) : [BANK];
      return { items, meta: { page: query.page, limit: query.limit ?? 20, total: items.length, totalPages: 1 } };
    }),
  };
});

const radio = () => screen.findByRole("radio", { name: /Mẫu ngân hàng/ });
const openFile = () => fireEvent.click(screen.getByRole("button", { name: /Tải file mẫu/ }));
const openStandard = () => fireEvent.click(screen.getByRole("button", { name: /Mẫu chuẩn FlintFlow/ }));
const VERSION = "Bản của mẫu Mẫu ngân hàng";
/** Ô chọn tự dựng (combobox): bấm nút rồi chọn mục trong danh sách. */
const choose = async (label: string, option: string) => {
  fireEvent.click(await screen.findByRole("combobox", { name: label }));
  fireEvent.mouseDown(await screen.findByRole("option", { name: option }));
};

describe("TargetPicker", () => {
  it("chọn một mẫu rồi bấm một nút chính; dòng thông tin theo bản đang chọn", async () => {
    const onStart = vi.fn();
    renderWithIntl(<TargetPicker orgId="o1" canPublish={false} busy={false} preselect={null} previous={null} onStart={onStart} />);
    expect(await screen.findByText("bank-v3.docx · 42 mục · Bản 3 (mới nhất)")).toBeInTheDocument();
    // Chưa chọn mẫu ⇒ nút chính khoá; không còn nút ở từng dòng
    expect(screen.getByRole("button", { name: "Chọn mẫu này" })).toBeDisabled();
    fireEvent.click(await radio());
    expect(await radio()).toHaveAttribute("aria-checked", "true");
    await choose(VERSION, "Bản 1");
    expect(screen.getByText("bank-v1.docx · 30 mục · Bản 1")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Chọn mẫu Mẫu ngân hàng bản 1" }));
    expect(onStart).toHaveBeenCalledWith({ kind: "template", template_id: "t1", version: 1 });
  });

  it("không cho chọn bản nháp", async () => {
    renderWithIntl(<TargetPicker orgId="o1" canPublish={false} busy={false} preselect={null} previous={null} onStart={vi.fn()} />);
    fireEvent.click(await radio());
    fireEvent.click(screen.getByRole("combobox", { name: VERSION }));
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Bản 3 (mới nhất)", "Bản 2", "Bản 1"]);
  });

  it("tìm theo tên không phân biệt dấu; không khớp thì báo", async () => {
    renderWithIntl(<TargetPicker orgId="o1" canPublish={false} busy={false} preselect={null} previous={null} onStart={vi.fn()} />);
    await radio();
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm mẫu" }), { target: { value: "ngan hang" } });
    // Tìm ở BE (sau debounce), trang 1 sắp theo lượt dùng
    await waitFor(() => expect(listOrgTemplatesPage).toHaveBeenCalledWith("o1", { page: 1, q: "ngan hang", sort: "uses" }));
    expect(await radio()).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Tìm mẫu" }), { target: { value: "bệnh viện" } });
    expect(await screen.findByText('Không có mẫu nào khớp "bệnh viện".')).toBeInTheDocument();
  });

  it("tổ chức chưa có mẫu ⇒ báo trống, lối phụ vẫn đóng cho tới khi bấm", async () => {
    renderWithIntl(<TargetPicker orgId="o-empty" canPublish={false} busy={false} preselect={null} previous={null} onStart={vi.fn()} />);
    expect(await screen.findByText("Tổ chức chưa có mẫu đã đăng.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Chọn mẫu này" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("File mẫu (.docx)")).not.toBeInTheDocument();
    openFile();
    expect(screen.getByLabelText("File mẫu (.docx)")).toBeInTheDocument();
  });

  it("chưa biết org của dự án ⇒ đang tải, không báo tổ chức chưa có mẫu", () => {
    renderWithIntl(<TargetPicker orgId={undefined} canPublish={false} busy={false} preselect={null} previous={null} onStart={vi.fn()} />);
    expect(screen.getByRole("list", { name: "Đang tải danh sách mẫu…" })).toBeInTheDocument();
    expect(screen.queryByText("Tổ chức chưa có mẫu đã đăng.")).not.toBeInTheDocument();
  });

  it("ô thả file như màn tạo dự án: chọn xong hiện tên file, bỏ file thì ô thả quay lại", async () => {
    renderWithIntl(<TargetPicker orgId="o1" canPublish={false} busy={false} preselect={null} previous={null} onStart={vi.fn()} />);
    await radio();
    // Lối phụ đóng sẵn; bấm mở ngay tại chỗ, bấm lại thì đóng
    expect(screen.getByRole("button", { name: /Tải file mẫu/ })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("File mẫu (.docx)")).not.toBeInTheDocument();
    openFile();
    expect(screen.getByRole("button", { name: /Tải file mẫu/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Kéo thả file vào đây hoặc bấm để chọn")).toBeInTheDocument();
    expect(screen.getByText("Chỉ nhận file .docx")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("File mẫu (.docx)"), { target: { files: [new File(["x"], "mau.docx")] } });
    expect(screen.getByText("mau.docx")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Bỏ file mau.docx" }));
    expect(screen.queryByText("mau.docx")).not.toBeInTheDocument();
    expect(screen.getByLabelText("File mẫu (.docx)")).toBeInTheDocument();
    openFile();
    expect(screen.queryByLabelText("File mẫu (.docx)")).not.toBeInTheDocument();
  });

  it("điền sẵn mẫu + bản từ thông báo và có lối quay về mẫu trước", async () => {
    const onStart = vi.fn();
    renderWithIntl(
      <TargetPicker
        orgId="o1"
        canPublish={false}
        busy={false}
        preselect={{ templateId: "t1", version: 2 }}
        previous={{ template_id: "t1", version: 1, name: "Mẫu ngân hàng", visibility: "org" }}
        onStart={onStart}
      />
    );
    // Mẫu có bản mới lấy từ danh sách đầy đủ rồi ghim lên đầu, chọn sẵn
    await waitFor(async () => expect(await radio()).toHaveAttribute("aria-checked", "true"));
    expect(screen.getByText("Có bản mới")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: VERSION })).toHaveTextContent("Bản 2");
    fireEvent.click(screen.getByRole("button", { name: "Chọn lại mẫu trước" }));
    expect(onStart).toHaveBeenCalledWith({ kind: "template", template_id: "t1", version: 1 });
  });

  it("chỉ Lead thấy ô đăng lên thư viện; Analyst tải file làm bản riêng", async () => {
    const onStart = vi.fn();
    const file = new File(["x"], "mau.docx");
    const { unmount } = renderWithIntl(<TargetPicker orgId="o1" canPublish={false} busy={false} preselect={null} previous={null} onStart={onStart} />);
    await radio();
    openFile();
    expect(screen.queryByLabelText("Đăng lên thư viện của tổ chức")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("File mẫu (.docx)"), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Xem lại thay đổi" }));
    expect(onStart).toHaveBeenCalledWith({ kind: "file", file });
    unmount();

    onStart.mockClear();
    renderWithIntl(<TargetPicker orgId="o1" canPublish busy={false} preselect={null} previous={null} onStart={onStart} />);
    await radio();
    openFile();
    fireEvent.change(screen.getByLabelText("File mẫu (.docx)"), { target: { files: [file] } });
    fireEvent.click(screen.getByLabelText("Đăng lên thư viện của tổ chức"));
    expect(screen.getByRole("button", { name: "Đăng mẫu và xem lại thay đổi" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Tên mẫu trong thư viện"), { target: { value: "Mẫu mới" } });
    fireEvent.click(screen.getByRole("button", { name: "Đăng mẫu và xem lại thay đổi" }));
    expect(onStart).toHaveBeenCalledWith({ kind: "file", file, publish_to_org: true, name: "Mẫu mới" });

    // Đăng thành bản mới của họ mẫu có sẵn: không cần tên, gửi template_id
    onStart.mockClear();
    await choose("Đăng vào", "Bản mới của Mẫu ngân hàng");
    expect(screen.queryByLabelText("Tên mẫu trong thư viện")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Đăng mẫu và xem lại thay đổi" }));
    expect(onStart).toHaveBeenCalledWith({ kind: "file", file, publish_to_org: true, template_id: "t1" });
  });

  it("bản dự án đang theo thì nút chính khoá; chọn bản khác của cùng mẫu thì bấm được", async () => {
    renderWithIntl(<TargetPicker orgId="o1" canPublish={false} busy={false} preselect={null} previous={null} current={{ template_id: "t1", version: 3 }} onStart={vi.fn()} />);
    fireEvent.click(await radio());
    expect(screen.getByText("Đang theo")).toBeInTheDocument();
    expect(screen.getByText("Dự án đang theo bản này")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Chọn mẫu Mẫu ngân hàng bản 3" })).toBeDisabled();
    await choose(VERSION, "Bản 2");
    expect(screen.getByRole("button", { name: "Chọn mẫu Mẫu ngân hàng bản 2" })).toBeEnabled();
  });
  it("đích mẫu chuẩn FlintFlow: bắt đầu bằng { kind: standard }, chọn ngôn ngữ thì kèm language", async () => {
    const onStart = vi.fn();
    renderWithIntl(<TargetPicker orgId="o1" canPublish={false} busy={false} preselect={null} previous={null} onStart={onStart} />);
    await radio();
    openStandard();
    expect(screen.getByRole("button", { name: /Mẫu chuẩn FlintFlow/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.queryByText(/FPT/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Chọn mẫu chuẩn" }));
    expect(onStart).toHaveBeenLastCalledWith({ kind: "standard" });
    await choose("Ngôn ngữ", "Tiếng Anh");
    fireEvent.click(screen.getByRole("button", { name: "Chọn mẫu chuẩn" }));
    expect(onStart).toHaveBeenLastCalledWith({ kind: "standard", language: "en" });
    openStandard();
    expect(screen.queryByRole("button", { name: "Chọn mẫu chuẩn" })).not.toBeInTheDocument();
  });

  it("previous_standard ⇒ Quay về mẫu trước bắt đầu bằng { kind: standard }", async () => {
    const onStart = vi.fn();
    renderWithIntl(<TargetPicker orgId="o1" canPublish={false} busy={false} preselect={null} previous={null} previousStandard onStart={onStart} />);
    await radio();
    fireEvent.click(screen.getByRole("button", { name: "Chọn lại mẫu trước" }));
    expect(onStart).toHaveBeenCalledWith({ kind: "standard" });
  });
});
