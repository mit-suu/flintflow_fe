"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode
} from "react";
import { useLocale, useTranslations } from "next-intl";
import type { ChatMessage, DiscoveryQuestion } from "@/types/chat";
import type { ChatSession } from "@/types/chat";
import { workspaceStepLabel as stepLabelOf } from "./phase-labels";
import Icon from "@/components/ui/Icon";
import { AiWaitLine } from "@/components/ui/ai-activity";
import ChatBubble, { writeBadgeOf } from "./ChatBubble";
import ChatInput from "./ChatInput";
import QuestionStepperInput, { formatAnswers } from "./QuestionStepperInput";
import { parseChatQuestion } from "@/lib/question-options";
import type { Locale } from "@/lib/i18n";
import { answeredQuestionMessages } from "./answered-questions";

interface ChatPaneProps {
  width?: number;
  /** Không có khung bên phải (Brief chưa có dữ liệu) ⇒ khung chat giãn hết chỗ còn lại. */
  fill?: boolean;
  session: ChatSession | null;
  /** Nhãn step hiện tại, tên đời thường (`Actor`) — không hiện mã B-x.y / S-x.y. */
  stepLabel?: string | null;
  /** Tiến độ chưa tải xong (chưa biết bước) ⇒ khung chờ cùng cỡ chip bước, không để chip bật ra sau. */
  stepLabelLoading?: boolean;
  /** Mã step (`S-3.1`) — chỉ để trong tooltip của nhãn. */
  stepCode?: string | null;
  inputMessage: string;
  setInputMessage: (msg: string) => void;
  onSendMessage: (customContent?: string) => void;
  sending: boolean;
  /** Dừng lượt AI đang chạy (chat stream hoặc lượt chạy step) — nút dừng + Esc trên ô nhập. */
  onStop?: () => void;
  pendingAttachments: File[];
  onSelectAttachment: (e: ChangeEvent<HTMLInputElement>) => void;
  onRemoveAttachment: (name: string) => void;
  onRequestRollback?: (messageIndex: number) => void;
  streamingMessage?: string | null;
  isStreaming?: boolean;
  /** Thẻ của pipeline (nhật ký step, cổng chốt) hiển thị sau tin nhắn. */
  children?: ReactNode;
  /** Thẻ câu hỏi đặt ngay trên ô nhập (ô nhập vẫn giữ), ví dụ ElicitPanel khi step chờ câu trả lời. */
  questionCard?: ReactNode;
  /**
   * `questionCard` có thật sự vẽ thẻ không — `ElicitPanel` không vẽ gì khi mọi câu chờ đều là câu mở (không có lựa chọn).
   * Khi đó ô nhập không thu gọn và không nói "Hoặc trả lời trực tiếp…" như thể có thẻ để chọn (FLF-393). Mặc định: có thẻ.
   */
  questionCardVisible?: boolean;
  /** Thông báo / gợi ý ngay trên ô nhập (vd file đính kèm trông như SRS, kết quả đọc file lệch bản sơ bộ). */
  inputNotice?: ReactNode;
  /**
   * Nhận lệnh sửa tài liệu (UC 6.8) — gửi khi chip "Sửa tài liệu" đang bật. Phiên phụ (`is_pipeline === false`) vẫn
   * hỏi đáp như thường; trước FLF-244 ô chat ở đó bị ép thành lệnh sửa.
   */
  onEditInstruction?: (instruction: string) => void;
  /** Phiên phụ: nút "Về phiên chính" trên dải thông báo (quy trình soạn tài liệu chạy ở phiên chính). */
  onGoToPipeline?: () => void;
  /** Có ⇒ chế độ chỉ đọc (Viewer): thay ô nhập và thẻ hỏi bằng dòng thông báo này (FLF-244). */
  readOnlyNotice?: string;
  /** Tin gửi đi đường lệnh sửa (CR đang mở trong khung chat / ý định sửa một lần từ nút "Sửa mục này"). */
  editMode?: boolean;
  /** Chip "Hỏi kiến thức BA" trên ô nhập (FLF-279). */
  knowledgeMode?: boolean;
  onToggleKnowledgeMode?: () => void;
  /** Máy chủ tắt Knowledge RAG ⇒ ẩn chip. */
  knowledgeHidden?: boolean;
  /**
   * Đang chờ câu trả lời tri thức. Luồng này không stream chữ nên không có bong bóng chữ chạy để báo
   * lượt còn sống — phải vẽ một dòng chờ riêng, nếu không khung chat im lặng hoàn toàn.
   */
  knowledgePending?: boolean;
  /** Nút thêm trên thanh công cụ ô nhập (menu cách AI làm việc). */
  inputTools?: ReactNode;
  /** Tiêu đề pane — mặc định của workspace pipeline (mode 2). */
  title?: string;
  /** Thay khung gợi ý khi chưa có tin nhắn (vd mode 1: chat chỉ để hỏi đáp). */
  emptyState?: ReactNode;
  /** Placeholder ô nhập — mặc định của ChatInput. */
  inputPlaceholder?: string;
  /** Placeholder khi chip "Sửa tài liệu" bật (mode 1: theo bước của change request trong chat). */
  editPlaceholder?: string;
  /** FLF-519: chip đính kèm trong ô nhập (cờ của CR sắp tạo, "Đang trả lời"). Không có ⇒ ô nhập như cũ. */
  composerAttachments?: ReactNode;
  /** FLF-519: còn chip cờ ⇒ gửi được với ô gõ trống. */
  allowEmptySend?: boolean;
  /** Đầu thanh tiêu đề, trước tên pane (vd. nút lịch sử phiên chat). */
  headerStart?: ReactNode;
  /** Dải ghim ngay dưới thanh tiêu đề, ngoài vùng cuộn (vd. mã CR + tiến trình): cuộn tin nhắn không trôi, không đè tin. */
  pinned?: ReactNode;
  /** Bên phải thanh tiêu đề, trước chip bước (vd. nút "Tài liệu" của dự án). */
  headerEnd?: ReactNode;
  /** Khung sát mép trái màn hình (rail tiến độ ẩn / mở rộng trang) ⇒ chỉ bo góc bên phải; còn lại bo hai góc trên. */
  flushLeft?: boolean;
  /**
   * Ẩn tin AI cuối của lịch sử: nó là lời đáp của lượt hỏi đang chờ và đã được gộp vào bong bóng câu hỏi (children) —
   * hiện cả hai là một câu trả lời bị tách làm đôi.
   */
  hideTrailingAiMessage?: boolean;
}

