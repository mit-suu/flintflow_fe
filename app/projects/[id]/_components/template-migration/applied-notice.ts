/**
 * Câu báo "đã áp dụng mẫu" mang từ trang đổi mẫu sang workspace (áp dụng xong trang đổi mẫu chuyển về workspace, workspace hiện câu này
 * một lần rồi xoá). Giữ trong sessionStorage theo dự án; trình duyệt chặn storage thì bỏ qua câu báo, không lỗi.
 */
const keyOf = (projectId: string) => `flintflow:template-applied:${projectId}`;

export const setAppliedNotice = (projectId: string, text: string): void => {
  try {
    sessionStorage.setItem(keyOf(projectId), text);
  } catch {
    // storage bị chặn: chỉ mất câu báo
  }
};

/** Đọc và xoá luôn: chỉ hiện một lần. */
export const takeAppliedNotice = (projectId: string): string | null => {
  try {
    const text = sessionStorage.getItem(keyOf(projectId));
    if (text !== null) sessionStorage.removeItem(keyOf(projectId));
    return text;
  } catch {
    return null;
  }
};
