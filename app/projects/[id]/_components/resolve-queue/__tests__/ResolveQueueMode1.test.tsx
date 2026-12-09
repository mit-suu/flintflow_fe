import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mockServer } from "@/mocks/server";
import { renderWithIntl } from "@/test/intl";
import { FLAGS, Harness, flag, item, makeHandlers, queueOf } from "./resolve-queue-harness";

beforeAll(() => mockServer.listen({ onUnhandledRequest: "error" }));
beforeEach(() => window.localStorage.clear());
afterEach(() => mockServer.resetHandlers());
afterAll(() => mockServer.close());

// FLF-445: chế độ 1 - cờ thành thẻ nhóm cờ, sửa qua change request, không bỏ qua cờ
const RED = item("flag_red:FR1", "flag_red", { flag_ids: ["FR1"] });
const GROUP = item("flag_yellow_group:fixed:2.1", "flag_yellow_group", { flag_ids: ["FY1", "FY2", "FY3"] });

const start = async () => fireEvent.click(await screen.findByRole("button", { name: "Giải quyết lần lượt" }));
const crButton = () => screen.getByRole("button", { name: /Để AI đề xuất cách sửa cả nhóm/ });
/** Đang có CR mở / gói chờ duyệt: nút tạo CR ẩn hẳn (không để bấm rồi lỗi), dòng lý do nói vì sao. */
const noCrButton = () => expect(screen.queryByRole("button", { name: /Để AI đề xuất cách sửa cả nhóm/ })).not.toBeInTheDocument();

