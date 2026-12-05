/**
 * Comment ghim vào nội dung SRS (UC-49) — phản chiếu `CommentDto` của BE (`modules/comment/comment.service.ts`),
 * contract `pipeline-contract.md` endpoint 28–31.
 *
 * Comment KHÔNG đổi nội dung tài liệu (BR-05). Kết luận một comment (`resolve`) trên mục có bước đã
 * Accept sẽ **mở lại bước đó** ở BE (UC-47) — UI phải nói trước cho người dùng.
 */
import type { OrgRole } from "./organization";
import type { Change } from "./spine";

export type CommentStatus = "open" | "resolved" | "converted";

export const COMMENT_TEXT_MAX = 2000;
/** Số người tối đa được tag `@` trong một comment / trả lời (BE từ chối nếu hơn). */
export const COMMENT_MENTION_MAX = 10;

export interface CommentPerson {
  _id: string;
  name: string | null;
  email: string | null;
}

/** Phiên bản đang đọc lúc viết comment: bản nháp, hoặc một baseline đã phát hành (BR-27). */
export interface CommentVersion {
  source: "draft" | "baseline";
  /** `snapshot_ref` của baseline; `null` với bản nháp. */
  baseline_id: string | null;
  /** `draft`, `v1.0`, `0.1`… */
  label: string;
}

/** Chỗ ghim: một section của tài liệu, có thể thu hẹp tới một block trong section. */
export interface CommentAnchor {
  /** `RenderedSection.id` */
  section_id: string;
  /** Chỉ số trong `section.blocks`; `null` = cả section. */
  block_index: number | null;
  /** Nhãn do BE dựng, vd `3.2.4 Cancel booking › Block 2`. */
  label: string;
  excerpt: string | null;
}

export interface CommentReply {
  author: CommentPerson;
  author_role: OrgRole;
  text: string;
  /** Người được tag `@` trong trả lời; thiếu ở dữ liệu cũ. */
  mentions?: CommentPerson[];
  at: string;
}

export interface SrsComment {
  comment_id: string;
  version: CommentVersion;
  anchor: CommentAnchor;
  author: CommentPerson;
  author_role: OrgRole;
  text: string;
  /** Người Lead giao xử lý; có rồi thì chỉ người đó hoặc Lead kết luận được. Thiếu / `null` = chưa giao. */
  assignee?: CommentPerson | null;
  /** Người được tag `@`; chữ "@Tên" trong `text` tô sáng theo danh sách này. */
  mentions?: CommentPerson[];
  status: CommentStatus;
  /** Mã change request khi comment đã được chuyển thành CR (mode 1). */
  cr_id: string | null;
  handled_by: CommentPerson | null;
  handled_at: string | null;
  /** Kết luận lượt xử lý; `null` khi chưa xử lý hoặc đã chuyển thành CR. */
  resolution: CommentResolution | null;
  /** FLF-271: bước sở hữu mục được ghim — xử lý "đã sửa" sẽ mở lại bước này; thiếu / rỗng với mục nhóm hoặc ngoài mẫu. */
  step_ids?: string[];
  replies: CommentReply[];
  created_at: string;
}

/** Body của `POST /projects/:id/comments`. `block_index` vắng hoặc `null` ⇒ ghim cả section. */
export interface CreateCommentRequest {
  version: { source: "draft" | "baseline"; baseline_id?: string };
  anchor: { section_id: string; block_index?: number | null };
  text: string;
  /** Chỉ Lead gửi được; người được giao là Lead/Analyst của org. */
  assignee_id?: string | null;
  mention_ids?: string[];
}

/** Nội dung ô soạn comment / trả lời: chữ thuần + người được tag (+ người được giao khi Lead tạo comment). */
export interface CommentDraft {
  text: string;
  mention_ids: string[];
  assignee_id?: string | null;
}

/** Chỗ người dùng vừa chọn để ghim — chưa gửi lên BE. */
export interface PendingCommentAnchor {
  sectionId: string;
  blockIndex?: number;
  /** Nhãn mục để hiện trong ô soạn ("§3.2 Actors"); BE vẫn tự dựng nhãn thật khi ghi. */
  label: string;
}

/**
 * Hai nhánh kết luận một comment (`business-flow.md §3.5`): đã nhờ AI sửa qua chat, hoặc giữ nguyên
 * kèm lý do. Tách hai nhánh vì Lead duyệt lại cần biết **vì sao** comment được đóng.
 */
export type CommentResolutionKind = "fixed" | "kept";

/** Lý do bắt buộc khi giữ nguyên — BE từ chối nếu ngắn hơn ngần này. */
export const KEEP_REASON_MIN_LENGTH = 10;

export interface CommentResolution {
  kind: CommentResolutionKind;
  /** `null` với `fixed`: nội dung đã đổi, bản thân thay đổi là lời giải thích. */
  reason: string | null;
  /**
   * Lượt thay đổi đã sửa theo comment (`Change.txn`) — `fixed` mới luôn có; `kept` và comment `fixed` cũ ⇒ `null`
   * (vẫn hiện "Đã sửa", không có link xem thay đổi).
   */
  txn?: string | null;
  spine_version?: number | null;
  cr_id?: string | null;
  /** Người làm lượt sửa (có thể khác `handled_by`); tác nhân hệ thống ⇒ `null`. */
  changed_by?: CommentPerson | null;
  changed_at?: string | null;
}

/** Body của `POST /comments/:id/resolve`. `fixed` bắt buộc `txn` (BE trả 400 nếu thiếu / sai). */
export interface CommentResolutionInput {
  kind: CommentResolutionKind;
  reason?: string;
  txn?: string;
}

/** Một lượt thay đổi ghi sau comment, để chọn khi bấm "Đã sửa" tay (`GET …/fix-candidates`). */
export interface CommentFixCandidate {
  txn: string;
  by: CommentPerson | null;
  at: string;
  /** Số thay đổi nội dung trong lượt. */
  count: number;
  /** Vài thay đổi đầu của lượt — viết thành câu bằng `describeChange`. */
  changes: Change[];
}

/** Comment là nguồn của một thay đổi / CR: "Nguồn: CM-012 của <tên>: <trích>". */
export interface SourceComment {
  comment_id: string;
  author: CommentPerson;
  excerpt: string;
}
