/** Trang đổi mẫu `/projects/:id/template`; `template_id` + `version` điền sẵn đích (nút "Cập nhật" của thông báo bản mới). */
export const templateMigrationHref = (projectId: string, target?: { templateId: string; version: number }): string => {
  const path = `/projects/${projectId}/template`;
  if (!target) return path;
  return `${path}?${new URLSearchParams({ template_id: target.templateId, version: String(target.version) }).toString()}`;
};

export interface MigrationTargetQuery {
  templateId: string;
  version: number;
}

/** Đọc đích điền sẵn từ query; thiếu hoặc sai kiểu ⇒ `null` (người dùng tự chọn). */
export const readMigrationTarget = (params: URLSearchParams): MigrationTargetQuery | null => {
  const templateId = params.get("template_id");
  const version = Number(params.get("version"));
  return templateId && Number.isInteger(version) && version >= 1 ? { templateId, version } : null;
};
