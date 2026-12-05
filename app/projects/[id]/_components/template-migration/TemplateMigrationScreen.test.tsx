import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiClientError } from "@/lib/api/client";
import { renderWithIntl } from "@/test/intl";
import type { Migration } from "@/types/template-migration";
import { migrationFixture } from "./migration-fixture.test-helper";
import TemplateMigrationScreen from "./TemplateMigrationScreen";

const api = vi.hoisted(() => ({
  patchMigrationMapping: vi.fn(),
  restoreTemplateMigration: vi.fn(),
  listTemplateMigrations: vi.fn(),
  getTemplateMigration: vi.fn(),
  startTemplateMigration: vi.fn(),
  patchMigrationPairs: vi.fn(),
  confirmMigrationMapping: vi.fn(),
  patchMigrationDecisions: vi.fn(),
  markMigrationReady: vi.fn(),
  cancelTemplateMigration: vi.fn(),
  applyTemplateMigration: vi.fn(),
  revertTemplateMigration: vi.fn(),
}));
vi.mock("@/lib/api/template-migration", () => api);
vi.mock("@/lib/api/token-store", async (importOriginal) => ({ ...(await importOriginal<object>()), getActiveOrgId: () => "o1" }));
vi.mock("@/lib/api/org-library", () => ({
  listOrgTemplates: vi.fn(async () => []),
  listOrgTemplatesPage: vi.fn(async (_org: string, query: { page: number; limit?: number }) => ({ items: [], meta: { page: query.page, limit: query.limit ?? 20, total: 0, totalPages: 1 } })),
}));

/** Bước chọn mẫu: mở lối phụ "Tải file mẫu" (đóng sẵn) rồi lấy ô chọn file. */
const openFilePanel = async () => {
  fireEvent.click(await screen.findByRole("button", { name: /Tải file mẫu/ }));
  return screen.getByLabelText("File mẫu (.docx)");
};

const summaryOf = (m: Migration) => ({ id: m.id, state: m.state, direction: m.direction, revertable: m.revertable, revert_blocked_reason: m.revert_blocked_reason, previous_template: m.previous_template, previous_standard: m.previous_standard, to: { template_id: m.to.template_id, standard: m.to.standard, version: m.to.version, name: m.to.name }, created_at: m.created_at, applied_at: m.applied_at });

/** Một lần đổi mẫu đang mở; BE là nguồn sự thật nên mỗi thao tác trả lại bản đầy đủ. */
const open = (m: Migration) => {
  api.listTemplateMigrations.mockResolvedValue([summaryOf(m)]);
  api.getTemplateMigration.mockResolvedValue(m);
};

beforeEach(() => vi.clearAllMocks());

/** Thẻ mục cũ ở tab Ghép mục (kéo được, Enter mở "Chuyển tới…"). */
const findCard = async (title: string) => {
  await screen.findByRole("region", { name: "Tài liệu hiện tại" });
  return [...document.querySelectorAll<HTMLElement>("[data-card]")].find((el) => el.textContent?.includes(title))!;
};

