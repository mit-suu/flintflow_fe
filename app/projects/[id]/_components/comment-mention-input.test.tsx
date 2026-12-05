import { useState } from "react";
import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import { COMMENT_MENTION_MAX } from "@/types/comment";
import CommentMentionInput, { activeMention, foldText, hasMention, pruneMentions, type Mention, type MentionCandidate } from "./comment-mention-input";

const LAN: MentionCandidate = { _id: "u-lan", name: "Lân", email: "lan@flintflow.test" };
const BINH: MentionCandidate = { _id: "u-binh", name: "Bình", email: "binh@flintflow.test" };
const CHI: MentionCandidate = { _id: "u-chi", name: "Chi", email: "chi@flintflow.test" };
const PEOPLE = [LAN, BINH, CHI];

/** Ô thật có state như ô soạn comment; `latest` đọc text + mentions hiện tại. */
function setup({ candidates = PEOPLE, initial = "", onKeyDown }: { candidates?: MentionCandidate[]; initial?: string; onKeyDown?: () => void } = {}) {
  const latest: { text: string; mentions: Mention[] } = { text: initial, mentions: [] };
  function Harness() {
    const [text, setText] = useState(initial);
    const [mentions, setMentions] = useState<Mention[]>([]);
    latest.text = text;
    latest.mentions = mentions;
    return (
      <CommentMentionInput
        aria-label="Nội dung"
        value={text}
        onChange={setText}
        mentions={mentions}
        onMentionsChange={setMentions}
        candidates={candidates}
        onKeyDown={onKeyDown}
      />
    );
  }
  renderWithIntl(<Harness />);
  const box = screen.getByRole("combobox", { name: "Nội dung" }) as HTMLTextAreaElement;
  return { box, latest };
}

/**
 * Gõ: đặt cả text, con trỏ ở `caret` (mặc định cuối chuỗi), như người dùng vừa gõ tới đó. jsdom không phát `onSelect`
 * của React khi đổi vùng chọn ⇒ bấm vào ô để ô đọc lại vị trí con trỏ (trình duyệt thật đi qua cả hai đường).
 */
const type = (box: HTMLTextAreaElement, value: string, caret = value.length) => {
  fireEvent.change(box, { target: { value } });
  box.setSelectionRange(caret, caret);
  fireEvent.click(box);
};

const listbox = () => screen.queryByRole("listbox");
const optionNames = () => within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent);

describe("activeMention / foldText / pruneMentions", () => {
  it("chỉ nhận @ ở đầu chuỗi hoặc sau khoảng trắng, đoạn sau @ không xuống dòng, không kết thúc bằng dấu cách", () => {
    expect(activeMention("@la", 3)).toEqual({ start: 0, query: "la" });
    expect(activeMention("Xem @la", 7)).toEqual({ start: 4, query: "la" });
    expect(activeMention("ok\n@", 4)).toEqual({ start: 3, query: "" });
    expect(activeMention("email@abc", 9)).toBeNull();
    expect(activeMention("@Lân ", 5)).toBeNull();
    expect(activeMention("@la\nb", 5)).toBeNull();
    expect(activeMention("@" + "a".repeat(31), 32)).toBeNull();
  });

  it("foldText bỏ dấu, đ ⇒ d, không phân biệt hoa thường", () => {
    expect(foldText("Lân")).toBe("lan");
    expect(foldText("Đức Dũng")).toBe("duc dung");
  });

  it("hasMention: tên phải trọn vẹn, ngay sau tên không phải chữ / số", () => {
    expect(hasMention("@Lan xem", "Lan")).toBe(true);
    expect(hasMention("hỏi @Lan.", "Lan")).toBe(true);
    expect(hasMention("@Lanh xem", "Lan")).toBe(false);
    expect(hasMention("@Lân", "Lan")).toBe(false);
    expect(hasMention("@A (B) ok", "A (B)")).toBe(true);
  });

  it("pruneMentions bỏ người không còn chữ @Tên", () => {
    expect(pruneMentions("@Lân và @Bìn", [{ _id: "a", name: "Lân" }, { _id: "b", name: "Bình" }])).toEqual([{ _id: "a", name: "Lân" }]);
  });
});

