import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REFERENCE_POLL_MS, useReferenceReading } from "./useReferenceReading";

const list = vi.fn();
vi.mock("@/lib/api/documents", () => ({ listProjectDocuments: (...args: unknown[]) => list(...args) }));

const doc = (id: string, name: string, summaryStatus: string, parseStatus = "success") => ({ _id: id, originalName: name, summaryStatus, parseStatus });
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const tick = (ms = 0) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

beforeEach(() => {
  vi.useFakeTimers();
  list.mockReset();
});
afterEach(() => vi.useRealTimers());

describe("useReferenceReading", () => {
  it("một tệp đang chờ ⇒ tên đúng tệp đó, không lấy tệp mới nhất đã đọc hay tệp không đọc được chữ", async () => {
    list.mockResolvedValue({ data: [doc("d3", "moi-nhat.docx", "success"), doc("d2", "Biên bản họp.docx", "pending"), doc("d1", "scan.pdf", "pending", "failed")] });
    const job = deferred<string>();
    const { result } = renderHook(() => useReferenceReading("p1"));
    let done: Promise<string>;
    act(() => void (done = result.current.track(() => job.promise)));
    await tick();
    expect(result.current.reading).toEqual({ total: 1, done: 0, fileName: "Biên bản họp.docx" });
    job.resolve("ok");
    await tick();
    await expect(done!).resolves.toBe("ok");
    expect(result.current.reading).toBeNull();
  });

  it("nhiều tệp ⇒ không tên, chỉ đếm các tệp của lượt này đã xong", async () => {
    list.mockResolvedValueOnce({ data: [doc("a", "a.docx", "pending"), doc("b", "b.docx", "pending"), doc("old", "old.docx", "success")] });
    list.mockResolvedValue({ data: [doc("a", "a.docx", "success"), doc("b", "b.docx", "running"), doc("old", "old.docx", "success")] });
    const job = deferred<void>();
    const { result } = renderHook(() => useReferenceReading("p1"));
    act(() => void result.current.track(() => job.promise));
    await tick(REFERENCE_POLL_MS);
    expect(result.current.reading).toEqual({ total: 2, done: 1, fileName: null });
    job.resolve();
    await tick();
    const calls = list.mock.calls.length;
    await tick(REFERENCE_POLL_MS * 3);
    expect(list).toHaveBeenCalledTimes(calls);
  });

  it("không đọc được danh sách ⇒ vẫn chạy, chỉ nói chung", async () => {
    list.mockRejectedValue(new Error("network"));
    const job = deferred<void>();
    const { result } = renderHook(() => useReferenceReading("p1"));
    act(() => void result.current.track(() => job.promise));
    await tick();
    expect(result.current.reading).toEqual({ total: null, done: 0, fileName: null });
    job.resolve();
    await tick();
  });

  it("lượt đọc lỗi ⇒ ném lại lỗi, gỡ dòng chờ, dừng hỏi lại; tệp AI không đọc được ⇒ báo số tệp", async () => {
    list.mockResolvedValue({ data: [doc("a", "a.docx", "pending")] });
    const { result } = renderHook(() => useReferenceReading("p1"));
    let failure: unknown;
    act(() => void result.current.track(() => Promise.reject(new Error("boom"))).catch((err) => (failure = err)));
    await tick();
    expect(failure).toEqual(new Error("boom"));
    expect(result.current.reading).toBeNull();

    list.mockReset().mockResolvedValueOnce({ data: [doc("a", "a.docx", "pending")] }).mockResolvedValue({ data: [doc("a", "a.docx", "failed")] });
    const onUnreadable = vi.fn();
    act(() => void result.current.track(async () => undefined, onUnreadable));
    await tick();
    expect(onUnreadable).toHaveBeenCalledWith(1);
  });
});
