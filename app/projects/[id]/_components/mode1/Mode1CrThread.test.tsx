import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { renderWithIntl } from "@/test/intl";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mockServer } from "@/mocks/server";
import { resetMockState } from "@/mocks/state";
import { MODE1_PROJECT_ID, MODE1_USER_ID, resetMode1MockState } from "@/mocks/mode1/state";
import * as mode1State from "@/mocks/mode1/state";
import { importToGapReview } from "@/mocks/mode1/flows";
import { useCrChat } from "../../hooks/mode1/useCrChat";
import Mode1CrThread, { CrAskPanel, isMachineRef } from "./Mode1CrThread";
import { CrDocumentFigureContext, CrDocumentViewContext } from "./cr-document-view-context";

/** Mode 1 v3 phase 8 — change request chạy trong khung chat: mở CR, làm rõ, phần liên quan, đề xuất, gửi Lead. */
const P = MODE1_PROJECT_ID;
const S = () => mode1State.mode1State;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ id: MODE1_PROJECT_ID }),
}));

beforeAll(() => mockServer.listen({ onUnhandledRequest: "error" }));
beforeEach(async () => {
  resetMockState();
  resetMode1MockState();
  window.localStorage.clear();
  await importToGapReview();
});
afterEach(() => mockServer.resetHandlers());
afterAll(() => mockServer.close());

/** Khung chat tối giản: luồng CR + ô nhập gửi qua `chat.send` như workspace. */
function Harness({ myUserId = MODE1_USER_ID }: { myUserId?: string | null }) {
  const chat = useCrChat(P, true, undefined, myUserId);
  const [text, setText] = useState("");
  return (
    <>
      <Mode1CrThread projectId={P} chat={chat} me="Lan" myUserId={myUserId} />
      {/* Như trang: thẻ hỏi làm rõ của CR nằm ở chỗ thẻ hỏi trên ô chat */}
      <CrAskPanel chat={chat} />
      <input aria-label="Ô chat" placeholder={chat.inputHint} value={text} onChange={(e) => setText(e.target.value)} />
      <button
        type="button"
        onClick={() => {
          void chat.send(text);
          setText("");
        }}
      >
        Gửi chat
      </button>
      {/* Như trang: lệnh thêm / xoá use case đi vòng hỏi đáp riêng (không qua `chat.send`) nhưng vẫn là một lệnh sửa mới */}
      <button type="button" onClick={() => chat.clearSent()}>
        Lệnh use case
      </button>
      {/* Như chip "đang trả lời" trong ô chat: ✕ bỏ phần đang chọn (kể cả phần tự chọn khi chỉ còn một đề xuất) */}
      {chat.redraftFor && (
        <button type="button" onClick={chat.cancelRedraft}>
          Bỏ chọn phần đang trả lời
        </button>
      )}
    </>
  );
}