/**
 * BUG-24: chat trộn lẫn giữa các bước — ở S-5.3 của màn S05 vẫn thấy nguyên đoạn nói về màn S04, còn ở
 * S-8 vẫn thấy lịch sử từ S-5. Phân đoạn theo `step` của từng tin nhắn và chèn một dòng tiêu đề mỗi khi
 * đổi bước, để đọc tới đâu biết mình đang đọc về cái gì.
 */
export const stepDividers = (
  messages: readonly ChatMessage[]
): (number | null)[] => {
  let previous: string | undefined;
  return messages.map((msg) => {
    const changed = msg.step !== undefined && msg.step !== previous;
    if (msg.step !== undefined) previous = msg.step;
    return changed ? 1 : null;
  });
};

/**
 * Câu hỏi CÓ lựa chọn trong tin nhắn AI cuối (hỏi đáp tự do, không phải Elicit của step) — vào thẻ hỏi. Câu mở
 * hiện trong bong bóng AI (`ChatBubble`). Đọc cả tin nhắn cũ (`suggestedAnswers`) lẫn mới (`options`).
 */
/**
 * FLF-311: tin AI là câu hỏi làm rõ của LỆNH SỬA (vd màn hình riêng hay popup) ⇒ câu trả lời phải đi tiếp lệnh sửa
 * (`onEditInstruction`), không phải lượt chat thường — nếu không BE coi "Popup mở từ My Grades" là một câu chat và lệnh
 * thêm use case dở dang.
 */
export const isChangeClarification = (content: string): boolean => {
  try {
    return (JSON.parse(content) as { kind?: unknown }).kind === "change_clarification";
  } catch {
    return false;
  }
};

const parseQuestions = (content: string): DiscoveryQuestion[] => {
  try {
    const parsed: unknown = JSON.parse(content);
    const questions = (parsed as { questions?: unknown }).questions;
    if (!Array.isArray(questions)) return [];
    return questions.flatMap((q) => {
      const question = parseChatQuestion(q);
      return question && question.options.length > 0 ? [question] : [];
    });
  } catch {
    return [];
  }
};

