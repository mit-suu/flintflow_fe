import { act, fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { Migration } from "@/types/template-migration";
import { emptyGroups, migrationFixture, placeableFixture } from "../migration-fixture.test-helper";
import ReviewShell from "./ReviewShell";

const resolved = () => vi.fn<() => Promise<Migration | null>>().mockResolvedValue(null);
const render = (m: Migration = migrationFixture()) => {
  const h = { onDecide: resolved(), onEditPairs: resolved(), onRevertPlacements: resolved(), onContinue: vi.fn<() => void>() };
  renderWithIntl(<ReviewShell migration={m} busy={false} onDecide={h.onDecide} onEditPairs={h.onEditPairs} onRevertPlacements={h.onRevertPlacements} onContinue={h.onContinue} onCancel={() => {}} />);
  return h;
};
const card = (title: string) => [...document.querySelectorAll<HTMLElement>("[data-card]")].find((el) => el.textContent?.includes(title))!;
/** Kéo bằng chuột (pointer event): bấm giữ, rê quá ngưỡng, nhả lên đích (jsdom không có elementFromPoint ⇒ trỏ thẳng tới đích). */
const dragTo = async (from: HTMLElement, to: HTMLElement) => {
  document.elementFromPoint = vi.fn(() => to);
  fireEvent.pointerDown(from, { button: 0, pointerType: "mouse", clientX: 10, clientY: 300 });
  fireEvent.pointerMove(window, { clientX: 60, clientY: 300 });
  fireEvent.pointerUp(window, { clientX: 60, clientY: 300 });
  await act(async () => {});
};

/** Hai mục thừa cùng đoán (vàng) để thử chọn nhiều. */
const twoGuesses = (): Migration => {
  const m = migrationFixture({ undecided: ["e:o1", "e:o2"] });
  m.from.headings.push({ key: "o2", heading_text: "Phụ lục cũ", level: 1, section_id: "custom:c2" });
  m.pairing.pairs.push({ old_key: "o2", new_key: null, by: null, score: 0, needs_review: false });
  m.groups = emptyGroups({ ...m.groups, extra: [...m.groups.extra, { ...m.groups.extra[0], id: "e:o2", old_key: "o2", heading_text: "Phụ lục cũ", section_id: "custom:c2" }] });
  return m;
};

describe("PlaceTab", () => {
  it("thẻ vàng ở nhóm Gợi ý; mẫu mới hiện heading và chip của thẻ dưới mục được gợi ý", () => {
    render();
    const guess = screen.getByRole("region", { name: "Gợi ý, chưa chắc" });
    expect(within(guess).getByText("Ghi chú triển khai")).toBeInTheDocument();
    const node = document.querySelector('[data-node="n1"]')!;
    expect(node.querySelector('[data-chip="o1"]')).not.toBeNull();
  });

  it("chọn 2 thẻ + Duyệt 2 mục ⇒ đúng một PATCH chứa cả hai gợi ý; rê nút làm nổi đúng thẻ bị tác động", async () => {
    const h = render(twoGuesses());
    fireEvent.click(screen.getByRole("checkbox", { name: "Chọn cả nhóm Gợi ý, chưa chắc" }));
    const approve = screen.getByRole("button", { name: /Duyệt 2 mục/ });
    fireEvent.mouseEnter(approve);
    expect(card("Ghi chú triển khai").className).toContain("inset_0_0_0_2px");
    fireEvent.click(approve);
    await act(async () => {});
    expect(h.onDecide).toHaveBeenCalledTimes(1);
    expect(h.onDecide).toHaveBeenCalledWith({ decisions: [{ id: "e:o1", choice: "move_to:n1" }, { id: "e:o2", choice: "move_to:n1" }] });
  });

  it("còn gợi ý chưa duyệt ⇒ Tiếp tục không đi tiếp, báo số gợi ý", () => {
    const h = render();
    expect(screen.getByText("Còn 1 gợi ý chưa duyệt")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tiếp tục" }));
    expect(h.onContinue).not.toHaveBeenCalled();
  });

  it("kéo thẻ thả vào Không in ra ⇒ PATCH drop_from_print", async () => {
    const h = render();
    await dragTo(card("Ghi chú triển khai"), document.querySelector<HTMLElement>('[data-bin="drop_from_print"]')!);
    expect(h.onDecide).toHaveBeenCalledWith({ decisions: [{ id: "e:o1", choice: "drop_from_print" }] });
  });

  it("rê chưa quá ngưỡng rồi nhả ⇒ chỉ là bấm, không gửi gì", async () => {
    const h = render();
    document.elementFromPoint = vi.fn(() => document.querySelector<HTMLElement>('[data-bin="drop_from_print"]'));
    fireEvent.pointerDown(card("Ghi chú triển khai"), { button: 0, pointerType: "mouse", clientX: 10, clientY: 300 });
    fireEvent.pointerMove(window, { clientX: 12, clientY: 301 });
    fireEvent.pointerUp(window, { clientX: 12, clientY: 301 });
    await act(async () => {});
    expect(h.onDecide).not.toHaveBeenCalled();
  });

  it("× chỉ có trên chip đã đổi chỗ; bấm × ⇒ trả về gợi ý ban đầu", async () => {
    render();
    expect(screen.queryByRole("button", { name: "Trả Ghi chú triển khai về chỗ gợi ý ban đầu" })).toBeNull();
    document.body.innerHTML = "";
    const h = render(migrationFixture({ undecided: ["e:o1"], placement_changed: ["o1"] }));
    fireEvent.click(screen.getByRole("button", { name: "Trả Ghi chú triển khai về chỗ gợi ý ban đầu" }));
    await act(async () => {});
    expect(h.onRevertPlacements).toHaveBeenCalledWith(["o1"]);
    expect(h.onDecide).not.toHaveBeenCalled();
  });

  it("kéo chip đã đổi chỗ về cột mục cũ ⇒ trả về; kéo thẻ từ chính cột mục cũ thả lại đó ⇒ không gì", async () => {
    const h = render(migrationFixture({ undecided: ["e:o1"], placement_changed: ["o1"] }));
    const source = document.querySelector<HTMLElement>('[data-drop="source"]')!;
    await dragTo(card("Ghi chú triển khai"), source);
    expect(h.onRevertPlacements).not.toHaveBeenCalled();
    await dragTo(document.querySelector<HTMLElement>('[data-chip="o1"]')!, source);
    expect(h.onRevertPlacements).toHaveBeenCalledWith(["o1"]);
  });

  it("chip chưa đổi chỗ kéo về cột mục cũ ⇒ không gì", async () => {
    const h = render();
    await dragTo(document.querySelector<HTMLElement>('[data-chip="o1"]')!, document.querySelector<HTMLElement>('[data-drop="source"]')!);
    expect(h.onRevertPlacements).not.toHaveBeenCalled();
    expect(h.onDecide).not.toHaveBeenCalled();
  });

  it("bàn phím: Enter trên thẻ mở Chuyển tới…, chọn mục ⇒ PATCH; Esc đóng", async () => {
    const h = render(placeableFixture());
    fireEvent.click(screen.getByRole("switch"));
    const target = card("Mục tiêu");
    target.focus();
    fireEvent.keyDown(target, { key: "Enter" });
    const picker = screen.getByRole("dialog", { name: /Chuyển “Mục tiêu” tới/ });
    // Chỗ thẻ đang nằm (1.2, mục gợi ý) không có trong danh sách
    expect(within(picker).queryByRole("button", { name: /1.2 Phạm vi/ })).toBeNull();
    fireEvent.keyDown(picker, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: /Chuyển/ })).toBeNull();

    fireEvent.keyDown(target, { key: "Enter" });
    fireEvent.click(within(screen.getByRole("dialog", { name: /Chuyển/ })).getByRole("button", { name: /3.4 Tuân thủ/ }));
    await act(async () => {});
    expect(h.onDecide).toHaveBeenCalledWith({ decisions: [{ id: "e:o1", choice: "move_to:n3" }] });
  });
});
