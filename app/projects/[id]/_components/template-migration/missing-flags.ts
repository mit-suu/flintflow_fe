import { isBlockingFlag } from "../flag-rules";
import type { Flag } from "@/types/spine";

/** Mục của mẫu còn trống — cùng một luật cho mục trống lúc import và mục của mẫu mới mà lần đổi mẫu để trống. */
export const TEMPLATE_EMPTY_RULE = "template_section_empty";

/** Cờ đỏ "mục của mẫu chưa có nội dung" còn mở — đếm cho thẻ mục thiếu và lý do chặn phát hành. */
export const openTemplateEmpty = (flags: readonly Flag[]): Flag[] =>
  flags.filter((f) => f.rule_id === TEMPLATE_EMPTY_RULE && isBlockingFlag(f));

/**
 * Tên mục của chính lá cờ: BE ghi heading của mẫu vào câu cờ (`Mục "<heading>" của mẫu chưa có nội dung`). Dùng thay cho tra theo
 * `section_id` vì mẫu có thể có nhiều heading cùng `section_id`, và ngay sau áp dụng tài liệu trong workspace chưa đọc lại nên tên theo
 * tài liệu còn cũ. Câu cờ không theo mẫu này ⇒ `null`.
 */
export const templateEmptyLabel = (flag: Pick<Flag, "message">): string | null => {
  const m = /^Mục "(.+?)" của mẫu chưa có nội dung/.exec(flag.message ?? "");
  return m ? m[1] : null;
};
