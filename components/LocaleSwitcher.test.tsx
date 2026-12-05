import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "@/test/intl";
import LocaleSwitcher from "./LocaleSwitcher";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const account = vi.hoisted(() => ({ token: null as string | null, updateMyLocale: vi.fn(async () => ({ data: null, error: null })) }));
vi.mock("@/lib/api/token-store", () => ({ hasSession: () => account.token !== null }));
vi.mock("@/lib/api/users", () => ({ updateMyLocale: account.updateMyLocale }));

const clearCookie = () => {
  document.cookie = "NEXT_LOCALE=; path=/; max-age=0";
};

/** Khối nền trượt 200ms rồi mới đổi ngôn ngữ thật (ghi cookie, refresh, PATCH). */
const SLIDE_MS = 200;

const finishSlide = () =>
  act(() => {
    vi.advanceTimersByTime(SLIDE_MS);
  });

/** Bấm nút rồi chờ hết thời gian trượt. */
const clickAndSlide = (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  finishSlide();
};

describe("LocaleSwitcher", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    refresh.mockClear();
    account.updateMyLocale.mockClear();
    account.token = null;
    clearCookie();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("đánh dấu ngôn ngữ đang dùng", () => {
    renderWithIntl(<LocaleSwitcher />, "vi");
    expect(screen.getByRole("button", { name: "Tiếng Việt" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("group", { name: "Ngôn ngữ" })).toBeInTheDocument();
  });

  it("chọn ngôn ngữ khác ⇒ khối nền trượt ngay, hết lượt trượt mới ghi cookie NEXT_LOCALE rồi refresh", () => {
    renderWithIntl(<LocaleSwitcher />, "vi");
    fireEvent.click(screen.getByRole("button", { name: "English" }));
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
    expect(document.cookie).not.toContain("NEXT_LOCALE");
    expect(refresh).not.toHaveBeenCalled();

    finishSlide();
    expect(document.cookie).toContain("NEXT_LOCALE=en");
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("trình duyệt có View Transitions ⇒ cross-fade quanh lần refresh", async () => {
    let captured: (() => void | Promise<void>) | null = null;
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      captured = cb;
      return { finished: Promise.resolve() };
    });
    Object.defineProperty(document, "startViewTransition", { value: startViewTransition, configurable: true });

    renderWithIntl(<LocaleSwitcher />, "vi");
    clickAndSlide("English");

    expect(startViewTransition).toHaveBeenCalledOnce();
    // Refresh chạy TRONG callback: ảnh chụp "trước" phải lấy xong rồi cây mới được tráo
    expect(refresh).not.toHaveBeenCalled();
    const done = captured!();
    expect(refresh).toHaveBeenCalledOnce();
    // startTransition trong test chạy đồng bộ ⇒ promise chốt ngay, không chờ hết timeout dự phòng
    await expect(done).resolves.toBeUndefined();

    Reflect.deleteProperty(document, "startViewTransition");
  });

  it("trình duyệt không có View Transitions ⇒ vẫn đổi, chỉ không có hiệu ứng", () => {
    expect((document as { startViewTransition?: unknown }).startViewTransition).toBeUndefined();
    renderWithIntl(<LocaleSwitcher />, "vi");
    clickAndSlide("English");
    expect(refresh).toHaveBeenCalledOnce();
    expect(document.cookie).toContain("NEXT_LOCALE=en");
  });

  it("chưa đăng nhập ⇒ chỉ ghi cookie, không gọi BE", () => {
    renderWithIntl(<LocaleSwitcher />, "vi");
    clickAndSlide("English");
    expect(document.cookie).toContain("NEXT_LOCALE=en");
    expect(account.updateMyLocale).not.toHaveBeenCalled();
  });

  it("đã đăng nhập ⇒ lưu luôn vào tài khoản (PATCH /users/me)", () => {
    account.token = "jwt";
    renderWithIntl(<LocaleSwitcher />, "vi");
    clickAndSlide("English");
    expect(account.updateMyLocale).toHaveBeenCalledWith("en");
    expect(document.cookie).toContain("NEXT_LOCALE=en");
  });

  it("lưu vào tài khoản thất bại ⇒ vẫn đổi ngôn ngữ, lỗi được ghi console (không nuốt im lặng)", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    account.token = "jwt";
    account.updateMyLocale.mockRejectedValueOnce(new Error("400 VALIDATION_ERROR"));
    renderWithIntl(<LocaleSwitcher />, "vi");
    clickAndSlide("English");

    expect(document.cookie).toContain("NEXT_LOCALE=en");
    expect(refresh).toHaveBeenCalledOnce();
    // Lỗi đến qua promise chứ không qua timer ⇒ chờ bằng đồng hồ thật
    vi.useRealTimers();
    await waitFor(() =>
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining("[LocaleSwitcher]"), expect.any(Error))
    );
    consoleError.mockRestore();
  });

  it("công tắc: bấm cả ngôn ngữ đang dùng cũng chuyển sang ngôn ngữ còn lại", () => {
    renderWithIntl(<LocaleSwitcher />, "en");
    clickAndSlide("English");
    expect(document.cookie).toContain("NEXT_LOCALE=vi");
    expect(refresh).toHaveBeenCalledOnce();
  });
});