describe("ResolveQueueDock - chế độ 1", () => {
  it("dải đếm theo cờ; thẻ nhóm cờ có danh sách cờ, credit ước tính trước, không có lựa chọn bỏ qua", async () => {
    renderWithIntl(<Harness mode1 initial={queueOf(RED, GROUP)} handlers={makeHandlers()} />);
    expect(await screen.findByText("4 cờ nên xem")).toBeInTheDocument();
    await start();
    expect(screen.getByText("Cờ đỏ")).toBeInTheDocument();
    expect(screen.getByText("· còn 2 nhóm")).toBeInTheDocument();
    // Thẻ nhóm cờ: tiêu đề là tên nhóm, không hỏi "nên sửa thế nào?"
    expect(screen.queryByText(/nên sửa thế nào/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Bỏ qua/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Sửa trong chat/ })).not.toBeInTheDocument();
    // làm rõ 1 + đề xuất 1 lô × 1 + kiểm nhất quán 1 (giá mock = 1)
    await waitFor(() => expect(screen.getAllByText(/khoảng 3 credit/).length).toBeGreaterThan(0));
    expect(screen.getByText(/Thành 1 change request · Nguồn: Gap report/)).toBeInTheDocument();
    expect(screen.getByText("Người yêu cầu: BA Lan")).toBeInTheDocument();
  });

  it("FLF-519: Để AI đề xuất ⇒ các cờ của nhóm thành chip trong ô chat (người yêu cầu điền sẵn), thẻ nhường chỗ cho chat", async () => {
    const handlers = makeHandlers();
    renderWithIntl(<Harness mode1 initial={queueOf(GROUP)} reloads={[queueOf()]} handlers={handlers} />);
    await start();
    expect(screen.getAllByRole("checkbox")).toHaveLength(3);
    fireEvent.click(crButton());
    await waitFor(() => expect(handlers.createCrFromFlags).toHaveBeenCalledTimes(1));
    const req = handlers.createCrFromFlags.mock.calls[0][0];
    expect(req).toMatchObject({ requester: "BA Lan", flag_ids: ["FY1", "FY2", "FY3"], text: "" });
    expect(req.flag_messages).toMatchObject({ FY1: "Actor A mồ côi", FY3: "Actor C mồ côi" });
    expect(req.title).toContain("2.1 Actors");
    // Việc quyết tiếp ở chat: không có dòng "→ CR-xxx" (CR chưa tạo tới khi người dùng gửi)
    expect(handlers.postChatLine).not.toHaveBeenCalled();
  });

  it("bỏ chọn một cờ ⇒ CR chỉ nhận cờ đang chọn; người yêu cầu sửa được trên thẻ", async () => {
    const handlers = makeHandlers();
    renderWithIntl(<Harness mode1 initial={queueOf(GROUP)} handlers={handlers} />);
    await start();
    fireEvent.click(screen.getByRole("checkbox", { name: "Actor C mồ côi" }));
    fireEvent.click(screen.getByRole("button", { name: "Sửa" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "PM Hoa" } });
    fireEvent.blur(screen.getByRole("textbox"));
    fireEvent.click(crButton());
    await waitFor(() => expect(handlers.createCrFromFlags).toHaveBeenCalled());
    expect(handlers.createCrFromFlags.mock.calls[0][0]).toMatchObject({ requester: "PM Hoa", flag_ids: ["FY1", "FY2"] });
  });

  it("tách nhóm: cờ bỏ chọn thành việc riêng ngay sau nhóm gốc, nhớ qua localStorage", async () => {
    renderWithIntl(<Harness mode1 initial={queueOf(GROUP)} handlers={makeHandlers()} />);
    await start();
    expect(screen.getByText("· còn 1 nhóm")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Actor C mồ côi" }));
    fireEvent.click(screen.getByRole("button", { name: "Tách 1 cờ bỏ chọn thành nhóm riêng" }));
    await waitFor(() => expect(screen.getByText("· còn 2 nhóm")).toBeInTheDocument());
    expect(screen.queryByText("Actor C mồ côi")).not.toBeInTheDocument();
    expect(JSON.parse(window.localStorage.getItem("ff:resolve-queue:split:p1") ?? "[]")).toEqual(["FY3"]);
  });

  it("đang có CR chưa xong ⇒ tạo CR khoá kèm lý do; Giữ nguyên vẫn dùng được, giữ từng cờ đang chọn", async () => {
    const handlers = makeHandlers();
    renderWithIntl(<Harness mode1 crLock={{ reason: "running", crId: "CR-007" }} initial={queueOf(GROUP)} reloads={[queueOf()]} handlers={handlers} />);
    await start();
    noCrButton();
    expect(screen.getByText(/Đang có CR-007 mở/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Giữ nguyên, kèm lý do/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Khách hàng đã xác nhận giữ nguyên các actor này" } });
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() => expect(handlers.keepFlag).toHaveBeenCalledTimes(3));
    expect(handlers.createCrFromFlags).not.toHaveBeenCalled();
    await waitFor(() => expect(handlers.postChatLine).toHaveBeenCalledWith(expect.stringMatching(/\(3 cờ\) → Giữ nguyên$/)));
  });

  it("FLF-528: nhóm cờ đỏ do AI có Giữ nguyên kèm lý do (hết chặn, BR-04), giữ từng cờ đang chọn", async () => {
    const aiRed = (id: string, message: string) => ({ ...flag(id, "red", message), rule_id: "ai_review" });
    const flags = [...FLAGS, aiRed("FA1", "Mâu thuẫn về thời hạn phiên"), aiRed("FA2", "Mâu thuẫn về dung lượng tệp")];
    const handlers = makeHandlers();
    const AI = item("flag_red:fixed:2.1", "flag_red", { flag_ids: ["FA1", "FA2"] });
    renderWithIntl(<Harness mode1 flags={flags} initial={queueOf(AI)} handlers={handlers} />);
    await start();
    expect(screen.getByRole("button", { name: /Để AI đề xuất cách sửa cả nhóm/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Giữ nguyên, kèm lý do/ }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Khách hàng xác nhận hai con số khác nhau là chủ ý" } });
    fireEvent.click(screen.getByRole("button", { name: "Áp dụng" }));
    await waitFor(() => expect(handlers.keepFlag).toHaveBeenCalledTimes(2));
    expect(handlers.keepFlag).toHaveBeenCalledWith("FA1", "Khách hàng xác nhận hai con số khác nhau là chủ ý");
    expect(handlers.keepFlag).toHaveBeenCalledWith("FA2", "Khách hàng xác nhận hai con số khác nhau là chủ ý");
  });

  it("FLF-528: cờ đỏ của luật code không có Giữ nguyên ở chế độ 1 (giữ nguyên vẫn chặn)", async () => {
    renderWithIntl(<Harness mode1 initial={queueOf(RED)} handlers={makeHandlers()} />);
    await start();
    expect(screen.getByRole("button", { name: /Để AI đề xuất cách sửa cả nhóm/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Giữ nguyên, kèm lý do/ })).not.toBeInTheDocument();
  });

  it("gói đang chờ Lead ⇒ báo lý do, không tạo CR", async () => {
    const handlers = makeHandlers();
    renderWithIntl(<Harness mode1 crLock={{ reason: "package" }} initial={queueOf(GROUP)} handlers={handlers} />);
    await start();
    noCrButton();
    expect(screen.getByText(/Gói đang chờ Lead duyệt/)).toBeInTheDocument();
  });
});
