/**
 * Change request mode 1 (#16–#30 `docs/api/import-change-contract.md`). Mọi hành động trả `CrDetail` mới nhất.
 */
import type {
  CreateCrRequest,
  Cr,
  CrDetail,
  CrDocumentDiff,
  CrMessageOutcome,
  CrStatus,
  GroupDecisionRequest,
  OwnerStepDraftRequest,
  PatchLocationRequest,
  PendingSection,
  RevertCrRequest,
} from "@/types/change-request";
import type { OriginalDiagramKind } from "@/types/spine";
import { ApiClientError, apiCall, authFetch, readRawErrorMessage } from "./client";

const crs = (projectId: string) => `/projects/${projectId}/change-requests`;
const cr = (projectId: string, crId: string) => `${crs(projectId)}/${encodeURIComponent(crId)}`;

const post = (body: unknown = {}): RequestInit => ({ method: "POST", body: JSON.stringify(body) });

export const createCr = (projectId: string, body: CreateCrRequest) => apiCall<CrDetail>(crs(projectId), post(body));

/** Mới nhất trước. */
export const listCrs = (projectId: string, status?: CrStatus) =>
  apiCall<Cr[]>(status ? `${crs(projectId)}?status=${status}` : crs(projectId));

export const getCr = (projectId: string, crId: string) => apiCall<CrDetail>(cr(projectId, crId));

/** FLF-495 (#23b): đề xuất của CR tô lên tài liệu — chỉ đọc, BE dựng khô, không tốn credit. */
export const getCrDocumentDiff = (projectId: string, crId: string) => apiCall<CrDocumentDiff>(`${cr(projectId, crId)}/document-diff`);

/** BF §3.2: mục đang có bản sửa chưa xác nhận của CR chưa đóng, ai giữ. */
export const getPendingSections = (projectId: string) => apiCall<PendingSection[]>(`${crs(projectId)}/pending-sections`);

/** Chỗ liên quan của một cờ trước khi tạo CR: phần tử bị cờ + chỗ nhắc tên / mã của nó (tất định, không credit). */
export interface FlagRelated {
  flag_id: string;
  target: string | null;
  locations: { path: string; section_id: string; is_target: boolean }[];
}
export const getFlagRelated = (projectId: string, flagId: string) =>
  apiCall<FlagRelated>(`/projects/${encodeURIComponent(projectId)}/flags/${encodeURIComponent(flagId)}/related`);

/** Các bước không có body: làm rõ (C-2), tìm vị trí + khoá (C-3), đề xuất (C-4), kiểm (C-5), nộp, sửa lại, resume. */
export type CrAction = "clarify" | "impact" | "propose" | "verify" | "submit" | "revise" | "resume";

export const runCrAction = (projectId: string, crId: string, action: CrAction) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/${action}`, post());

/** Câu trả lời được để trống (= chưa biết — phase 7). */
export const answerClarifications = (projectId: string, crId: string, answers: string[]) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/answers`, post({ answers }));

/** Phase 8 (chat): gộp thêm một lệnh sửa vào CR chưa nộp — sau `draft` BE chạy lại làm rõ ngay. */
export const amendCr = (projectId: string, crId: string, instruction: string) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/amend`, post({ instruction }));

/**
 * FLF-375 (BF nguyên tắc 9): tin nhắn trong lúc CR mở — lệnh sửa ⇒ BE gộp vào CR (như `amendCr`), câu hỏi ⇒ AI trả lời
 * từ SRS + trạng thái CR, không thành yêu cầu bổ sung.
 */
/** `locationId` = phần đề xuất đang chọn: hướng sửa ⇒ BE soạn lại đúng phần đó (`redrafted`), câu hỏi vẫn được trả lời. */
export const sendCrMessage = (projectId: string, crId: string, text: string, language?: "vi" | "en", locationId?: string) =>
  apiCall<CrDetail & { message: CrMessageOutcome }>(
    `${cr(projectId, crId)}/messages`,
    post({ text, ...(language ? { language } : {}), ...(locationId ? { location_id: locationId } : {}) })
  );

/** Phase 7: đính kèm đoạn văn bản nguồn (chỉ khi CR ở `draft` / `awaiting_answers`). */
export const addCrMaterialText = (projectId: string, crId: string, body: { name: string; text: string }) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/materials`, post(body));