describe("CommentMentionInput - mở / lọc gợi ý", () => {
  it("gõ @ ở đầu dòng ⇒ mở gợi ý mọi người", () => {
    const { box } = setup();
    type(box, "@");
    expect(listbox()).toBeInTheDocument();
    expect(optionNames()).toHaveLength(3);
    expect(box).toHaveAttribute("aria-expanded", "true");
  });

  it("gõ @ giữa câu, sau dấu cách ⇒ mở gợi ý", () => {
    const { box } = setup();
    type(box, "Nhờ @");
    expect(listbox()).toBeInTheDocument();
  });

  it("@ sau xuống dòng ⇒ mở gợi ý", () => {
    const { box } = setup();
    type(box, "Dòng 1\n@b");
    expect(optionNames()).toEqual([expect.stringContaining("Bình")]);
  });

  it("email@abc (không có khoảng trắng trước @) ⇒ không mở", () => {
    const { box } = setup();
    type(box, "gửi tới email@abc");
    expect(listbox()).not.toBeInTheDocument();
    expect(box).toHaveAttribute("aria-expanded", "false");
  });

  it("lọc theo chữ gõ; gõ không dấu khớp tên có dấu (lan ⇒ Lân)", () => {
    const { box } = setup();
    type(box, "@lan");
    expect(optionNames()).toEqual([expect.stringContaining("Lân")]);
  });

  it("lọc khớp cả email (tên không chứa chữ gõ nhưng email có)", () => {
    const { box } = setup({ candidates: [...PEOPLE, { _id: "u-ha", name: "Trần Hà", email: "ha.tran@flintflow.test" }] });
    type(box, "@ha.t");
    expect(optionNames()).toEqual([expect.stringContaining("Trần Hà")]);
  });

  it("gõ thêm @ thứ hai liền sau ⇒ không còn là tên đang gõ, đóng gợi ý", () => {
    const { box } = setup();
    type(box, "@chi@");
    expect(listbox()).not.toBeInTheDocument();
  });

  it("không còn ai khớp ⇒ đóng gợi ý", () => {
    const { box } = setup();
    type(box, "@xyz");
    expect(listbox()).not.toBeInTheDocument();
  });

  it("không có thành viên nào (chưa tải được) ⇒ gõ @ vẫn là chữ thường, không mở", () => {
    const { box, latest } = setup({ candidates: [] });
    type(box, "@Lan");
    expect(listbox()).not.toBeInTheDocument();
    expect(latest.text).toBe("@Lan");
  });

  it("bấm ra ngoài (blur) ⇒ đóng", () => {
    const { box } = setup();
    type(box, "@");
    fireEvent.blur(box);
    expect(listbox()).not.toBeInTheDocument();
  });
});

