import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithIntl } from "@/test/intl";
import { reportCreditBlock } from "@/lib/credit-block";
import { isInternalPath } from "./safe-return-to";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }), usePathname: () => "/projects/p1" }));
const listChangeTurns = vi.fn();
const getRunEstimate = vi.fn();
const listCrs = vi.fn();
const requestCreditTopup = vi.fn();
vi.mock("@/lib/api/spine", () => ({ listChangeTurns: (...a: unknown[]) => listChangeTurns(...a) }));
vi.mock("@/lib/api/pipeline", () => ({ getRunEstimate: (...a: unknown[]) => getRunEstimate(...a) }));
vi.mock("@/lib/api/change-requests", () => ({ listCrs: (...a: unknown[]) => listCrs(...a) }));
vi.mock("@/lib/api/billing", () => ({ requestCreditTopup: (...a: unknown[]) => requestCreditTopup(...a) }));

import OutOfCreditHost from "./out-of-credit-dialog";

const turn = (sections: string[], over = {}) => ({ turn_id: "t", kind: "step", undone: false, sections, ...over });

beforeEach(() => {
  vi.clearAllMocks();
  listChangeTurns.mockResolvedValue({ data: { turns: [turn(["a", "b"]), turn(["b", "c"]), turn(["z"], { undone: true })], import_seed_at: null, sections_since_import: [] } });
  getRunEstimate.mockResolvedValue({ data: { credits_total: 137, screen_estimate: { min: 5, max: 9, basis: "guess" } } });
  listCrs.mockResolvedValue({ data: [{ cr_id: "CR-001" }, { cr_id: "CR-002" }] });
  requestCreditTopup.mockResolvedValue({ data: {} });
});

describe("OutOfCreditHost", () => {
  it("không có báo hết credit ⇒ không hiện gì", () => {
    renderWithIntl(<OutOfCreditHost projectId="p1" canTopUp baselined={false} />);
    expect(screen.queryByText("Hết credit")).toBeNull();
  });

  it("Lead trước baseline: credit cần / còn, đã làm, còn lại (ước tính), Nạp credit sang trang nạp kèm need + returnTo", async () => {
    renderWithIntl(<OutOfCreditHost projectId="p1" canTopUp baselined={false} />);
    act(() => reportCreditBlock({ cost: 12, available: 3, resumable: true }));
    expect(screen.getByText("Việc vừa rồi cần khoảng 12 credit, ví tổ chức còn 3.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Đã làm: 2 lượt thay đổi, 3 mục.")).toBeInTheDocument());
    expect(screen.getByText(/Còn lại: khoảng 140 credit/)).toBeInTheDocument();
    expect(screen.getByText(/ước tính, chốt lại sau khi có danh sách màn hình/)).toBeInTheDocument();
    expect(screen.getByText(/Phần đã làm vẫn được giữ/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Nạp credit" }));
    expect(push).toHaveBeenCalledWith("/home/billing?need=137&returnTo=%2Fprojects%2Fp1");
  });

  it("Analyst sau baseline: số CR đã ghi, Gửi Lead gọi yêu cầu nạp, việc lẻ là làm lại việc đó", async () => {
    renderWithIntl(<OutOfCreditHost projectId="p1" canTopUp={false} baselined />);
    act(() => reportCreditBlock({ cost: 40, available: 5, resumable: false }));
    await waitFor(() => expect(screen.getByText(/2 yêu cầu thay đổi đã ghi/)).toBeInTheDocument());
    expect(getRunEstimate).not.toHaveBeenCalled();
    expect(screen.getByText("Nạp credit xong, bạn làm lại việc vừa rồi.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nạp credit" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Gửi Lead" }));
    await waitFor(() => expect(screen.getByText("Đã gửi yêu cầu nạp credit cho Lead.")).toBeInTheDocument());
    expect(requestCreditTopup).toHaveBeenCalledWith({ projectId: "p1", needed: 35 });
  });
});

describe("isInternalPath", () => {
  it("chỉ đường dẫn trong app", () => {
    expect(isInternalPath("/home/billing?need=5")).toBe(true);
    for (const bad of ["//evil.com", "https://evil.com", "/a\\b", "/\t/evil.com", "", null]) expect(isInternalPath(bad)).toBe(false);
  });
});