describe("TemplateMigrationScreen", () => {
  it("xem lại thay đổi → áp dụng (chốt ready rồi áp dụng) → báo ra ngoài để về workspace", async () => {
    const decisions = migrationFixture();
    const decided = migrationFixture({ decisions: [{ id: "e:o1", choice: "keep_custom" }], undecided: [] });
    const ready = migrationFixture({ state: "ready", decisions: decided.decisions, undecided: [] });
    const applied = migrationFixture({ state: "applied", applied_at: "2026-11-11T02:00:00.000Z", decisions: decided.decisions, undecided: [] });
    open(decisions);
    api.patchMigrationDecisions.mockResolvedValue(decided);
    api.markMigrationReady.mockResolvedValue(ready);
    api.applyTemplateMigration.mockResolvedValue(applied);
    const onChanged = vi.fn();
    const onApplied = vi.fn();

    renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="lead" onChanged={onChanged} onApplied={onApplied} />);
    fireEvent.keyDown(await findCard("Ghi chú triển khai"), { key: "Enter" });
    fireEvent.click(within(screen.getByRole("dialog", { name: /Chuyển “Ghi chú triển khai” tới/ })).getByRole("button", { name: "Mục giữ riêng" }));
    await waitFor(() => expect(api.patchMigrationDecisions).toHaveBeenCalledWith("p1", "m1", { decisions: [{ id: "e:o1", choice: "keep_custom" }] }));
    fireEvent.click(await screen.findByRole("button", { name: "Tiếp tục" }));
    fireEvent.click(await screen.findByRole("button", { name: "Áp dụng mẫu mới" }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.markMigrationReady).toHaveBeenCalledWith("p1", "m1");
    expect(api.applyTemplateMigration).toHaveBeenCalledWith("p1", "m1");
    await waitFor(() => expect(onApplied).toHaveBeenCalledWith(applied));
  });

  it("lần trước đã áp dụng ⇒ vào thẳng bước chọn mẫu, không hiện kết quả cũ (mục thiếu + hoàn tác ở workspace)", async () => {
    open(migrationFixture({ state: "applied", applied_at: "2026-11-11T02:00:00.000Z", undecided: [] }));
    renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="lead" preselect={{ templateId: "t1", version: 3 }} />);
    expect(await openFilePanel()).toBeInTheDocument();
    expect(screen.queryByText(/Đã chuyển tài liệu sang mẫu/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Hoàn tác lần đổi mẫu" })).not.toBeInTheDocument();
  });

  it("409 INVALID_STATE (người khác đã đổi bước) ⇒ đọc lại lần đổi mẫu", async () => {
    const ready = migrationFixture({ state: "ready", undecided: [] });
    open(ready);
    api.applyTemplateMigration.mockRejectedValue(new ApiClientError(409, "TEMPLATE_MIGRATION_INVALID_STATE", "x"));
    renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="lead" />);
    fireEvent.click(await screen.findByRole("button", { name: "Áp dụng mẫu mới" }));
    await waitFor(() => expect(api.listTemplateMigrations.mock.calls.length).toBeGreaterThan(1));
  });

  it("409 dữ liệu đổi giữa chừng ⇒ quay về bước xem lại kèm thông báo", async () => {
    const ready = migrationFixture({ state: "ready", undecided: [], decisions: [{ id: "e:o1", choice: "delete" }] });
    const back = migrationFixture({ state: "decisions", undecided: [], decisions: [{ id: "e:o1", choice: "delete" }] });
    open(ready);
    api.applyTemplateMigration.mockRejectedValue(new ApiClientError(409, "TEMPLATE_MIGRATION_STALE", "stale"));
    api.getTemplateMigration.mockResolvedValueOnce(ready).mockResolvedValue(back);
    api.listTemplateMigrations.mockResolvedValueOnce([summaryOf(ready)]).mockResolvedValue([summaryOf(back)]);

    renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="analyst" />);
    fireEvent.click(await screen.findByRole("button", { name: "Áp dụng mẫu mới" }));
    expect(await screen.findByText(/Dữ liệu tài liệu vừa thay đổi/)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Tiếp tục" })).toBeInTheDocument();
  });

  it("liên kết gãy (đổi ngược) hiện danh sách ngay ở bước áp dụng", async () => {
    open(migrationFixture({ state: "ready", direction: "reverse", undecided: [] }));
    api.applyTemplateMigration.mockRejectedValue(new ApiClientError(409, "TEMPLATE_MIGRATION_LINKS_BROKEN", "broken", { violations: ["UC-03 trỏ tới mục đã bị bỏ"] }));

    renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="lead" />);
    fireEvent.click(await screen.findByRole("button", { name: "Áp dụng mẫu mới" }));
    expect(await screen.findByText("UC-03 trỏ tới mục đã bị bỏ")).toBeInTheDocument();
  });

  it("chưa có lần đổi mẫu mở ⇒ chọn mẫu đích và bắt đầu từ file", async () => {
    api.listTemplateMigrations.mockResolvedValue([]);
    api.startTemplateMigration.mockResolvedValue(migrationFixture({ state: "mapping_review" }));
    const file = new File(["x"], "mau.docx");

    renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="analyst" />);
    fireEvent.change(await openFilePanel(), { target: { files: [file] } });
    fireEvent.click(screen.getByRole("button", { name: "Xem lại thay đổi" }));
    await waitFor(() => expect(api.startTemplateMigration).toHaveBeenCalledWith("p1", { kind: "file", file }));
    expect(await screen.findByRole("button", { name: "Tiếp tục" })).toBeInTheDocument();
    expect(screen.getByText(/2. Xem lại thay đổi/)).toHaveAttribute("aria-current", "step");
  });

  it("nhóm Thừa không còn lựa chọn Xoá dù BE cũ vẫn gửi; Quay về mẫu trước (previous_standard) bắt đầu bằng mẫu chuẩn", async () => {
    const base = migrationFixture();
    const legacy = { ...base, groups: { ...base.groups, extra: base.groups.extra.map((e) => ({ ...e, choices: ["keep_custom", "drop_from_print", "delete", "move_to:n1"] })) } };
    open(legacy);
    const { unmount } = renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="lead" />);
    fireEvent.keyDown(await findCard("Ghi chú triển khai"), { key: "Enter" });
    const picker = within(screen.getByRole("dialog", { name: /Chuyển “Ghi chú triển khai” tới/ }));
    expect(picker.getByRole("button", { name: "Mục giữ riêng" })).toBeInTheDocument();
    expect(picker.getByRole("button", { name: "Không in ra" })).toBeInTheDocument();
    expect(picker.queryByRole("button", { name: /Xoá/ })).toBeNull();
    unmount();

    const applied = migrationFixture({ state: "applied", applied_at: "2026-11-11T02:00:00.000Z", previous_standard: true, to: { ...base.to, template_id: null, standard: true, name: "Mẫu chuẩn FlintFlow" } });
    api.listTemplateMigrations.mockResolvedValue([summaryOf(applied)]);
    api.getTemplateMigration.mockResolvedValue(applied);
    api.startTemplateMigration.mockResolvedValue(migrationFixture());
    renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="lead" />);
    fireEvent.click(await screen.findByRole("button", { name: "Chọn lại mẫu trước" }));
    await waitFor(() => expect(api.startTemplateMigration).toHaveBeenCalledWith("p1", { kind: "standard" }));
  });

  it("apply_failed ⇒ Khôi phục rồi quay lại chọn mẫu", async () => {
    const failed = migrationFixture({ state: "apply_failed" });
    open(failed);
    api.restoreTemplateMigration.mockResolvedValue({ ...failed, state: "failed" });
    const onChanged = vi.fn();
    renderWithIntl(<TemplateMigrationScreen projectId="p1" orgId="o1" orgRole="lead" onChanged={onChanged} />);
    fireEvent.click(await screen.findByRole("button", { name: "Khôi phục" }));
    await waitFor(() => expect(api.restoreTemplateMigration).toHaveBeenCalledWith("p1", "m1"));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(await openFilePanel()).toBeInTheDocument();
  });
});
