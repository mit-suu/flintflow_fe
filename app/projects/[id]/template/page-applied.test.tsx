import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { Migration } from "@/types/template-migration";
import { takeAppliedNotice } from "../_components/template-migration/applied-notice";
import TemplateMigrationPage from "./page";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
const target = vi.hoisted(() => ({ to: { name: "Mẫu ngân hàng", version: 2 } as Record<string, unknown> }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "p1" }),
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: nav.push }),
  usePathname: () => "/projects/p1/template",
}));
vi.mock("@/lib/api/projects", () => ({ getProject: vi.fn(async () => ({ data: { id: "p1", name: "Lumen", organizationId: "o1", template_current: null } })) }));
vi.mock("@/lib/api/orgs", () => ({ fetchOrganization: vi.fn(async () => ({ role: "lead" })) }));
// Màn đổi mẫu có test riêng: ở đây chỉ cần nó báo "đã áp dụng"
vi.mock("../_components/template-migration/TemplateMigrationScreen", () => ({
  default: ({ onApplied }: { onApplied?: (m: Migration) => void }) => (
    <button
      type="button"
      onClick={() =>
        onApplied?.({ to: target.to, translation_summary: { translated: 4, untranslated: 2, sections: [{ section_id: "s1", title: "Phạm vi" }] } } as unknown as Migration)
      }
    >
      apply
    </button>
  ),
}));

describe("TemplateMigrationPage – áp dụng xong", () => {
  it("về workspace, mang theo câu báo kết quả (kể cả đoạn chưa dịch được)", async () => {
    renderWithIntl(<TemplateMigrationPage />);
    fireEvent.click(await screen.findByRole("button", { name: "apply" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/projects/p1"));
    const notice = takeAppliedNotice("p1") ?? "";
    expect(notice).toMatch(/Đã chuyển tài liệu sang mẫu Mẫu ngân hàng/);
    expect(notice).toMatch(/2 đoạn chưa dịch được.*Phạm vi/);
  });

  it("mẫu chuẩn FlintFlow (không có số bản) ⇒ câu báo không kèm (bản 0)", async () => {
    target.to = { name: "Mẫu chuẩn FlintFlow", version: 0, standard: true, template_id: null };
    renderWithIntl(<TemplateMigrationPage />);
    fireEvent.click(await screen.findByRole("button", { name: "apply" }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/projects/p1"));
    const notice = takeAppliedNotice("p1") ?? "";
    expect(notice).toMatch(/^Đã chuyển tài liệu sang mẫu Mẫu chuẩn FlintFlow./);
    expect(notice).not.toMatch(/bản 0/);
  });
});