const say = async (text: string) => {
  fireEvent.change(screen.getByLabelText("Ô chat"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Gửi chat" }));
};
const click = async (name: string | RegExp) => fireEvent.click(await screen.findByRole("button", { name }));
const cr = () => S().crs.get("CR-001")!.change_request;
/** Trả lời 2 câu làm rõ của mock trên thẻ hỏi dùng chung: chọn từng câu rồi gửi ở màn Xem lại. */
const answerClarify = async () => {
  fireEvent.click(await screen.findByRole("radio", { name: /Có, áp cho mọi thiết bị/ }));
  fireEvent.click(await screen.findByRole("radio", { name: /Không cần thông báo/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Gửi câu trả lời" }));
};

describe("Mode1CrThread - CR trong khung chat", () => {
  it("lệnh sửa ⇒ chọn người yêu cầu ⇒ AI hỏi (chip gợi ý) ⇒ phần liên quan ⇒ đồng ý đề xuất ⇒ tự kiểm ⇒ gửi Lead", async () => {
    renderWithIntl(<Harness />);
    expect(await screen.findByLabelText("Hướng dẫn sửa tài liệu")).toBeInTheDocument();

    await say("Đăng xuất mọi thiết bị - yêu cầu còn mơ hồ");
    expect(await screen.findByText("Đăng xuất mọi thiết bị - yêu cầu còn mơ hồ")).toBeInTheDocument();
    await click("Lan · yêu cầu miệng");

    // 3.1 xong ⇒ CR mở, 3.2 tự chạy ⇒ AI hỏi kèm gợi ý
    // Thẻ hỏi dùng chung của chat thường (FLF-529): chọn 1 tự sang câu kế, cuối cùng là màn Xem lại
    await screen.findByRole("radio", { name: /Có, áp cho mọi thiết bị/ });
    expect(cr()).toMatchObject({ source: { kind: "verbal" }, requester: "Lan", description: "Đăng xuất mọi thiết bị - yêu cầu còn mơ hồ", status: "awaiting_answers" });
    expect(screen.getByPlaceholderText("Trả lời câu hỏi của AI…")).toBeInTheDocument();
    await answerClarify();
    // Câu vừa trả lời hiện ngay thành cặp hỏi-đáp (cặp "đang gửi" được thay bằng vòng đã lưu khi BE trả về ⇒ chờ theo chữ)
    await waitFor(() => expect(screen.getByText("Có, áp cho mọi thiết bị")).toBeInTheDocument());

    // 3.4 tự chạy ⇒ danh sách phần liên quan; P08 (CR #6): vừa trả lời câu làm rõ ⇒ 3.6 chạy tiếp luôn, không bấm "Tiếp tục"
    const proposals = await screen.findByLabelText("Đề xuất sửa");
    // Đã có đề xuất ⇒ không in lại bước Phần liên quan (danh sách đề xuất đã là các phần đó)
    expect(screen.queryByLabelText("Phần liên quan")).not.toBeInTheDocument();
    expect(within(proposals).getAllByRole("listitem").length).toBeGreaterThan(0);

    // 3.6 ⇒ đồng ý đề xuất sửa (một phần chờ ⇒ nút Đồng ý của dòng, không có Đồng ý tất cả) ⇒ 3.7 tự chạy ⇒ sẵn sàng
    fireEvent.click(within(proposals).getByRole("button", { name: /^Đồng ý (?!tất cả)/ }));
    await click("Xác nhận & ghi vào bản nháp");

    // FLF-330 C-6: xác nhận là ghi ngay vào bản nháp, không còn chờ Lead duyệt từng CR
    expect(await screen.findByLabelText("Đã ghi vào bản nháp")).toHaveTextContent("CR-001 đã ghi vào bản nháp chung");
    expect(cr().status).toBe("written");
    expect(cr().result_doc_version).toBe("0.2");
    expect(screen.getByPlaceholderText(/Gõ yêu cầu sửa tài liệu/)).toBeInTheDocument();
  });

  it("FLF-551: câu hỏi không có lựa chọn ⇒ tin nhắn của AI, không thẻ hỏi; gõ ở ô chat là trả lời; có một câu có lựa chọn thì vẫn là thẻ", async () => {
    const first = renderWithIntl(<Harness />);
    await say("Đăng xuất mọi thiết bị - yêu cầu còn mơ hồ");
    await click("Lan · yêu cầu miệng");
    await screen.findByRole("radio", { name: /Có, áp cho mọi thiết bị/ });
    first.unmount();

    const round = cr().clarifications[0];
    round.questions = ["Ai duyệt bước này?"];
    round.suggestions = [[]];
    S().crs.get("CR-001")!.pending_questions = round.questions;
    renderWithIntl(<Harness />);
    expect(await screen.findAllByText("Ai duyệt bước này?")).toHaveLength(1);
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByText("Khác...")).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText("Trả lời câu hỏi của AI…")).toBeInTheDocument();

    await say("Phòng đào tạo");
    await waitFor(() => expect(cr().clarifications[0].answers).toEqual(["Phòng đào tạo"]));
    await waitFor(() => expect(screen.getAllByText("Ai duyệt bước này?")).toHaveLength(1));
    expect(screen.getAllByText("Phòng đào tạo")).toHaveLength(1);
  });

  it("CR đã ghi xong ⇒ lệnh sửa mới (sửa thường hay thêm use case) ẩn thẻ “đã ghi vào bản nháp” của CR trước", async () => {
    renderWithIntl(<Harness />);
    await say("Đăng xuất mọi thiết bị - yêu cầu còn mơ hồ");
    await click("Lan · yêu cầu miệng");
    await answerClarify();
    fireEvent.click(within(await screen.findByLabelText("Đề xuất sửa")).getByRole("button", { name: /^Đồng ý (?!tất cả)/ }));
    await click("Xác nhận & ghi vào bản nháp");
    expect(await screen.findByLabelText("Đã ghi vào bản nháp")).toBeInTheDocument();

    // Lệnh thêm use case (vòng hỏi đáp riêng) ⇒ thẻ cũ ẩn
    fireEvent.click(screen.getByRole("button", { name: "Lệnh use case" }));
    await waitFor(() => expect(screen.queryByLabelText("Đã ghi vào bản nháp")).not.toBeInTheDocument());

    // Lệnh sửa thường cũng ẩn (đường `send` sẵn có)
    expect(screen.queryByText(/CR-001 đã ghi vào bản nháp chung/)).not.toBeInTheDocument();
    await say("Đổi tên màn hình đăng nhập");
    expect(screen.queryByLabelText("Đã ghi vào bản nháp")).not.toBeInTheDocument();
    expect(await screen.findByText("Đổi tên màn hình đăng nhập")).toBeInTheDocument();
  });

  it("gõ thêm khi CR đang mở ⇒ gộp vào cùng CR, chạy lại làm rõ + tìm vị trí", async () => {
    renderWithIntl(<Harness />);
    await say("Đổi ngưỡng phản hồi thành 1 giây");
    await click("Lan · yêu cầu miệng");
    // Có phần liên quan ⇒ AI đề xuất luôn (không còn nút "Tiếp tục - AI đề xuất sửa")
    await screen.findByLabelText("Đề xuất sửa");
    // Chỉ một đề xuất ⇒ ô chat tự nhắm vào nó (gõ = soạn lại phần đó); bỏ chọn ⇒ gõ là lệnh gộp vào CR
    expect(screen.getByPlaceholderText("Gõ hướng sửa lại cho đề xuất đang chọn…")).toBeInTheDocument();
    await click("Bỏ chọn phần đang trả lời");
    expect(screen.getByPlaceholderText("Gõ thêm lệnh sửa để gộp vào CR-001…")).toBeInTheDocument();

    await say("Áp dụng cho cả màn tra cứu");
    await waitFor(() => expect(cr().amendments.map((a) => a.text)).toEqual(["Áp dụng cho cả màn tra cứu"]));
    expect(await screen.findByText("Áp dụng cho cả màn tra cứu")).toBeInTheDocument();
    // Gộp xong ⇒ chạy lại làm rõ + tìm vị trí rồi đề xuất tiếp, vẫn trong cùng một CR
    await screen.findByLabelText("Đề xuất sửa");
    expect(S().crs.size).toBe(1);
  });

  it("Sửa lại ⇒ gõ hướng ⇒ AI soạn lại đúng vị trí đó, phải đồng ý lại; Bỏ ⇒ không liên quan", async () => {
    renderWithIntl(<Harness />);
    await say("Đổi ngưỡng phản hồi thành 1 giây");
    await click("Lan · yêu cầu miệng");
    const proposals = await screen.findByLabelText("Đề xuất sửa");
    // Sửa lại / Bỏ nằm ngay trên dòng đề xuất (nút chữ cạnh tên chỗ sửa)
    fireEvent.click(within(proposals).getAllByRole("button", { name: /^Sửa lại / })[0]);
    expect(await screen.findByPlaceholderText("Gõ hướng sửa lại cho đề xuất đang chọn…")).toBeInTheDocument();
    await say("Giữ nguyên tên, chỉ đổi ngưỡng");
    await waitFor(() => expect(S().crs.get("CR-001")!.locations.some((l) => l.manual && l.reason?.includes("Giữ nguyên tên"))).toBe(true));
    // đề xuất đã đổi ⇒ vẫn còn nút Đồng ý (chưa ai đồng ý bản mới)
    expect(within(await screen.findByLabelText("Đề xuất sửa")).getByRole("button", { name: /^Đồng ý (?!tất cả)/ })).toBeInTheDocument();

    // Bỏ mở ô ghi lý do (không bắt buộc); chỉ bỏ thật sau khi bấm "Bỏ đề xuất", lý do gõ vào được gửi lên BE
    fireEvent.click(within(screen.getByLabelText("Đề xuất sửa")).getAllByRole("button", { name: /^Bỏ / })[0]);
    fireEvent.change(await screen.findByRole("textbox", { name: "Vì sao bỏ? (không bắt buộc)" }), { target: { value: "  Không thuộc phạm vi lần này  " } });
    expect(S().crs.get("CR-001")!.locations.some((l) => l.conclusion === "not_related")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Bỏ đề xuất" }));
    await waitFor(() => expect(S().crs.get("CR-001")!.locations.every((l) => l.conclusion === "not_related")).toBe(true));
    expect(S().crs.get("CR-001")!.locations[0].reason).toBe("Không thuộc phạm vi lần này");
  });

  it("kiểm tra cần xử lý: chỉ rõ phần chưa đạt (lý do) + phần AI bỏ sót; sửa lại / bỏ ngay trong thẻ ⇒ đồng ý ⇒ tự kiểm lại", async () => {
    const first = renderWithIntl(<Harness />);
    await say("Đổi ngưỡng phản hồi thành 1 giây");
    await click("Lan · yêu cầu miệng");
    await screen.findByLabelText("Đề xuất sửa");
    first.unmount();

    // BE: AI làm lại 2 lần vẫn trượt ở L001, và bỏ sót L002 ⇒ manual_fix
    const d = S().crs.get("CR-001")!;
    const failing = d.locations[0];
    if (d.locations.length < 2) {
      const path = "business_rules[id=BR-99]";
      d.locations.push({ ...failing, location_id: "L099", path, manual: false, verify: null, group_id: null });
      S().locks.set(path, "CR-001");
    }
    const skipped = d.locations[1];
    failing.conclusion = "edit";
    failing.verify = { code_ok: false, violations: [{ rule: "edit_no_change", message: "Đề xuất không thay đổi gì ở phần tử này" }], ai_flags: [], at: new Date().toISOString() };
    skipped.conclusion = null;
    skipped.proposal = null;
    d.change_request.status = "manual_fix";

    renderWithIntl(<Harness />);
    const todo = await screen.findByLabelText("Cần sửa");
    expect(todo).toHaveTextContent("2 phần vẫn chưa đạt");
    expect(within(todo).getAllByRole("button").map((b) => b.textContent)).toContain("Kiểm lại ngay");

    const bad = screen.getByRole("article", { name: `Đề xuất ${failing.location_id}` });
    // FLF-519: thẻ "Cần sửa" nền trắng viền đỏ, không còn pill "Chưa đạt"
    expect(within(bad).getByText(/Cần sửa:/)).toBeInTheDocument();
    expect(within(bad).getByRole("button", { name: "AI sửa lại phần này" })).toBeInTheDocument();
    // FLF-375: không in thông báo luật nội bộ — một câu nhắc gõ hướng sửa hoặc bỏ
    expect(within(bad).getByLabelText("Lý do chưa đạt")).toHaveTextContent("Mình chưa sửa tự động được chỗ này sau 2 lần thử.");
    expect(within(bad).queryByText(/Đề xuất không thay đổi gì ở phần tử này/)).not.toBeInTheDocument();
    const missing = screen.getByRole("article", { name: `Đề xuất ${skipped.location_id}` });
    expect(within(missing).getByText("Chưa có đề xuất")).toBeInTheDocument();

    // phần trượt: "Gõ hướng sửa khác" ⇒ gõ ở ô chat chính (không có ô gõ thứ hai trong thẻ) ⇒ AI soạn lại
    fireEvent.click(within(bad).getByRole("button", { name: "Gõ hướng sửa khác" }));
    expect(within(bad).queryByRole("textbox")).not.toBeInTheDocument();
    await say("Đổi ngưỡng thành 1 giây");
    // AI soạn lại đúng phần đó theo hướng vừa gõ (sau đó tự kiểm lại nên không chờ `verify` rỗng)
    await waitFor(() => expect(S().crs.get("CR-001")!.locations[0].reason).toContain("Đổi ngưỡng thành 1 giây"));
    // phần bỏ sót: bỏ qua
    fireEvent.click(within(screen.getByRole("article", { name: `Đề xuất ${skipped.location_id}` })).getByRole("button", { name: "Bỏ qua phần này (không cần đổi)" }));
    await waitFor(() => expect(S().crs.get("CR-001")!.locations[1].conclusion).toBe("not_related"));

    // bản soạn lại hết trượt ⇒ về danh sách gọn ⇒ đồng ý ⇒ tự kiểm lại ⇒ sẵn sàng gửi
    await waitFor(() => expect(screen.queryByRole("article", { name: `Đề xuất ${failing.location_id}` })).not.toBeInTheDocument());
    fireEvent.click(await screen.findByRole("button", { name: /^Đồng ý (?!tất cả)/ }));
    expect(await screen.findByRole("button", { name: "Xác nhận & ghi vào bản nháp" })).toBeInTheDocument();
    expect(cr().status).toBe("ready_to_submit");
  });

  it("phần chưa đạt: chỉ có ô gõ hướng cho AI soạn lại - không còn tab “✎ Tự sửa” / sửa tay nội dung (FLF-375)", async () => {
    const first = renderWithIntl(<Harness />);
    await say("Ghi rõ lịch họp nhóm");
    await click("Lan · yêu cầu miệng");
    await screen.findByLabelText("Đề xuất sửa");
    first.unmount();

    const d = S().crs.get("CR-001")!;
    d.locations.splice(1);
    const loc = d.locations[0];
    loc.conclusion = "edit";
    loc.verify = { code_ok: false, violations: [{ rule: "value_changed", message: "Giá trị hiện tại khác old_text" }], ai_flags: [], at: new Date().toISOString() };
    d.change_request.status = "manual_fix";

    renderWithIntl(<Harness />);
    const card = await screen.findByRole("article", { name: `Đề xuất ${loc.location_id}` });
    expect(within(card).queryByRole("tab")).not.toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: /Lưu bản tự sửa|Tự sửa/ })).not.toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "AI sửa lại phần này" })).toBeInTheDocument();
    // vi phạm value_changed ⇒ báo chỗ này vừa được sửa ở nơi khác
    expect(within(card).getByLabelText("Lý do chưa đạt")).toHaveTextContent("Chỗ này vừa được sửa ở nơi khác");
  });

  it("hỏi giữa chừng (câu hỏi) ⇒ AI trả lời trong khung chat, KHÔNG gộp thành yêu cầu bổ sung", async () => {
    renderWithIntl(<Harness />);
    await say("Đổi ngưỡng phản hồi thành 1 giây");
    await click("Lan · yêu cầu miệng");
    await screen.findByLabelText("Đề xuất sửa");
    await waitFor(() => expect(screen.queryByRole("status")).not.toBeInTheDocument());
    const status = cr().status;

    await say("Có cần vẽ lại hình không?");
    expect(await screen.findByText("Trả lời (mock): Có cần vẽ lại hình không?")).toBeInTheDocument();
    expect(screen.getByText("Có cần vẽ lại hình không?")).toBeInTheDocument();
    expect(cr().amendments).toEqual([]);
    expect(cr().status).toBe(status);
  });
});

