/**
 * Hết credit (UC-57, BR-01): chuẩn hoá mọi dạng báo hết credit của BE về một dạng cho hộp hết credit, và một kênh báo nhỏ
 * để chỗ nào bắt được lỗi cũng bật được hộp mà không truyền callback qua nhiều tầng.
 *
 * Ba mã BE: `INSUFFICIENT_CREDIT` (`meta { cost, available }`), `INSUFFICIENT_CREDITS` của vẽ mockup (`{ required, available }`),
 * `EXTRACTION_INSUFFICIENT_CREDIT` của change request chế độ 1. Hộp chỉ hiện ở nơi có `OutOfCreditHost` (workspace), nên lỗi
 * của trang quản trị (409 khi admin trừ ví) không bao giờ bật hộp.
 */

export const CREDIT_ERROR_CODES: ReadonlySet<string> = new Set(["INSUFFICIENT_CREDIT", "INSUFFICIENT_CREDITS", "EXTRACTION_INSUFFICIENT_CREDIT"]);

export interface CreditBlock {
  /** Credit lượt bị chặn cần; `null` khi BE không gửi. */
  cost: number | null;
  /** Credit ví còn dùng được; `null` khi BE không gửi. */
  available: number | null;
  /** Việc có cơ chế chạy tiếp (bước, nhập file, change request): phần đã làm giữ, nạp xong bấm Chạy tiếp. Khác ⇒ Thử lại. */
  resumable: boolean;
}

const numberOf = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Lỗi API / sự kiện SSE `error` ⇒ `CreditBlock`; không phải hết credit ⇒ `null`. */
export const toCreditBlock = (error: { code?: unknown; meta?: unknown } | null | undefined, resumable?: boolean): CreditBlock | null => {
  if (!error || typeof error.code !== "string" || !CREDIT_ERROR_CODES.has(error.code)) return null;
  const meta = error.meta && typeof error.meta === "object" ? (error.meta as Record<string, unknown>) : {};
  // Change request chế độ 1 tạm dừng vì credit chạy tiếp được (resume CR); việc lẻ khác mặc định là Thử lại
  return { cost: numberOf(meta.cost) ?? numberOf(meta.required), available: numberOf(meta.available), resumable: resumable ?? error.code === "EXTRACTION_INSUFFICIENT_CREDIT" };
};

type Listener = (block: CreditBlock) => void;
const listeners = new Set<Listener>();

/** Báo một lần bị chặn vì hết credit cho hộp đang mở ở trang (không có hộp ⇒ không làm gì). */
export const reportCreditBlock = (block: CreditBlock | null): void => {
  if (!block) return;
  for (const listener of listeners) listener(block);
};

const reportedKeys = new Set<string>();

/** Báo một lần cho mỗi `key` (vd mỗi lần dừng `paused.at`) trong cả phiên trang: component mount lại không bật lại hộp. */
export const reportCreditBlockOnce = (key: string, block: CreditBlock): void => {
  if (reportedKeys.has(key)) return;
  reportedKeys.add(key);
  reportCreditBlock(block);
};

export const onCreditBlock = (listener: Listener): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