describe("CommentMentionInput - bàn phím và chuột", () => {
  it("↓/↑ di chuyển vòng; aria-activedescendant trỏ đúng mục", () => {
    const { box } = setup();
    type(box, "@");
    const options = within(screen.getByRole("listbox")).getAllByRole("option");
    expect(box).toHaveAttribute("aria-activedescendant", options[0].id);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box).toHaveAttribute("aria-activedescendant", options[1].id);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    // Quá cuối ⇒ quay về đầu
    expect(box).toHaveAttribute("aria-activedescendant", options[0].id);
    fireEvent.keyDown(box, { key: "ArrowUp" });
    // Lên quá đầu ⇒ xuống cuối
    expect(box).toHaveAttribute("aria-activedescendant", options[2].id);
    expect(options[2]).toHaveAttribute("aria-selected", "true");
  });

  it("Enter chọn ⇒ chèn '@Tên ', con trỏ đứng sau dấu cách, ghi id, đóng gợi ý", () => {
    const { box, latest } = setup();
    type(box, "Nhờ @bi");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(latest.text).toBe("Nhờ @Bình ");
    expect(latest.mentions).toEqual([{ _id: "u-binh", name: "Bình" }]);
    expect(box.selectionStart).toBe("Nhờ @Bình ".length);
    expect(listbox()).not.toBeInTheDocument();
  });

  it("Tab chọn mục đang sáng", () => {
    const { box, latest } = setup();
    type(box, "@");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Tab" });
    expect(latest.text).toBe("@Bình ");
    expect(latest.mentions.map((m) => m._id)).toEqual(["u-binh"]);
  });

  it("Esc đóng gợi ý mà giữ nguyên chữ đã gõ; gõ tiếp cùng @ đó không mở lại", () => {
    const { box, latest } = setup();
    type(box, "@la");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(listbox()).not.toBeInTheDocument();
    expect(latest.text).toBe("@la");
    expect(latest.mentions).toEqual([]);
    type(box, "@lan");
    expect(listbox()).not.toBeInTheDocument();
    // @ mới ⇒ mở lại
    type(box, "@lan @");
    expect(listbox()).toBeInTheDocument();
  });

  it("bấm chuột chọn (mousedown, ô nhập không mất focus)", () => {
    const { box, latest } = setup();
    type(box, "@");
    const option = within(screen.getByRole("listbox")).getByRole("option", { name: /Chi/ });
    fireEvent.mouseEnter(option);
    expect(option).toHaveAttribute("aria-selected", "true");
    fireEvent.mouseDown(option);
    expect(latest.text).toBe("@Chi ");
    expect(latest.mentions).toEqual([{ _id: "u-chi", name: "Chi" }]);
  });

  it("chèn giữa đoạn văn có sẵn: chữ phía sau giữ nguyên, con trỏ đứng sau tên vừa chèn", () => {
    const { box, latest } = setup();
    // Người dùng đặt con trỏ sau "Nhờ @l" rồi chọn; phần " xem lại actor" phía sau không đổi
    type(box, "Nhờ @l xem lại actor", "Nhờ @l".length);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(latest.text).toBe("Nhờ @Lân  xem lại actor");
    expect(box.selectionStart).toBe("Nhờ @Lân ".length);
  });

  it("Enter khi gợi ý đóng ⇒ chuyển cho ô cha (gửi / xuống dòng như ô cũ)", () => {
    const onKeyDown = vi.fn();
    const { box } = setup({ onKeyDown });
    type(box, "Không tag ai");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });

  it("Enter khi gợi ý mở ⇒ không chuyển cho ô cha (không gửi nhầm)", () => {
    const onKeyDown = vi.fn();
    const { box } = setup({ onKeyDown });
    type(box, "@");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(onKeyDown).not.toHaveBeenCalled();
  });
});

describe("CommentMentionInput - giữ đúng id người được tag", () => {
  it("xoá một phần tên ⇒ bỏ id", () => {
    const { box, latest } = setup();
    type(box, "@");
    fireEvent.keyDown(box, { key: "Enter" });
    expect(latest.mentions).toHaveLength(1);
    type(box, "@Lâ");
    expect(latest.mentions).toEqual([]);
  });

  it("xoá toàn bộ @Tên ⇒ bỏ id, người khác giữ nguyên", () => {
    const { box, latest } = setup();
    type(box, "@");
    fireEvent.keyDown(box, { key: "Enter" });
    type(box, `${latest.text}@bi`);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(latest.text).toBe("@Lân @Bình ");
    type(box, "@Bình ");
    expect(latest.mentions).toEqual([{ _id: "u-binh", name: "Bình" }]);
  });

  it("dán lại chữ '@Tên' bằng tay ⇒ không tự thêm id", () => {
    const { box, latest } = setup();
    type(box, "@");
    fireEvent.keyDown(box, { key: "Enter" });
    type(box, "");
    expect(latest.mentions).toEqual([]);
    type(box, "@Lân ");
    expect(latest.mentions).toEqual([]);
  });

  it("tag cùng một người hai lần ⇒ id không trùng", () => {
    const { box, latest } = setup();
    type(box, "@");
    fireEvent.keyDown(box, { key: "Enter" });
    type(box, `${latest.text}rồi @la`);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(latest.text).toBe("@Lân rồi @Lân ");
    expect(latest.mentions).toEqual([{ _id: "u-lan", name: "Lân" }]);
  });

  it("hai người trùng tên ⇒ giữ id đúng người đã chọn", () => {
    const twinA = { _id: "u-an-1", name: "An", email: "an1@flintflow.test" };
    const twinB = { _id: "u-an-2", name: "An", email: "an2@flintflow.test" };
    const { box, latest } = setup({ candidates: [twinA, twinB] });
    type(box, "@an");
    // Hai mục cùng tên, phân biệt bằng email
    expect(within(screen.getByRole("listbox")).getAllByRole("option").map((o) => o.textContent)).toEqual([
      expect.stringContaining("an1@"),
      expect.stringContaining("an2@"),
    ]);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(latest.mentions).toEqual([{ _id: "u-an-2", name: "An" }]);
  });
});

