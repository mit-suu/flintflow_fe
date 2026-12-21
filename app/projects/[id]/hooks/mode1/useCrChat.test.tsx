/**
 * FLF-400: lệnh gửi vào CR đang mở (chip "Sửa tài liệu" ở mode 1) — bấm Gửi / Enter hai lần liền chỉ được gửi một lần.
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { renderHookWithIntl } from "@/test/intl";
import type { CrDetail } from "@/types/change-request";
import { useCrChat } from "./useCrChat";

const api = vi.hoisted(() => ({ listCrs: vi.fn(), getCr: vi.fn(), sendCrMessage: vi.fn(), answerClarifications: vi.fn(), cancelCr: vi.fn(), runCrAction: vi.fn(), createCr: vi.fn() }));

vi.mock("@/lib/api/change-requests", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listCrs: api.listCrs,
  getCr: api.getCr,
  sendCrMessage: api.sendCrMessage,
  answerClarifications: api.answerClarifications,
  cancelCr: api.cancelCr,
  runCrAction: api.runCrAction,
  createCr: api.createCr,
}));

const detail = {
  change_request: { cr_id: "CR-001", status: "draft", paused: null, amendments: [], clarifications: [], materials: [] },
  locations: [],
  groups: [],
  pending_questions: [],
} as unknown as CrDetail;

beforeEach(() => {
  api.listCrs.mockReset().mockResolvedValue({ data: [{ cr_id: "CR-001", status: "draft", created_by: "u1" }] });
  api.getCr.mockReset().mockResolvedValue({ data: detail });
  api.sendCrMessage.mockReset().mockResolvedValue({ data: { ...detail, message: { kind: "answer", reply: "Không vẽ lại hình." } } });
});

describe("useCrChat - gửi lặp (FLF-400)", () => {
  it("send gọi 2 lần trong cùng một tick ⇒ sendCrMessage chỉ gọi 1 lần; xong thì gửi tiếp được", async () => {
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());

    await act(async () => {
      await Promise.all([result.current.send("không vẽ lại hình à?"), result.current.send("không vẽ lại hình à?")]);
    });
    expect(api.sendCrMessage).toHaveBeenCalledTimes(1);

    await act(async () => result.current.send("còn mục 3.2 thì sao?"));
    expect(api.sendCrMessage).toHaveBeenCalledTimes(2);
  });
});

describe("useCrChat - trả lời câu làm rõ ⇒ tự chạy tiếp đề xuất (P08, CR #6)", () => {
  const withStatus = (status: string, locations: unknown[] = []) =>
    ({ ...detail, change_request: { ...detail.change_request, status }, locations, pending_questions: status === "awaiting_answers" ? ["Giữ bản nào?"] : [] }) as unknown as CrDetail;
  const loc = { location_id: "L001", section_id: "fixed:2.2", path: "use_cases[id=UC09]", conclusion: null, proposal: null, verify: null, manual: false, found_by: ["keyword"] };

  it("answers ⇒ impact ⇒ propose, không dừng ở 'Tiếp tục - AI đề xuất sửa'", async () => {
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-001", status: "awaiting_answers", created_by: "u1" }] });
    api.getCr.mockResolvedValue({ data: withStatus("awaiting_answers") });
    api.answerClarifications.mockResolvedValue({ data: withStatus("impact_review") });
    api.runCrAction.mockImplementation(async (_p: string, _id: string, action: string) =>
      action === "impact" ? { data: withStatus("impact_review", [loc]) } : { data: withStatus("proposing", [{ ...loc, conclusion: "not_related" }]) }
    );
    const { result } = renderHookWithIntl(() => useCrChat("p-answer", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail?.change_request.status).toBe("awaiting_answers"));

    await act(async () => {
      result.current.answer(["Giữ bản của Huy"]);
    });
    await waitFor(() => expect(api.runCrAction.mock.calls.map((c) => c[2])).toEqual(expect.arrayContaining(["impact", "propose"])));
  });
});

const asking = {
  ...detail,
  change_request: { ...detail.change_request, status: "awaiting_answers", clarifications: [{ round: 1, questions: ["Màn nào?"], answers: [], suggestions: [[]] }] },
  pending_questions: ["Màn nào?"],
} as unknown as CrDetail;

describe("useCrChat - trả lời làm rõ là lời rút lại (FLF-439)", () => {
  beforeEach(() => {
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-001", status: "awaiting_answers", created_by: "u1" }] });
    api.getCr.mockResolvedValue({ data: asking });
    api.answerClarifications.mockReset().mockResolvedValue({ data: asking });
    api.cancelCr.mockReset().mockResolvedValue({ data: { ...asking, change_request: { ...asking.change_request, status: "cancelled" } } });
    api.runCrAction.mockReset().mockResolvedValue({ data: asking });
  });

  it("gõ lời rút lại ⇒ gửi qua tin nhắn để AI đọc (không đoán bằng từ khoá); AI báo withdraw_suggested ⇒ hỏi huỷ; Huỷ ⇒ cancelCr kèm câu đã gõ", async () => {
    const suggested = { ...asking, change_request: { ...asking.change_request, status: "impact_review", withdraw_suggested: true }, pending_questions: [] };
    api.sendCrMessage.mockResolvedValue({ data: { ...suggested, message: { kind: "clarified" } } });
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());

    await act(async () => result.current.send("thôi không sửa nữa"));
    expect(api.sendCrMessage).toHaveBeenCalledWith("p1", "CR-001", "thôi không sửa nữa");
    expect(api.answerClarifications).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.withdrawAsk).toEqual(["thôi không sửa nữa"]));
    expect(api.runCrAction).not.toHaveBeenCalled();

    await act(async () => result.current.confirmWithdraw());
    await waitFor(() => expect(api.cancelCr).toHaveBeenCalledWith("p1", "CR-001", expect.stringContaining("thôi không sửa nữa")));
    await waitFor(() => expect(result.current.withdrawAsk).toBeNull());
  });

  it("thẻ câu hỏi: câu có chữ 'không sửa' vẫn gửi thẳng làm câu trả lời, không hỏi trước (AI mới quyết)", async () => {
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());
    act(() => result.current.answer(["không sửa gì nữa"]));
    await waitFor(() => expect(api.answerClarifications).toHaveBeenCalledWith("p1", "CR-001", ["không sửa gì nữa"]));
    expect(result.current.withdrawAsk).toBeNull();
    expect(api.cancelCr).not.toHaveBeenCalled();
  });

  it("AI đọc câu đã gửi là lời rút lại (withdraw_suggested) ⇒ dừng, hỏi huỷ CR; 'gửi làm câu trả lời' ⇒ đi tiếp, không gửi lại", async () => {
    const suggested = { ...asking, change_request: { ...asking.change_request, status: "impact_review", withdraw_suggested: true }, pending_questions: [] } as unknown as CrDetail;
    api.answerClarifications.mockResolvedValue({ data: suggested });
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());

    act(() => result.current.answer(["khách đổi ý rồi, khỏi làm cái này"]));
    await waitFor(() => expect(result.current.withdrawAsk).toEqual(["khách đổi ý rồi, khỏi làm cái này"]));
    expect(result.current.withdrawAfterAnswer).toBe(true);
    expect(api.runCrAction).not.toHaveBeenCalled();

    act(() => result.current.answerAnyway());
    await waitFor(() => expect(api.runCrAction).toHaveBeenCalled());
    expect(api.answerClarifications).toHaveBeenCalledTimes(1);
    expect(result.current.withdrawAsk).toBeNull();
    expect(result.current.withdrawAfterAnswer).toBe(false);
  });
});

describe("useCrChat - lời rút lại ngoài vòng hỏi, bong bóng tạm", () => {
  const proposing = { ...detail, change_request: { ...detail.change_request, status: "proposing" } } as unknown as CrDetail;
  beforeEach(() => {
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-001", status: "proposing", created_by: "u1" }] });
    api.getCr.mockResolvedValue({ data: proposing });
    api.runCrAction.mockReset().mockResolvedValue({ data: proposing });
  });

  it("CR đã có đề xuất, AI báo `withdraw` ⇒ hỏi huỷ CR với đúng chữ đã gõ, không chạy bước nào", async () => {
    api.sendCrMessage.mockResolvedValue({ data: { ...proposing, message: { kind: "withdraw" } } });
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());
    await act(async () => result.current.send("thôi không đổi nữa"));
    expect(result.current.withdrawAsk).toEqual(["thôi không đổi nữa"]);
    expect(api.runCrAction).not.toHaveBeenCalled();
  });

  it("cờ withdraw_suggested còn sót từ lượt làm rõ trước không bật thẻ hỏi huỷ khi tin là lệnh gộp", async () => {
    const stale = { ...proposing, change_request: { ...proposing.change_request, withdraw_suggested: true } };
    api.sendCrMessage.mockResolvedValue({ data: { ...stale, message: { kind: "amended" } } });
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());
    await act(async () => result.current.send("thêm cả bản mobile"));
    expect(result.current.withdrawAsk).toBeNull();
  });

  it("BE đã lưu câu vừa gõ ⇒ bỏ bong bóng tạm ngay, trong lúc các bước sau còn chạy (không hiện hai lần)", async () => {
    let finishStep: (v: unknown) => void = () => {};
    api.sendCrMessage.mockResolvedValue({ data: { ...proposing, change_request: { ...proposing.change_request, status: "impact_review" }, message: { kind: "clarified" } } });
    api.runCrAction.mockImplementation(() => new Promise((r) => (finishStep = r)));
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());
    act(() => void result.current.send("Đổi theo CR và sửa cả chỗ cũ"));
    await waitFor(() => expect(api.runCrAction).toHaveBeenCalled());
    expect(result.current.outgoing).toBeNull();
    await act(async () => finishStep({ data: proposing }));
  });
});

describe("useCrChat - gõ tự do lúc AI đang hỏi (FLF-546)", () => {
  const askingTwo = {
    ...asking,
    change_request: { ...asking.change_request, clarifications: [{ round: 1, questions: ["Đổi phần nào?", "Mức nào?"], answers: [], suggestions: [[], []] }] },
    pending_questions: ["Đổi phần nào?", "Mức nào?"],
  } as unknown as CrDetail;

  beforeEach(() => {
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-001", status: "awaiting_answers", created_by: "u1" }] });
    api.getCr.mockResolvedValue({ data: askingTwo });
    api.answerClarifications.mockReset();
    api.runCrAction.mockReset().mockResolvedValue({ data: askingTwo });
  });

  it("đang hỏi nhiều câu, gõ đổi ý ⇒ không chặn, gửi qua tin nhắn; AI lưu làm câu trả lời tự do (clarified) ⇒ chạy tiếp", async () => {
    const clarified = { ...askingTwo, change_request: { ...askingTwo.change_request, status: "impact_review" }, pending_questions: [] };
    api.sendCrMessage.mockResolvedValue({ data: { ...clarified, message: { kind: "clarified" } } });
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());

    await act(async () => result.current.send("vẽ lại sơ đồ thôi, sơ đồ hiện tại xấu"));
    expect(result.current.error).toBeNull();
    expect(api.sendCrMessage).toHaveBeenCalledWith("p1", "CR-001", "vẽ lại sơ đồ thôi, sơ đồ hiện tại xấu");
    expect(api.answerClarifications).not.toHaveBeenCalled();
    await waitFor(() => expect(api.runCrAction).toHaveBeenCalledWith("p1", "CR-001", "impact"));
  });

  it("đang hỏi, gõ câu hỏi ⇒ AI trả lời; không gọi /answers, không chạy tiếp, thẻ câu hỏi giữ", async () => {
    api.sendCrMessage.mockResolvedValue({ data: { ...askingTwo, message: { kind: "answer", reply: "Có vẽ lại." } } });
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());

    await act(async () => result.current.send("không vẽ lại hình à?"));
    expect(api.sendCrMessage).toHaveBeenCalledWith("p1", "CR-001", "không vẽ lại hình à?");
    expect(api.answerClarifications).not.toHaveBeenCalled();
    expect(api.runCrAction).not.toHaveBeenCalled();
    expect(result.current.detail?.pending_questions).toHaveLength(2);
  });
});

describe("useCrChat - tạo CR từ cờ dạng chip (FLF-445, FLF-519)", () => {
  it("startFromFlags chỉ đặt chip cờ (chưa tạo CR); ô gõ trống gửi được; tạo CR mang flag_ids, mô tả trống, tiêu đề từ chip", async () => {
    api.listCrs.mockResolvedValue({ data: [] });
    api.createCr.mockReset().mockResolvedValue({ data: { ...detail, change_request: { ...detail.change_request, cr_id: "CR-009", flag_ids: ["FY1"] } } });
    api.runCrAction.mockReset().mockResolvedValue({ data: null });
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.startFromFlags([{ id: "FY1", title: "NFR-01 · Thiếu tiêu chí đo" }], " BA "));
    expect(api.createCr).not.toHaveBeenCalled();
    expect(result.current.prefill).toMatchObject({ kind: "gap_report", requester: "BA", flags: [{ id: "FY1" }] });
    expect(result.current.canSendEmpty).toBe(true);
    await act(async () => result.current.send(""));
    expect(result.current.pending).toBe("");
    await act(async () => result.current.startCr({ kind: "gap_report", requester: "BA" }));
    expect(api.createCr).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ flag_ids: ["FY1"], description: "", title: "NFR-01 · Thiếu tiêu chí đo", source: expect.objectContaining({ kind: "gap_report" }) })
    );
    await waitFor(() => expect(result.current.detail?.change_request.cr_id).toBe("CR-009"));
  });

  it("gỡ chip cờ cuối ⇒ không gửi rỗng được nữa, có cờ báo đã gỡ; chữ gõ vẫn gửi thành CR không có flag_ids", async () => {
    api.listCrs.mockResolvedValue({ data: [] });
    api.createCr.mockReset().mockResolvedValue({ data: { ...detail, change_request: { ...detail.change_request, cr_id: "CR-010" } } });
    api.runCrAction.mockReset().mockResolvedValue({ data: null });
    const { result } = renderHookWithIntl(() => useCrChat("p1", true, undefined, "u1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.startFromFlags([{ id: "FY1", title: "a" }]));
    act(() => result.current.removePrefillFlag("FY1"));
    expect(result.current.canSendEmpty).toBe(false);
    expect(result.current.prefill?.flagsRemoved).toBe(true);
    await act(async () => result.current.send(""));
    expect(result.current.pending).toBeNull();
    await act(async () => result.current.send("Thêm tiêu chí đo cho NFR-01"));
    await act(async () => result.current.startCr({ kind: "gap_report", requester: "BA" }));
    expect(api.createCr.mock.calls[0][1]).not.toHaveProperty("flag_ids");
  });
});

describe("useCrChat - nạp lại CR đang mở (E2E 24/11 #3)", () => {
  const d = (cr_id: string) => ({ ...detail, change_request: { ...detail.change_request, cr_id } }) as unknown as CrDetail;

  it("reloadOpen() sau khi tạo CR mới ⇒ khung chat nhận CR mới nhất, không cần tải lại trang", async () => {
    api.listCrs.mockResolvedValue({ data: [] });
    api.getCr.mockImplementation(async (_p: string, id: string) => ({ data: d(id) }));
    const { result } = renderHookWithIntl(() => useCrChat("p-reload", true, undefined, "u1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.detail).toBeNull();

    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-010", status: "draft", created_by: "u1" }, { cr_id: "CR-009", status: "draft", created_by: "u1" }] });
    act(() => result.current.reloadOpen());
    await waitFor(() => expect(result.current.detail?.change_request.cr_id).toBe("CR-010"));
  });

  it("reloadOpen('CR-007') ⇒ mở đúng CR đó nếu là CR đang mở của mình; CR của người khác thì giữ CR mới nhất của mình", async () => {
    api.listCrs.mockResolvedValue({
      data: [
        { cr_id: "CR-010", status: "draft", created_by: "u1" },
        { cr_id: "CR-008", status: "draft", created_by: "u2" },
        { cr_id: "CR-007", status: "draft", created_by: "u1" },
      ],
    });
    api.getCr.mockImplementation(async (_p: string, id: string) => ({ data: d(id) }));
    const { result } = renderHookWithIntl(() => useCrChat("p-prefer", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail?.change_request.cr_id).toBe("CR-010"));

    act(() => result.current.reloadOpen("CR-007"));
    await waitFor(() => expect(result.current.detail?.change_request.cr_id).toBe("CR-007"));

    act(() => result.current.reloadOpen("CR-008"));
    await waitFor(() => expect(result.current.detail?.change_request.cr_id).toBe("CR-010"));
  });
});

describe("useCrChat - tải lại lúc đang ghi (FLF-480 B17)", () => {
  const withStatus = (status: string) => ({ ...detail, change_request: { ...detail.change_request, status } }) as unknown as CrDetail;

  it("nạp CR ở ready_to_submit, đọc lại thấy written ⇒ detail về null, báo trang tải lại tài liệu", async () => {
    const onWritten = vi.fn();
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-001", status: "ready_to_submit", created_by: "u1" }] });
    api.getCr.mockReset().mockResolvedValueOnce({ data: withStatus("ready_to_submit") }).mockResolvedValue({ data: withStatus("written") });
    const { result } = renderHookWithIntl(() => useCrChat("p-b17", true, onWritten, "u1"));
    await waitFor(() => expect(result.current.detail?.change_request.status).toBe("ready_to_submit"));

    // cửa sổ được focus ⇒ đọc lại
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    await waitFor(() => expect(result.current.detail).toBeNull());
    expect(onWritten).toHaveBeenCalledWith("CR-001", []);
  });

  it("gửi lệnh mới khi CR đã written ở nơi khác ⇒ không gộp vào CR cũ (không gọi amend)", async () => {
    api.sendCrMessage.mockClear();
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-001", status: "ready_to_submit", created_by: "u1" }] });
    api.getCr.mockReset().mockResolvedValueOnce({ data: withStatus("ready_to_submit") }).mockResolvedValue({ data: withStatus("written") });
    const { result } = renderHookWithIntl(() => useCrChat("p-b17b", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail?.change_request.status).toBe("ready_to_submit"));

    await act(async () => result.current.send("thêm mục 3.3"));
    expect(api.sendCrMessage).not.toHaveBeenCalled();
    expect(result.current.detail).toBeNull();
    expect(result.current.pending).toBe("thêm mục 3.3");
  });
});

describe("useCrChat - 'Phiên mới' bỏ CR đang mở khỏi khung chat (FLF-480 B17)", () => {
  const withStatus = (status: string, crId = "CR-002") => ({ ...detail, change_request: { ...detail.change_request, cr_id: crId, status } }) as unknown as CrDetail;
  beforeEach(() => window.sessionStorage.clear());

  it("CR awaiting_answers ⇒ leaveOpen ẩn khỏi chat, tải lại không nạp lại; reloadOpen('CR-002') mở lại", async () => {
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-002", status: "awaiting_answers", created_by: "u1" }] });
    api.getCr.mockReset().mockResolvedValue({ data: withStatus("awaiting_answers") });
    const { result } = renderHookWithIntl(() => useCrChat("p-hide", true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail?.change_request.cr_id).toBe("CR-002"));

    await act(async () => result.current.leaveOpen());
    expect(result.current.detail).toBeNull();
    expect(result.current.hiddenOpen).toBe("CR-002");
    expect(window.sessionStorage.getItem("ff-cr-chat:p-hide:hidden")).toBe("CR-002");

    await act(async () => result.current.reloadOpen());
    await waitFor(() => expect(api.listCrs.mock.calls.length).toBeGreaterThan(1));
    expect(result.current.detail).toBeNull();
    expect(result.current.hiddenOpen).toBe("CR-002");

    act(() => result.current.reloadOpen("CR-002"));
    await waitFor(() => expect(result.current.detail?.change_request.cr_id).toBe("CR-002"));
    expect(result.current.hiddenOpen).toBeNull();
    expect(window.sessionStorage.getItem("ff-cr-chat:p-hide:hidden")).toBeNull();
  });

  it("tải lại trang trong cùng tab (hook mới, cùng sessionStorage) ⇒ CR đã ẩn không tự quay lại", async () => {
    window.sessionStorage.setItem("ff-cr-chat:p-hide2:hidden", "CR-002");
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-002", status: "awaiting_answers", created_by: "u1" }] });
    api.getCr.mockReset().mockResolvedValue({ data: withStatus("awaiting_answers") });
    const { result } = renderHookWithIntl(() => useCrChat("p-hide2", true, undefined, "u1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.detail).toBeNull();
    expect(result.current.hiddenOpen).toBe("CR-002");
  });

  it("CR ready_to_submit mà BE đã ghi xong ⇒ leaveOpen không ẩn: báo đã ghi, tải lại tài liệu, không có dòng 'vẫn đang mở'", async () => {
    const onWritten = vi.fn();
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-002", status: "ready_to_submit", created_by: "u1" }] });
    api.getCr.mockReset().mockResolvedValueOnce({ data: withStatus("ready_to_submit") }).mockResolvedValue({ data: withStatus("written") });
    const { result } = renderHookWithIntl(() => useCrChat("p-hide3", true, onWritten, "u1"));
    await waitFor(() => expect(result.current.detail?.change_request.status).toBe("ready_to_submit"));

    await act(async () => result.current.leaveOpen());
    expect(result.current.detail).toBeNull();
    expect(result.current.sent).toBe("CR-002");
    expect(onWritten).toHaveBeenCalledWith("CR-002", []);
    expect(result.current.hiddenOpen).toBeNull();
  });
});

describe("useCrChat - còn chỗ xung đột thì không tự kiểm (FLF-474, 7a)", () => {
  const edit = { location_id: "L001", section_id: "fixed:2.2", path: "use_cases[id=UC09]", conclusion: "edit", proposal: { new_text: "X" }, verify: null, manual: false, found_by: ["keyword"] };
  const manualFix = (locations: unknown[]) =>
    ({ ...detail, change_request: { ...detail.change_request, status: "manual_fix" }, locations }) as unknown as CrDetail;

  const run = async (projectId: string, d: CrDetail) => {
    window.localStorage.setItem(`ff-cr-chat:${projectId}:CR-001:accepted`, JSON.stringify(["L001|edit|X||[]"]));
    api.listCrs.mockResolvedValue({ data: [{ cr_id: "CR-001", status: "manual_fix", created_by: "u1" }] });
    api.getCr.mockResolvedValue({ data: d });
    const { result } = renderHookWithIntl(() => useCrChat(projectId, true, undefined, "u1"));
    await waitFor(() => expect(result.current.detail?.change_request.status).toBe("manual_fix"));
    return result;
  };

  it("mọi chỗ đã đồng ý, không xung đột ⇒ tự kiểm lại", async () => {
    const result = await run("p-noconf", manualFix([edit]));
    expect(result.current.canContinue).toBe(true);
  });

  it("còn chỗ xung đột (đã đồng ý từ trước) ⇒ nextAuto trả null: chờ người dùng, không kiểm", async () => {
    const result = await run("p-conf", manualFix([{ ...edit, conflict: { at_proposal: "a", current: "b", proposal: "X", changed_by: "Huy", changed_at: null } }]));
    expect(result.current.canContinue).toBe(false);
  });
});