export default function ChatPane({
  width,
  fill = false,
  session,
  stepLabel,
  stepLabelLoading = false,
  stepCode = null,
  inputMessage,
  setInputMessage,
  onSendMessage,
  sending,
  pendingAttachments,
  onSelectAttachment,
  onRemoveAttachment,
  onRequestRollback,
  streamingMessage,
  isStreaming = false,
  children,
  questionCard,
  questionCardVisible,
  inputNotice,
  onEditInstruction,
  onGoToPipeline,
  readOnlyNotice,
  title,
  emptyState,
  inputPlaceholder,
  editPlaceholder,
  composerAttachments,
  allowEmptySend,
  headerStart,
  pinned,
  headerEnd,
  flushLeft = false,
  hideTrailingAiMessage = false,
  editMode = false,
  knowledgeMode = false,
  onToggleKnowledgeMode,
  knowledgeHidden = false,
  knowledgePending = false,
  inputTools,
  onStop
}: ChatPaneProps) {
  const t = useTranslations("workspace.chatPane");
  const tSteps = useTranslations("aiActivity.steps");
  const locale = useLocale() as Locale;
  const dividerLabel = (step: string) => stepLabelOf(step, locale);
  const scrollRef = useRef<HTMLDivElement>(null);
  // Ô nhập nổi đè lên đáy danh sách tin nhắn ⇒ đo chiều cao của nó để chừa chỗ cho tin nhắn cuối
  const footerRef = useRef<HTMLDivElement>(null);
  const [footerHeight, setFooterHeight] = useState(0);
  // Dải ghim: đo chiều cao để vùng cuộn bắt đầu ngay dưới nó
  const pinnedBarRef = useRef<HTMLDivElement>(null);
  const [pinnedHeight, setPinnedHeight] = useState(0);
  const hasPinned = Boolean(pinned);
  useEffect(() => {
    const el = pinnedBarRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setPinnedHeight(el.offsetHeight));
    observer.observe(el);
    return () => {
      observer.disconnect();
      setPinnedHeight(0);
    };
  }, [hasPinned]);
  useEffect(() => {
    const el = footerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setFooterHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const messages = useMemo(() => {
    const all = session?.messages ?? [];
    return hideTrailingAiMessage && all.at(-1)?.role === "ai"
      ? all.slice(0, -1)
      : all;
  }, [session?.messages, hideTrailingAiMessage]);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

  // Bám đáy kiểu ChatGPT: chỉ tự cuộn xuống khi user đang ở đáy. User cuộn lên đọc tin cũ thì thôi bám, cuộn lại tới
  // đáy thì bám tiếp. Chỉ coi là "rời đáy" khi scrollTop GIẢM (user cuộn lên) — lượt cuộn mượt do code chạy xuống đáy,
  // hay nội dung dài thêm, không làm mất trạng thái bám.
  const pinnedRef = useRef(true);
  const lastTopRef = useRef(0);
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const top = el.scrollTop;
    if (el.scrollHeight - top - el.clientHeight < 80) pinnedRef.current = true;
    else if (top < lastTopRef.current) pinnedRef.current = false;
    lastTopRef.current = top;
  };
  // User vừa gửi tin ⇒ luôn kéo xuống cho thấy tin của mình, kể cả khi đang cuộn ở trên
  const lastMessage = messages.at(-1);
  const sentByUser = lastMessage?.role === "user";
  const messageCount = messages.length;
  const prevCountRef = useRef(messageCount);

  useEffect(() => {
    // Cuộn tới đáy vùng cuộn (gồm cả phần chừa cho ô nhập), không phải tới phần tử cuối — nếu không tin nhắn cuối nằm dưới ô nhập
    const el = scrollRef.current;
    if (!el) return;
    const userJustSent = sentByUser && messageCount > prevCountRef.current;
    prevCountRef.current = messageCount;
    if (userJustSent) pinnedRef.current = true;
    // `children` là JSX dựng lại mỗi lần trang render ⇒ effect chạy rất thường xuyên; không bám đáy thì để yên chỗ user đang đọc
    if (!pinnedRef.current) return;
    if (typeof el.scrollTo === "function")
      el.scrollTo({
        top: el.scrollHeight,
        behavior: streamingMessage !== null ? "auto" : "smooth"
      });
    else el.scrollTop = el.scrollHeight;
  }, [messages, streamingMessage, children, footerHeight, sentByUser, messageCount]);

  const dividers = useMemo(() => stepDividers(messages), [messages]);
  // P05 + FLF-529: tin hỏi đã có câu trả lời ngay sau ⇒ hiện từng cặp hỏi-đáp trong tin AI; tin trả lời đã ghép xong thì ẩn
  const answered = useMemo(() => answeredQuestionMessages(messages), [messages]);
  const pairedAnswers = useMemo(() => new Set([...answered.values()].filter((a) => a.view !== null).map((a) => a.answerIndex)), [answered]);
  // Chỉ bản xem trước mới nhất còn chờ xác nhận — bản cũ hơn đã bị lệnh sau thay, nhãn "Chờ bạn xác nhận" ở đó là sai
  const latestPreviewIdx = useMemo(() => messages.findLastIndex((m) => writeBadgeOf(m)?.key === "pending"), [messages]);
  const last = messages[messages.length - 1];
  const questionKey =
    last?.role === "ai" ? `${messages.length}:${last.content}` : null;
  const latestQuestions = useMemo(
    () => (last?.role === "ai" ? parseQuestions(last.content) : []),
    [last]
  );
  const showQuestions =
    !questionCard && latestQuestions.length > 0 && dismissedKey !== questionKey;
  const cardShown = Boolean(questionCard) && (questionCardVisible ?? true);
  const answersChangeQuestion = last?.role === "ai" && isChangeClarification(last.content);

  // Không có session hoặc session vắng field ⇒ coi như pipeline. Phiên phụ chỉ khác ở dải thông báo — gửi là hỏi đáp,
  // bật chip là lệnh sửa, như phiên chính (FLF-244).
  const isNonPipelineSession = session?.is_pipeline === false;
  const sendAsEdit = editMode && Boolean(onEditInstruction);

  return (
    <section
      id="flintflow-chat-pane"
      style={width && !fill ? { width: `${width}px` } : undefined}
      // `border` trần lấy `currentColor` của Tailwind 4 ⇒ viền đen theo màu chữ; chỉ rõ màu hairline
      className={`${fill ? "flex-1" : width ? "" : "w-[460px]"} relative shrink min-w-[320px] border-[0.5px] border-t-0 border-b-0 border-outline flex flex-col overflow-hidden`}>
      {/* Thanh tiêu đề nổi trên nội dung: không có nền riêng, tin nhắn cuộn qua phía dưới và chỉ bị che bởi
          nền của từng thứ trong thanh (nút lịch sử, chip bước) */}
      {/* Container query "chathead" theo bề rộng khung chat: nút Tài liệu (headerEnd) thu về icon + số, chip bước ẩn hẳn khi không
          còn đủ chỗ cho vài chữ (bước vẫn thấy ở rail tiến độ và dòng phân đoạn trong chat) — không để chip còn mỗi "T…" */}
      <div className="@container/chathead absolute inset-x-0 top-0 z-20 px-3 flex justify-between items-center gap-2 h-12 pointer-events-none">
        {/* Tiêu đề giữ nguyên; thiếu chỗ thì chip bước (bên phải) co lại trước */}
        <div className="flex items-center gap-1.5 min-w-0 shrink-0 max-w-[70%] pointer-events-auto">
          {headerStart}
          {/* Nhãn tĩnh không mang màu thương hiệu — tím để dành cho trạng thái (chip bước) và hành động.
              Dải mờ của vùng cuộn đã đặc trước khi chạm hàng này nên chữ trần vẫn đọc rõ. */}
          <h2 className="font-bold text-on-surface text-body truncate">
            {title ?? t("title")}
          </h2>
        </div>
        {(headerEnd || stepLabel || stepLabelLoading) && (
          <div className="flex-1 flex items-center justify-end gap-1.5 min-w-0">
            {headerEnd && <div className="shrink-0 pointer-events-auto">{headerEnd}</div>}
            {!stepLabel && stepLabelLoading && (
              <span aria-hidden className="hidden @[24rem]/chathead:block w-28 h-[22px] rounded-full bg-primary-soft animate-pulse" />
            )}
            {stepLabel && (
              <span
                title={stepCode ?? undefined}
                className="pointer-events-auto hidden @[24rem]/chathead:block min-w-[6rem] text-caption font-bold text-primary-hover bg-primary-soft px-2.5 py-0.5 rounded-full truncate max-w-[200px]">
                {stepLabel}
              </span>
            )}
          </div>
        )}
      </div>

      {pinned && (
        <div ref={pinnedBarRef} className="absolute inset-x-0 top-12 z-10 px-6 pt-1 pb-3 bg-surface-container-lowest">
          <div className="mx-auto w-full max-w-[720px]">{pinned}</div>
        </div>
      )}

      <div className="relative flex-1 min-h-0">
        {/* Tin nhắn mờ dần ở cả hai mép: trên khi cuộn lên sau thanh tiêu đề, dưới khi chạm ô nhập —
            mép mờ thay cho dải nền chắn, nên nền pane liền một khối. Vùng cuộn dừng ngay trên ô nhập (chiều cao trừ
            phần ô nhập) và bắt đầu ngay dưới thanh tiêu đề (mt-12 = h-12): để vùng cuộn chạy dưới hai thứ đó thì thanh cuộn
            bị che hai đầu, dài qua ô nhập, khó kéo */}
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          style={{ height: `calc(100% - ${footerHeight}px - 3rem - ${pinnedHeight}px)`, ...(pinnedHeight ? { marginTop: `calc(3rem + ${pinnedHeight}px)` } : {}) }}
          // Mép trên mờ dần 24px ngay dưới thanh tiêu đề, chữ cuộn lên không chồng vào chữ "Trò chuyện và duyệt".
          // `overflow-x-hidden`: chỉ cuộn dọc; khối rộng (bảng, code) tự có thanh cuộn ngang riêng
          className="mt-12 overflow-y-auto overflow-x-hidden ff-scroll px-6 pt-7 pb-8 [mask-image:linear-gradient(to_bottom,transparent_0,black_24px,black_calc(100%-20px),transparent)]">
          {/* Cột đọc giới hạn bề rộng, khoảng thở rộng giữa các lượt — kiểu ChatGPT */}
          {/* `break-words` (kế thừa xuống mọi tin): link / chữ liền dài tự xuống dòng, không đẩy khung chat cuộn ngang */}
          <div className="mx-auto w-full max-w-[720px] min-h-full flex flex-col gap-6 break-words">
            {messages.length === 0 &&
              !children &&
              (emptyState ?? (
                <div className="my-auto mx-auto max-w-sm text-center flex flex-col items-center gap-3 bg-surface-container-lowest rounded-card p-6">
                  <div className="w-10 h-10 rounded-control bg-primary-soft text-primary flex items-center justify-center">
                    <Icon
                      name="feedback"
                      size={20}
                    />
                  </div>
                  <h3 className="font-bold text-on-surface text-heading">
                    {t("emptyTitle")}
                  </h3>
                  <p className="text-on-surface-muted text-body leading-relaxed">
                    {t("emptyBody")}
                  </p>
                </div>
              ))}

            {messages.map((msg, idx) => (
              <div
                key={idx}
                className="contents">
                {dividers[idx] !== null && msg.step && (
                  <div
                    className="flex items-center gap-2 pt-1"
                    title={msg.step}
                    aria-label={t("stepDivider", { step: dividerLabel(msg.step) })}>
                    <span className="h-px flex-1 bg-outline-variant" />
                    <span className="text-caption font-bold uppercase tracking-wider text-on-surface-muted shrink-0">
                      {dividerLabel(msg.step)}
                    </span>
                    <span className="h-px flex-1 bg-outline-variant" />
                  </div>
                )}
                {!pairedAnswers.has(idx) && (
                  <ChatBubble
                    message={msg}
                    messageIndex={idx}
                    onRequestRollback={onRequestRollback}
                    disabled={sending}
                    answered={answered.has(idx) ? answered.get(idx)!.view : undefined}
                    superseded={idx < latestPreviewIdx}
                  />
                )}
              </div>
            ))}

            {/* Lượt tri thức thắng: nó không có chữ để chạy, nên bong bóng streaming sẽ rỗng — hai khối
                chờ cùng lúc chỉ làm người đọc tưởng có hai lượt đang chạy. */}
            {knowledgePending ? (
              <AiWaitLine label={tSteps("searchKnowledge")} kind="reference" className="px-1" />
            ) : (
              isStreaming && (
                <ChatBubble
                  message={{
                    role: "ai",
                    content: streamingMessage ?? "",
                    createdAt: new Date().toISOString()
                  }}
                  isStreaming
                />
              )
            )}

            {isNonPipelineSession && (
              <div className="bg-primary-soft rounded-card p-3 text-body text-primary-hover flex flex-wrap items-center gap-2">
                <span className="flex-1 min-w-0">{t("sideSession")}</span>
                {onGoToPipeline && (
                  <button
                    type="button"
                    onClick={onGoToPipeline}
                    className="px-2.5 py-1 rounded-full text-body font-bold bg-primary text-on-primary hover:bg-primary-hover transition-colors cursor-pointer">
                    {t("goToPipeline")}
                  </button>
                )}
              </div>
            )}

            {children}
          </div>
        </div>

        <div
          ref={footerRef}
          className="absolute inset-x-0 bottom-0 z-10">
          {/* Thẻ hỏi + ô nhập cùng bề rộng với cột tin nhắn (720px + lề 2×24px), không giãn theo khung chat */}
          <div className="mx-auto w-full max-w-[768px]">
            {readOnlyNotice ? (
              <p
                role="note"
                className="mb-4 mx-6 bg-surface-container rounded-card px-4 py-3 text-body text-on-surface-muted">
                {readOnlyNotice}
              </p>
            ) : (
              <>
                {questionCard ??
                  (showQuestions && (
                    <QuestionStepperInput
                      key={questionKey ?? "questions"}
                      questions={latestQuestions}
                      onSubmit={(values) => {
                        // Chữ đang gõ ở ô chat đi cùng lượt gửi (trả lời câu mở trong tin nhắn AI)
                        const draft = inputMessage.trim();
                        const answer = [formatAnswers(values), draft].filter(Boolean).join("\n");
                        // FLF-311: trả lời câu hỏi làm rõ của lệnh sửa ⇒ đi tiếp lệnh sửa, không thành lượt chat thường
                        if (answersChangeQuestion && onEditInstruction) onEditInstruction(answer);
                        else onSendMessage(answer);
                        if (draft) setInputMessage("");
                      }}
                      onDismiss={() => setDismissedKey(questionKey)}
                      sending={sending}
                    />
                  ))}
                {inputNotice}
                {/* Ô chat luôn hiện — kể cả khi có thẻ câu hỏi, để trả lời thẳng bằng lời của mình */}
                <ChatInput
                  inputMessage={inputMessage}
                  setInputMessage={setInputMessage}
                  onSendMessage={(text) => {
                    // Gõ trả lời câu hỏi làm rõ của lệnh sửa (kể cả khi chip sửa đang tắt) ⇒ đi tiếp lệnh sửa như chọn gợi ý
                    if ((sendAsEdit || answersChangeQuestion) && onEditInstruction) {
                      onEditInstruction(text);
                      setInputMessage("");
                    } else {
                      onSendMessage(text);
                    }
                  }}
                  sending={sending}
                  onStop={onStop}
                  pendingAttachments={pendingAttachments}
                  onSelectAttachment={onSelectAttachment}
                  onRemoveAttachment={onRemoveAttachment}
                  compact={cardShown || showQuestions}
                  editMode={sendAsEdit}
                  onToggleKnowledgeMode={onToggleKnowledgeMode}
                  knowledgeMode={knowledgeMode}
                  knowledgeHidden={knowledgeHidden}
                  toolbarExtra={inputTools}
                  attachments={composerAttachments}
                  allowEmptySend={allowEmptySend}
                  placeholder={
                    // Chế độ tri thức xét trước cả thẻ hỏi: khi có thẻ hỏi, ô nhập thu gọn và chip chỉ
                    // còn icon, nên placeholder là tín hiệu rõ nhất cho biết câu gõ ra sẽ đi đâu.
                    knowledgeMode
                      ? t("knowledgePlaceholder")
                      : cardShown || showQuestions
                        ? t("answerDirectly")
                        : sendAsEdit
                          ? (editPlaceholder ?? t("editPlaceholder"))
                          : inputPlaceholder
                  }
                />
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