describe("CommentMentionInput - bộ gõ tiếng Việt (IME)", () => {
  it("đang ghép chữ ⇒ gợi ý không mở / đóng theo từng phím", () => {
    const { box } = setup();
    type(box, "@");
    expect(listbox()).toBeInTheDocument();
    fireEvent.compositionStart(box);
    type(box, "@lâ");
    expect(listbox()).not.toBeInTheDocument();
    fireEvent.compositionEnd(box);
    // Ghép xong ⇒ lọc theo chữ đã ghép
    expect(optionNames()).toEqual([expect.stringContaining("Lân")]);
  });

  it("Enter trong lúc ghép chữ ⇒ không chọn gợi ý, không chuyển cho ô cha", () => {
    const onKeyDown = vi.fn();
    const { box, latest } = setup({ onKeyDown });
    type(box, "@la");
    fireEvent.compositionStart(box);
    fireEvent.keyDown(box, { key: "Enter", isComposing: true });
    expect(latest.text).toBe("@la");
    expect(latest.mentions).toEqual([]);
    expect(onKeyDown).not.toHaveBeenCalled();
    fireEvent.compositionEnd(box);
  });
});

describe("CommentMentionInput - danh sách nổi", () => {
  it("vẽ ra body (portal, position fixed) để panel cuộn không cắt mất; có role listbox + option", () => {
    const { box } = setup();
    const panel = box.parentElement as HTMLElement;
    type(box, "@");
    const list = screen.getByRole("listbox");
    expect(panel.contains(list)).toBe(false);
    expect(list.parentElement).toBe(document.body);
    expect(list.className).toContain("fixed");
    expect(box).toHaveAttribute("aria-controls", list.id);
    expect(box).toHaveAttribute("aria-autocomplete", "list");
  });

  it("đo lại vị trí khi cuộn: danh sách bám theo ô nhập", () => {
    const { box } = setup();
    let top = 100;
    box.getBoundingClientRect = () => ({ top, bottom: top + 60, left: 20, right: 300, width: 280, height: 60, x: 20, y: top, toJSON: () => ({}) });
    type(box, "@");
    const list = screen.getByRole("listbox");
    expect(list.style.top).toBe("164px");
    top = 40;
    act(() => {
      window.dispatchEvent(new Event("scroll"));
    });
    expect(list.style.top).toBe("104px");
  });
});

describe("CommentMentionInput - giới hạn số người được tag", () => {
  it("đủ COMMENT_MENTION_MAX người ⇒ gõ @ không gợi ý thêm (BE từ chối hơn)", () => {
    const many = Array.from({ length: COMMENT_MENTION_MAX + 1 }, (_, i) => ({ _id: `u${i}`, name: `Người${String.fromCharCode(65 + i)}`, email: null }));
    const { box, latest } = setup({ candidates: many });
    for (let i = 0; i < COMMENT_MENTION_MAX; i += 1) {
      type(box, `${latest.text}@${many[i].name}`);
      fireEvent.keyDown(box, { key: "Enter" });
    }
    expect(latest.mentions).toHaveLength(COMMENT_MENTION_MAX);
    type(box, `${latest.text}@`);
    expect(listbox()).not.toBeInTheDocument();
  });
});
