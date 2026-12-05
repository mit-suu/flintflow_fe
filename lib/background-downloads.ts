"use client";

import { saveBlob } from "@/lib/api/files";

/**
 * Tải file chạy ngầm (kiểu Canva): file Word / PDF do BE dựng lúc bấm nên trình duyệt chưa có gì để hiện trong lúc chờ.
 * Nút tải giao việc ở đây rồi đóng menu / hộp thoại ngay; thẻ ở góc màn hình (`BackgroundDownloads`) hiện thanh chạy, xong thì
 * giao file cho trình duyệt (Chrome bật "Hỏi nơi lưu" sẽ mở hộp Save As), lỗi thì báo kèm Thử lại.
 * Store cấp module (không Provider): sống qua đổi trang trong app, mất khi tải lại trang.
 */

export interface DownloadResult {
  blob: Blob;
  /** Tên file từ `Content-Disposition` của BE; `null` ⇒ dùng `name` của lượt tải. */
  filename: string | null;
}

/** Nút thao tác trên thẻ khi lỗi cần người dùng quyết (vd "Dịch nốt" khi còn mục chưa dịch). */
export interface DownloadErrorAction {
  label: string;
  run: () => void;
}

/** Lỗi đã được nơi gọi diễn đạt; `null` ⇒ thẻ dùng câu lỗi chung của API. */
export interface DescribedDownloadError {
  message: string;
  action?: DownloadErrorAction;
}

export interface DownloadJob {
  id: number;
  /** Tên file hiện trên thẻ: tên dự phòng lúc chạy, tên thật của BE khi xong. */
  name: string;
  status: "running" | "done" | "error";
  error?: unknown;
  described?: DescribedDownloadError | null;
  result?: DownloadResult;
}

interface StartOptions {
  name: string;
  run: () => Promise<DownloadResult>;
  describeError?: (err: unknown) => DescribedDownloadError | null;
}

let jobs: readonly DownloadJob[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const options = new Map<number, StartOptions>();

const emit = () => {
  for (const l of listeners) l();
};

const update = (id: number, patch: Partial<DownloadJob>) => {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
  emit();
};

const execute = async (id: number) => {
  const opts = options.get(id);
  if (!opts) return;
  update(id, { status: "running", error: undefined, described: undefined });
  try {
    const result = await opts.run();
    // Thẻ đã bị đóng trong lúc chờ ⇒ người dùng không còn muốn file này
    if (!jobs.some((j) => j.id === id)) return;
    const name = result.filename ?? opts.name;
    saveBlob(result.blob, name);
    update(id, { status: "done", name, result });
  } catch (err) {
    if (!jobs.some((j) => j.id === id)) return;
    update(id, { status: "error", error: err, described: opts.describeError?.(err) ?? null });
  }
};

/** Bắt đầu một lượt tải ngầm; trả về ngay (không chờ file). */
export const startDownload = (opts: StartOptions): number => {
  const id = nextId++;
  options.set(id, opts);
  jobs = [...jobs, { id, name: opts.name, status: "running" }];
  emit();
  void execute(id);
  return id;
};

/** Thử lại lượt lỗi với đúng tham số cũ. */
export const retryDownload = (id: number): void => void execute(id);

/** "Chưa thấy tải xuống? Bấm vào đây": giao lại file đã có cho trình duyệt (không gọi BE lần nữa). */
export const saveAgain = (id: number): void => {
  const job = jobs.find((j) => j.id === id);
  if (job?.result) saveBlob(job.result.blob, job.name);
};

/** Đóng thẻ (bỏ file khỏi bộ nhớ); lượt đang chạy thì kết quả về sau bị bỏ qua, không tự lưu. */
export const dismissDownload = (id: number): void => {
  options.delete(id);
  jobs = jobs.filter((j) => j.id !== id);
  emit();
};

export const subscribeDownloads = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const getDownloads = (): readonly DownloadJob[] => jobs;

const EMPTY: readonly DownloadJob[] = [];
export const getServerDownloads = (): readonly DownloadJob[] => EMPTY;

/** Chỉ cho test: xoá mọi lượt. */
export const resetDownloadsForTest = (): void => {
  jobs = [];
  options.clear();
  emit();
};
