import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import TemplateMigrationPage from "./page";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
const org = vi.hoisted(() => ({ role: "lead" as string }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "p1" }),
  useSearchParams: () => new URLSearchParams(nav.query),
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/projects/p1/template",
}));
vi.mock("@/lib/api/projects", () => ({ getProject: vi.fn(async () => ({ data: { id: "p1", name: "Lumen", organizationId: "o1", template_current: null } })) }));
vi.mock("@/lib/api/orgs", () => ({ fetchOrganization: vi.fn(async () => ({ role: org.role })) }));
vi.mock("@/lib/api/flags", () => ({ listFlags: vi.fn(async () => ({ data: [] })), keepFlag: vi.fn(), waiveFlag: vi.fn(), recomputeFlags: vi.fn() }));
vi.mock("@/lib/api/template-migration", () => ({ listTemplateMigrations: vi.fn(async () => []), getTemplateMigration: vi.fn() }));
vi.mock("@/lib/api/org-library", () => ({
  listOrgTemplates: vi.fn(async () => []),
  listOrgTemplatesPage: vi.fn(async (_org: string, query: { page: number; limit?: number }) => ({ items: [], meta: { page: query.page, limit: query.limit ?? 20, total: 0, totalPages: 1 } })),
}));

beforeEach(() => {
  nav.query = "";
  nav.replace.mockReset();
  org.role = "lead";
});

describe("TemplateMigrationPage", () => {
  it("trang riêng: nút quay lại tài liệu, tiêu đề + tên dự án, bước chọn mẫu", async () => {
    nav.query = "template_id=t1&version=2";
    renderWithIntl(<TemplateMigrationPage />);
    expect(screen.getByRole("link", { name: "Quay lại tài liệu" })).toHaveAttribute("href", "/projects/p1");
    // Đầu trang dựng lại khi hết tải (đi cùng cột nội dung) ⇒ đợi bước chọn mẫu rồi mới đọc
    expect(await screen.findByRole("button", { name: /Tải file mẫu/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Đổi mẫu tài liệu" })).toBeInTheDocument();
    expect(screen.getByText("Lumen")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Viewer ⇒ về workspace", async () => {
    org.role = "viewer";
    renderWithIntl(<TemplateMigrationPage />);
    await waitFor(() => expect(nav.replace).toHaveBeenCalledWith("/projects/p1"));
  });
});