/** Phase 7: upload file (.docx/.pdf/.txt/.md/PNG/JPEG) — BE tách chữ, ảnh nhờ AI đọc (1 credit). */
export const addCrMaterialFile = (projectId: string, crId: string, file: File) => {
  const form = new FormData();
  form.append("file", file);
  return apiCall<CrDetail>(`${cr(projectId, crId)}/materials`, { method: "POST", body: form });
};

export const deleteCrMaterial = (projectId: string, crId: string, materialId: string) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/materials/${encodeURIComponent(materialId)}`, { method: "DELETE" });

export const patchLocation = (projectId: string, crId: string, locationId: string, body: PatchLocationRequest) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/locations/${encodeURIComponent(locationId)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });

/** BPMN 3.9 (mode 1 v3): CR `manual_fix` ⇒ sửa đề xuất một vị trí bằng skill của step sở hữu, theo hướng của BA. */
export const draftInOwnerStep = (projectId: string, crId: string, locationId: string, body: OwnerStepDraftRequest) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/locations/${encodeURIComponent(locationId)}/owner-step-draft`, post(body));

export const decideGroup = (projectId: string, crId: string, groupId: string, body: GroupDecisionRequest) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/groups/${encodeURIComponent(groupId)}/decision`, post(body));

export const closeCr = (projectId: string, crId: string, reason: string) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/close`, post({ reason }));

export const cancelCr = (projectId: string, crId: string, reason: string) =>
  apiCall<CrDetail>(`${cr(projectId, crId)}/cancel`, post({ reason }));

/** Hoàn tác một CR đã ghi: BE tạo CR mới (nguồn `revert`, đã chạy kiểm) — 409 `CR_OWN_OPEN` khi người này còn CR dở. */
export const revertCr = (projectId: string, crId: string, body: RevertCrRequest) => apiCall<CrDetail>(`${cr(projectId, crId)}/revert`, post(body));

/**
 * #23a: ảnh của vị trí sơ đồ gốc — `after` = sơ đồ FlintFlow vẽ từ dữ liệu sau CR (phần `part`), `original` = ảnh gốc của file.
 * Cần token nên không dùng thẳng `<img src>`: trả object URL (người gọi tự `URL.revokeObjectURL`) + số phần của sơ đồ.
 */
/** #23a: `at_proposal` / `current` = hình lúc AI soạn / hiện tại cho so sánh 3 cột khi hai người sửa cùng lúc (FLF-524). */
export type DiagramImageVariant = "after" | "original" | "at_proposal" | "current";

export const fetchCrDiagramImage = async (
  projectId: string,
  crId: string,
  locationId: string,
  query: { kind: OriginalDiagramKind; owner?: string | null; part?: number; variant: DiagramImageVariant; slot?: string | null }
): Promise<{ url: string; parts: number }> => {
  const params = new URLSearchParams({ kind: query.kind, variant: query.variant, part: String(query.part ?? 0) });
  if (query.owner) params.set("owner", query.owner);
  // FLF-511: khoá chỗ hình (`<custom_id>:<thứ tự>`) — mỗi hình gốc một ảnh; không có ⇒ BE tìm khối đầu tiên khớp (loại, chủ)
  if (query.slot) params.set("slot", query.slot);
  const res = await authFetch(`${cr(projectId, crId)}/locations/${encodeURIComponent(locationId)}/diagram-preview.png?${params.toString()}`);
  if (!res.ok) throw new ApiClientError(res.status, "DIAGRAM_PREVIEW_FAILED", await readRawErrorMessage(res, `HTTP ${res.status}`));
  const parts = Number(res.headers.get("X-Diagram-Parts") ?? "1");
  return { url: URL.createObjectURL(await res.blob()), parts: Number.isFinite(parts) && parts > 0 ? parts : 1 };
};