/** FLF-375: dựng sẵn CR ở bước đề xuất với `n` phần đã đạt kiểm (chép từ đề xuất đầu tiên của mock, mỗi phần một phần tử). */
const proposalsOf = async (n: number) => {
  const first = renderWithIntl(<Harness />);
  await say("Đổi ngưỡng phản hồi thành 1 giây");
  await click("Lan · yêu cầu miệng");
  await screen.findByLabelText("Đề xuất sửa");
  first.unmount();
  const d = S().crs.get("CR-001")!;
  const base = d.locations[0];
  d.locations = Array.from({ length: n }, (_, i) => {
    const path = i === 0 ? base.path : `business_rules[id=BR-9${i}]`;
    S().locks.set(path, "CR-001");
    return { ...base, location_id: `L10${i}`, path, manual: false, verify: null, group_id: null };
  });
  return d;
};

describe("Mode1CrThread - bước đề xuất gom một danh sách (FLF-375)", () => {
  it("người khác vừa sửa cùng chỗ (conflict) ⇒ cụm theo người sửa, mở dòng thấy so sánh 3 cột, không nút ghi đè; Bỏ đề xuất ⇒ không liên quan", async () => {
    const d = await proposalsOf(1);
    const loc = d.locations[0];
    loc.conflict = {
      at_proposal: "Ngưỡng 2 giây",
      current: "Ngưỡng 3 giây",
      proposal: "Ngưỡng 1 giây",
      changed_by: "Minh",
      changed_at: "2026-11-11T02:15:00.000Z",
      proposed_at: "2026-11-11T02:00:00.000Z"
    };
    d.change_request.status = "manual_fix";

    renderWithIntl(<Harness />);
    const conflict = await screen.findByLabelText("Chỗ bị người khác sửa trong lúc chờ");
    expect(conflict).toHaveTextContent("1 chỗ đã được người khác sửa");
    expect(conflict).toHaveTextContent("Đề xuất của bạn chưa được ghi.");
    const cluster = within(conflict).getByLabelText("Các chỗ Minh đã sửa");
    // BF §3.2: giờ người kia ghi và giờ AI soạn
    expect(cluster).toHaveTextContent("Minh - 1 chỗ");
    expect(cluster).toHaveTextContent(/Ghi lúc \d{2}:\d{2}, sau khi AI soạn đề xuất cho bạn \(\d{2}:\d{2}\)/);
    expect(within(cluster).getByRole("button", { name: "AI soạn lại chỗ này" })).toBeInTheDocument();
    expect(within(cluster).queryByRole("button", { name: /ghi đè/i })).not.toBeInTheDocument();
    // Dòng thu gọn: chưa thấy so sánh; mở ra ⇒ ① so ② / ① so ③ tô màu như Track Changes
    const row = within(cluster).getByRole("button", { expanded: false });
    expect(row).toHaveTextContent("đổi nội dung");
    expect(cluster).not.toHaveTextContent("Ngưỡng 2 giây");
    fireEvent.click(row);
    expect(cluster).toHaveTextContent("Ngưỡng 2 giây");
    expect(within(cluster).getAllByRole("deletion").map((e) => e.textContent)).toEqual(["2", "2"]);
    expect(within(cluster).getAllByRole("insertion").map((e) => e.textContent)).toEqual(["3", "1"]);

    fireEvent.click(within(cluster).getByRole("button", { name: "Bỏ đề xuất của tôi" }));
    await waitFor(() => expect(S().crs.get("CR-001")!.locations[0].conclusion).toBe("not_related"));
    expect(S().crs.get("CR-001")!.locations[0].reason).toBe("Bỏ vì mục đã được Minh sửa");
  });

  it("FLF-480 (B18): bảng nhiều hàng ở thẻ xung đột ⇒ giữ từng hàng, chỗ đổi tô màu", async () => {
    const d = await proposalsOf(1);
    const loc = d.locations[0];
    loc.conflict = {
      at_proposal: "Mã | Nội dung\nM1 | Chào\nM2 | Tạm biệt",
      current: "Mã | Nội dung\nM1 | Xin chào\nM2 | Tạm biệt",
      proposal: "Mã | Nội dung\nM1 | Chào\nM2 | Hẹn gặp lại",
      changed_by: "Minh",
      changed_at: null,
      proposed_at: null
    };
    d.change_request.status = "manual_fix";
    renderWithIntl(<Harness />);
    const cluster = within(await screen.findByLabelText("Chỗ bị người khác sửa trong lúc chờ")).getByLabelText("Các chỗ Minh đã sửa");
    fireEvent.click(within(cluster).getByRole("button", { expanded: false }));
    expect(cluster.textContent).not.toContain("|");
    expect(within(cluster).getAllByRole("insertion").map((e) => e.textContent)).toEqual(expect.arrayContaining(["Xin"]));
    expect(within(cluster).getAllByText("M2").length).toBeGreaterThanOrEqual(3);
  });

  it("yêu cầu gốc đụng thẳng phần vừa sửa ⇒ dòng tự mở câu hỏi với gợi ý; chọn gợi ý ⇒ AI soạn lại theo câu trả lời", async () => {
    const d = await proposalsOf(1);
    const loc = d.locations[0];
    loc.conflict = {
      at_proposal: "Khách đặt hàng",
      current: "Khách hàng đặt hàng",
      proposal: "Người mua đặt hàng",
      changed_by: "Minh",
      changed_at: null,
      question: { text: "Minh vừa đổi “Khách” thành “Khách hàng”, còn yêu cầu của bạn muốn đổi thành “Người mua”. Giữ bản nào?", suggestions: ["Dùng “Người mua” theo yêu cầu của tôi", "Giữ “Khách hàng” của Minh và soạn phần còn lại"] }
    };
    d.change_request.status = "manual_fix";

    renderWithIntl(<Harness />);
    const cluster = within(await screen.findByLabelText("Chỗ bị người khác sửa trong lúc chờ")).getByLabelText("Các chỗ Minh đã sửa");
    expect(cluster).toHaveTextContent("Minh - còn 1 chỗ cần bạn chọn");
    expect(within(cluster).getByLabelText("AI hỏi lại")).toHaveTextContent("Giữ bản nào?");
    // Chưa trả lời thì không có nút soạn lại tự chọn
    expect(within(cluster).queryByRole("button", { name: /^AI soạn lại/ })).not.toBeInTheDocument();
    fireEvent.click(within(cluster).getByRole("button", { name: "Dùng “Người mua” theo yêu cầu của tôi" }));
    await waitFor(() => expect(S().crs.get("CR-001")!.locations[0].reason).toBe("Soạn lại theo hướng: Dùng “Người mua” theo yêu cầu của tôi"));
    expect(S().crs.get("CR-001")!.locations[0].conflict).toBeNull();
  });

  it("nhiều chỗ ⇒ gom theo người sửa; AI soạn lại cả cụm ⇒ soạn từng chỗ của cụm đó, báo đã soạn lại; cụm khác giữ nguyên", async () => {
    const d = await proposalsOf(3);
    const at = (who: string, text: string) => ({ at_proposal: `${text} cũ`, current: `${text} mới`, proposal: `${text} của tôi`, changed_by: who, changed_at: null, proposed_at: null });
    d.locations[0].conflict = at("Minh", "Actor: A01");
    d.locations[1].conflict = at("Minh", "A");
    d.locations[2].conflict = at("Lan", "C");
    d.change_request.status = "manual_fix";

    renderWithIntl(<Harness />);
    const conflict = await screen.findByLabelText("Chỗ bị người khác sửa trong lúc chờ");
    const minh = within(conflict).getByLabelText("Các chỗ Minh đã sửa");
    const lan = within(conflict).getByLabelText("Các chỗ Lan đã sửa");
    expect(minh).toHaveTextContent("Minh - 2 chỗ");
    expect(minh).toHaveTextContent("đổi Actor");
    expect(lan).toHaveTextContent("Lan - 1 chỗ");

    fireEvent.click(within(minh).getByRole("button", { name: "AI soạn lại cả 2 chỗ" }));
    await waitFor(() => expect(S().crs.get("CR-001")!.locations.slice(0, 2).every((l) => l.conflict === null)).toBe(true));
    expect(S().crs.get("CR-001")!.locations[2].conflict).not.toBeNull();
    expect(await within(conflict).findByText(/^Đã soạn lại 2 chỗ trên nội dung hiện tại/)).toBeInTheDocument();
    expect(within(conflict).getByLabelText("Các chỗ Lan đã sửa")).toBeInTheDocument();
  });

  it("người kia đã xoá hẳn chỗ này ⇒ dòng ghi đã bị xoá; nút bỏ là Giữ việc xoá của người kia", async () => {
    // Mock tính `current_text` từ Spine: phần tử BR-91 không có trong Spine ⇒ coi như đã bị xoá
    const d = await proposalsOf(2);
    const loc = d.locations[1];
    loc.conflict = { at_proposal: "Ngưỡng 2 giây", current: "", proposal: "Ngưỡng 1 giây", changed_by: "Minh", changed_at: null, proposed_at: null };
    d.change_request.status = "manual_fix";

    renderWithIntl(<Harness />);
    const cluster = within(await screen.findByLabelText("Chỗ bị người khác sửa trong lúc chờ")).getByLabelText("Các chỗ Minh đã sửa");
    expect(within(cluster).getByRole("button", { expanded: false })).toHaveTextContent("đã bị xoá");
    // BF §3.2: vẫn được bấm AI soạn lại (BE hỏi có thêm lại không)
    expect(within(cluster).getByRole("button", { name: "AI soạn lại chỗ này" })).toBeInTheDocument();
    fireEvent.click(within(cluster).getByRole("button", { name: "Giữ việc xoá của Minh" }));
    await waitFor(() => expect(S().crs.get("CR-001")!.locations[1].conclusion).toBe("not_related"));
    expect(S().crs.get("CR-001")!.locations[1].reason).toBe("Giữ việc xoá của Minh");
  });

  it("BF §3.2 / UC-45 A6: CR của người khác không vào khung chat của mình - không thẻ đề xuất, không nút xác nhận, lệnh sửa mở CR mới", async () => {
    const d = await proposalsOf(1);
    d.change_request.status = "ready_to_submit";
    d.change_request.created_by = "user-lan";
    d.change_request.created_by_name = "Lan";
    renderWithIntl(<Harness myUserId="user-huy" />);
    const input = screen.getByLabelText("Ô chat");
    await waitFor(() => expect(input).toHaveAttribute("placeholder", expect.stringMatching(/^Gõ yêu cầu sửa tài liệu/)));
    expect(screen.queryByLabelText("Đề xuất sửa")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Đồng ý tất cả/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Xác nhận & ghi vào bản nháp" })).not.toBeInTheDocument();

    // Lệnh sửa của mình ⇒ thẻ chọn người yêu cầu cho CR mới, không gộp vào CR-001 của Lan
    fireEvent.change(input, { target: { value: "Đổi mục tiêu thành 60%" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi chat" }));
    expect(await screen.findByText(/Ai yêu cầu thay đổi này/)).toBeInTheDocument();
    expect(S().crs.get("CR-001")!.change_request.amendments).toHaveLength(0);
  });

  it("FLF-483: CR sẵn sàng gửi có xoá nội dung ⇒ nói rõ xoá gì, không in mã; CR không xoá ⇒ không hiện khối", async () => {
    const d = await proposalsOf(1);
    d.change_request.status = "ready_to_submit";
    d.locations[0].proposal = {
      old_text: JSON.stringify({ validations: [{ id: "V1", condition: "Email hợp lệ" }, { id: "V2", condition: "Mật khẩu từ 8 ký tự" }] }),
      new_text: JSON.stringify({ validations: [{ id: "V1", condition: "Email hợp lệ" }] }),
      comment_text: null,
      spine_ops: [{ op: "set" }],
      assumptions: [],
    };
    const first = renderWithIntl(<Harness />);
    const note = await screen.findByRole("note");
    expect(note).toHaveTextContent("Thay đổi này xoá nội dung: Mật khẩu từ 8 ký tự.");
    expect(note).not.toHaveTextContent("V2");
    first.unmount();

    d.locations[0].proposal = { ...d.locations[0].proposal!, new_text: d.locations[0].proposal!.old_text };
    renderWithIntl(<Harness />);
    await screen.findByRole("button", { name: "Xác nhận & ghi vào bản nháp" });
    expect(screen.queryByText(/Thay đổi này xoá nội dung/)).not.toBeInTheDocument();
  });

  it("UC-46 / AC-43.3: gói đang chờ Lead duyệt ⇒ ô chat báo bản nháp khoá, lệnh sửa không mở CR mới", async () => {
    S().submission = { status: "pending", submitted_by: "user-lan", submitted_at: new Date().toISOString(), spine_version: 1, decided_by: null, decided_at: null, reason: null, rejection_comment_ids: [] };
    renderWithIntl(<Harness />);
    const input = screen.getByLabelText("Ô chat");
    await waitFor(() => expect(input).toHaveAttribute("placeholder", expect.stringMatching(/chờ Lead duyệt/)));
    fireEvent.change(input, { target: { value: "Đổi mục tiêu thành 60%" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi chat" }));
    expect(await screen.findByText(/tạm khoá, chưa mở change request mới/)).toBeInTheDocument();
    expect(screen.queryByText(/Ai yêu cầu thay đổi này/)).not.toBeInTheDocument();
  });

  it("5 phần đều đạt ⇒ danh sách gọn, bấm một lần Đồng ý tất cả ⇒ CR đi tiếp tới xác nhận", async () => {
    await proposalsOf(5);
    renderWithIntl(<Harness />);
    const proposals = await screen.findByLabelText("Đề xuất sửa");
    expect(within(proposals).getAllByRole("listitem")).toHaveLength(5);
    expect(within(proposals).queryByRole("article")).not.toBeInTheDocument();
    // FLF-495: mỗi dòng có Đồng ý / Bỏ riêng, không in diff chữ gạch đỏ trong chat (xem trên tài liệu)
    expect(within(proposals).getAllByRole("button", { name: /^Đồng ý (?!tất cả)/ })).toHaveLength(5);
    expect(within(proposals).getAllByRole("button", { name: /^Bỏ / })).toHaveLength(5);
    expect(proposals.querySelector("del, ins")).toBeNull();
    expect(within(proposals).getByText("Mình sửa 5 chỗ để tài liệu khớp yêu cầu của bạn.")).toBeInTheDocument();

    // Nút nằm sau danh sách: đọc hết đề xuất rồi mới quyết
    const acceptAll = within(proposals).getByRole("button", { name: "Đồng ý tất cả (5)" });
    expect(within(proposals).getAllByRole("listitem")[4].compareDocumentPosition(acceptAll) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(acceptAll);
    expect(await screen.findByRole("button", { name: "Xác nhận & ghi vào bản nháp" })).toBeInTheDocument();
    expect(cr().status).toBe("ready_to_submit");
  });

  it("FLF-495: Đồng ý ngay trên dòng ⇒ chỉ dòng đó đã chốt, các dòng khác vẫn chờ", async () => {
    await proposalsOf(3);
    renderWithIntl(<Harness />);
    const proposals = await screen.findByLabelText("Đề xuất sửa");
    fireEvent.click(within(proposals).getAllByRole("button", { name: /^Đồng ý (?!tất cả)/ })[0]);
    await waitFor(() => expect(within(proposals).getAllByText("Đã đồng ý")).toHaveLength(1));
    expect(within(proposals).getAllByRole("button", { name: /^Đồng ý (?!tất cả)/ })).toHaveLength(2);
    expect(within(proposals).getAllByText("Đã đồng ý")).toHaveLength(1);
  });

  it("FLF-495: có pane tài liệu ⇒ bấm vào dòng là tài liệu nhảy tới đúng vị trí, nút Xem trên tài liệu mở khung; không có pane ⇒ bấm dòng mở chi tiết", async () => {
    await proposalsOf(2);
    const view = vi.fn();
    const first = renderWithIntl(
      <CrDocumentViewContext.Provider value={view}>
        <Harness />
      </CrDocumentViewContext.Provider>,
    );
    const proposals = await screen.findByLabelText("Đề xuất sửa");
    const rows = within(proposals).getAllByTitle("Xem trên tài liệu");
    expect(rows).toHaveLength(2);
    fireEvent.click(rows[1]);
    expect(view).toHaveBeenLastCalledWith("L101");
    // Nút "Xem trên tài liệu" đầu danh sách: mở khung xem trên tài liệu, không nhắm chỗ nào
    fireEvent.click(within(proposals).getByRole("button", { name: "Xem trên tài liệu" }));
    expect(view).toHaveBeenLastCalledWith(null);
    // Bấm xem không đổi trạng thái đề xuất (chỉ đọc)
    expect(within(proposals).getByRole("button", { name: "Đồng ý tất cả (2)" })).toBeInTheDocument();
    first.unmount();

    renderWithIntl(<Harness />);
    const plain = await screen.findByLabelText("Đề xuất sửa");
    expect(within(plain).queryAllByTitle("Xem trên tài liệu")).toHaveLength(0);
    // Không có pane tài liệu ⇒ tên chỗ sửa không bấm được (không có chỗ để nhảy tới), nút Đồng ý / Sửa lại / Bỏ vẫn ở dòng
    const firstRow = within(plain).getAllByRole("listitem")[0];
    expect(within(firstRow).getAllByRole("button")[0]).toBeDisabled();
    expect(within(firstRow).getByRole("button", { name: /^Đồng ý / })).toBeEnabled();
  });

  it("phần chưa đề xuất / có lưu ý AI là thẻ riêng, hình gốc là khối riêng - Đồng ý tất cả chỉ duyệt phần còn lại", async () => {
    const d = await proposalsOf(5);
    const [, missing, diagram, flagged] = d.locations;
    Object.assign(missing, { conclusion: null, proposal: null });
    diagram.found_by = ["diagram"];
    flagged.verify = { code_ok: true, violations: [], ai_flags: [{ rule: "ai_review", message: "Kiểm lại số liệu" }], at: new Date().toISOString() };
    // BE: AI làm lại vẫn bỏ sót một phần ⇒ manual_fix (không gọi AI đề xuất lại)
    d.change_request.status = "manual_fix";

    renderWithIntl(<Harness />);
    const own = await screen.findByLabelText("Cần bạn xem riêng");
    expect(own).toHaveTextContent("Cần bạn xem riêng (2)");
    for (const l of [missing, flagged]) expect(within(own).getByRole("article", { name: `Đề xuất ${l.location_id}` })).toBeInTheDocument();
    // Hình gốc sẽ bị thay: gộp một khối có nút Thay / Giữ, không nằm trong thẻ riêng
    const diagrams = screen.getByLabelText("Hình gốc sẽ đổi");
    expect(within(own).queryByRole("article", { name: `Đề xuất ${diagram.location_id}` })).not.toBeInTheDocument();
    expect(within(diagrams).getByRole("button", { name: "Giữ hình gốc" })).toBeInTheDocument();
    expect(within(screen.getByLabelText("Sửa")).getAllByRole("listitem")).toHaveLength(2);

    fireEvent.click(screen.getByRole("button", { name: "Đồng ý tất cả (2)" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: /^Đồng ý tất cả/ })).not.toBeInTheDocument());
    expect(within(screen.getByLabelText("Sửa")).getAllByText("Đã đồng ý")).toHaveLength(2);
    expect(within(screen.getByRole("article", { name: `Đề xuất ${flagged.location_id}` })).getByRole("button", { name: "Đồng ý" })).toBeInTheDocument();
    expect(within(screen.getByLabelText("Hình gốc sẽ đổi")).getByRole("button", { name: "Thay hình" })).toBeInTheDocument();
    expect(cr().status).not.toBe("ready_to_submit");
  });

  it("Giữ hình gốc ở khối hình gốc ⇒ vị trí đó thành không liên quan (giữ ảnh của tài liệu)", async () => {
    const d = await proposalsOf(2);
    d.locations[1].found_by = ["diagram"];
    renderWithIntl(<Harness />);
    fireEvent.click(within(await screen.findByLabelText("Hình gốc sẽ đổi")).getByRole("button", { name: "Giữ hình gốc" }));
    await waitFor(() => expect(S().crs.get("CR-001")!.locations.map((l) => l.conclusion)).toEqual(["edit", "not_related"]));
  });

  it("chỗ AI giữ nguyên gấp thành một dòng; hình gốc giữ nguyên: nhãn ngắn Xét lại, tên ghi chú thích hình, bấm tên ⇒ tài liệu cuộn tới hình", async () => {
    const d = await proposalsOf(3);
    d.locations[1] = { ...d.locations[1], conclusion: "not_related", proposal: null, reason: "Không liên quan tới thời hạn" };
    d.locations[2] = {
      ...d.locations[2],
      path: "custom_sections[id=CS04].content",
      section_id: "custom:CS04",
      found_by: ["diagram"],
      conclusion: "not_related",
      proposal: null,
    };
    // Mock BE dựng `current_text` từ phần tử Spine theo path ⇒ thêm mục riêng giữ hình gốc (khối ảnh có `diagram` + chú thích)
    S().elements.push({
      ...S().elements[0],
      path: "custom_sections[id=CS04].content",
      value: { blocks: [{ kind: "image", image_ref: "img-1", diagram: { kind: "context", caption: "Figure 2: Context diagram" } }] },
    });
    const showFigure = vi.fn();
    renderWithIntl(
      <CrDocumentViewContext.Provider value={vi.fn()}>
        <CrDocumentFigureContext.Provider value={showFigure}>
          <Harness />
        </CrDocumentFigureContext.Provider>
      </CrDocumentViewContext.Provider>,
    );
    const kept = (await screen.findByLabelText("2 chỗ giữ nguyên")).closest("details")!;
    expect(kept).not.toHaveAttribute("open");
    const recheck = within(kept).getByRole("button", { name: "Xét lại - thay bằng sơ đồ vẽ lại nếu hình đã lệch" });
    expect(recheck).toHaveTextContent(/^Xét lại$/);
    const figureName = within(kept).getAllByRole("button").find((b) => b.textContent === "Hình gốc - Sơ đồ ngữ cảnh · Figure 2: Context diagram");
    expect(figureName).toBeDefined();
    fireEvent.click(figureName!);
    expect(showFigure).toHaveBeenCalledWith("custom:CS04", ["Figure 2: Context diagram"]);
  });

  it("Bỏ ngay trên dòng ⇒ chỉ phần đó thành không liên quan", async () => {
    await proposalsOf(3);
    renderWithIntl(<Harness />);
    const proposals = await screen.findByLabelText("Đề xuất sửa");
    fireEvent.click(within(proposals).getAllByRole("button", { name: /^Bỏ / })[1]);
    // chưa bấm xác nhận thì chưa bỏ; để trống lý do ⇒ hệ thống tự ghi lý do mặc định
    expect(S().crs.get("CR-001")!.locations.map((l) => l.conclusion)).toEqual(["edit", "edit", "edit"]);
    fireEvent.click(await screen.findByRole("button", { name: "Bỏ đề xuất" }));
    await waitFor(() => expect(S().crs.get("CR-001")!.locations.map((l) => l.conclusion)).toEqual(["edit", "not_related", "edit"]));
    // phần vừa bỏ chuyển xuống nhóm gấp "1 đề xuất bạn đã bỏ" (tài liệu giữ nguyên chỗ đó)
    const droppedGroup = (await screen.findByLabelText("1 đề xuất bạn đã bỏ")).closest("details")!;
    expect(droppedGroup).not.toHaveAttribute("open");
    expect(within(droppedGroup).getByText("Tài liệu giữ nguyên chỗ này.")).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Đồng ý tất cả (2)" })).toBeInTheDocument();
  });
});

const PREVIEW_DESCRIPTION = ["thêm UC phúc khảo điểm", "", "Trả lời làm rõ:", "- Màn hình riêng"].join("\n");

/** FLF-318: lệnh thêm / xoá use case đi vòng hỏi đáp + bản xem trước như trước baseline rồi mới tạo CR kèm bản xem trước. */
function PreviewHarness({ onWritten }: { onWritten?: (crId: string, flagIds: string[]) => void }) {
  const chat = useCrChat(P, true, onWritten, MODE1_USER_ID);
  return (
    <>
      <Mode1CrThread projectId={P} chat={chat} me="Lan" myUserId={MODE1_USER_ID} />
      <button
        type="button"
        onClick={() => chat.startFromPreview("thêm UC phúc khảo điểm", PREVIEW_DESCRIPTION, "pv-1")}
      >
        Tạo CR từ bản xem trước
      </button>
    </>
  );
}

describe("Mode1CrThread - CR từ bản xem trước (FLF-318)", () => {
  it("Tạo change request từ bản xem trước ⇒ thẻ nói rõ CR mang đúng thay đổi đã xem; chọn người yêu cầu ⇒ CR kèm preview_id + đoạn hỏi đáp", async () => {
    renderWithIntl(<PreviewHarness />);
    await click("Tạo CR từ bản xem trước");
    expect(await screen.findByLabelText("Tạo change request từ bản xem trước")).toBeInTheDocument();
    expect(screen.getByText("thêm UC phúc khảo điểm")).toBeInTheDocument();

    await click("Lan · yêu cầu miệng");
    await waitFor(() => expect(S().crs.get("CR-001")).toBeDefined());
    const created = cr();
    expect(created.title).toBe("thêm UC phúc khảo điểm");
    expect(created.description).toBe(PREVIEW_DESCRIPTION);
    expect(created.seed).not.toBeNull();
    expect(created.source.note).toBe("Tạo từ bản xem trước trong khung chat");
  });

  it("lô đã duyệt ở bản xem trước ⇒ không dừng ở phần liên quan, không bắt Đồng ý từng phần: một khung tóm tắt rồi tới nút xác nhận", async () => {
    const onWritten = vi.fn();
    renderWithIntl(<PreviewHarness onWritten={onWritten} />);
    await click("Tạo CR từ bản xem trước");
    await click("Lan · yêu cầu miệng");

    expect(await screen.findByRole("button", { name: "Xác nhận & ghi vào bản nháp" })).toBeInTheDocument();
    expect(cr().status).toBe("ready_to_submit");
    const summary = screen.getByLabelText("Thay đổi đã duyệt ở bản xem trước");
    // FLF-519: nói rõ "đã duyệt sẵn, ghi khi CR hoàn tất" - không viết "đã ghi"
    expect(summary).toHaveTextContent(/Bạn đã duyệt \d+ thay đổi trong bản xem trước\. \d+ phần đã duyệt sẵn, sẽ ghi vào tài liệu khi CR hoàn tất\./);
    expect(screen.queryByRole("button", { name: "Tiếp tục - AI đề xuất sửa" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Đồng ý" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Phần liên quan")).not.toBeInTheDocument();

    expect(onWritten).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Xác nhận & ghi vào bản nháp" }));
    await waitFor(() => expect(cr().status).toBe("written"));
    // Trang tải lại tài liệu / version ở khung phải khi CR vừa ghi bản nháp
    await waitFor(() => expect(onWritten).toHaveBeenCalledWith("CR-001", []));
  });
});


describe("Mode1CrThread - form mở change request", () => {
  it("đang mở CR ⇒ khoá cả ô nguồn / người yêu cầu / tham chiếu, không chỉ nút", () => {
    const chat = {
      detail: null,
      busy: "create",
      error: null,
      ownOpen: null,
      sent: null,
      loading: false,
      pending: "Thêm chỉ số đo cho NFR-27",
      pendingFromPreview: false,
      prefill: { kind: "gap_report", requester: "Quỳnh", ref: "4.2.2 Reliability" },
      startCr: vi.fn(),
      cancelPending: vi.fn(),
      clearError: vi.fn(),
    } as unknown as Parameters<typeof Mode1CrThread>[0]["chat"];
    renderWithIntl(<Mode1CrThread projectId="p1" chat={chat} me="Quỳnh" />);
    expect(screen.getByLabelText("Nguồn")).toBeDisabled();
    expect(screen.getByLabelText("Người yêu cầu")).toBeDisabled();
    expect(screen.getByLabelText("Tham chiếu nguồn")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Mở change request" })).toBeDisabled();
  });
});

describe("isMachineRef - ô tham chiếu nguồn không in mã máy", () => {
  it("chat:/flag:/ObjectId/UUID là mã máy; số email, link người dùng gõ thì không", () => {
    expect(isMachineRef("chat:6b28e13ef09622d17c4c7aa7")).toBe(true);
    expect(isMachineRef("flag:abc")).toBe(true);
    expect(isMachineRef("6b28e13ef09622d17c4c7aa7")).toBe(true);
    expect(isMachineRef("3f2a1b4c-0d9e-4f6a-8b7c-1d2e3f4a5b6c")).toBe(true);
    expect(isMachineRef("Email ngày 12/12 của chị Lan")).toBe(false);
    expect(isMachineRef("https://jira.example.com/FLF-12")).toBe(false);
  });
});