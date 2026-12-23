import { useCallback, useEffect, useRef, useState } from "react";
import { listProjectDocuments } from "@/lib/api/documents";
import type { ProjectDocument } from "@/types/document";

/** Nhịp hỏi lại danh sách tài liệu trong lúc BE đọc lần lượt. */
export const REFERENCE_POLL_MS = 2_000;

export interface ReferenceReading {
  /** Số tài liệu của lượt đọc; `null` khi không lấy được danh sách ⇒ chỉ nói chung. */
  total: number | null;
  done: number;
  /** Chỉ có khi lượt đọc đúng một tệp: BE đánh dấu mọi tệp cùng lúc nên nhiều tệp thì không biết chắc tệp nào đang đọc. */
  fileName: string | null;
}

/**
 * Theo dõi lượt AI đọc tài liệu tham khảo chạy ngay trong một request (đồng ý credit): ghi lại `_id` các tệp đang chờ trước
 * khi gửi, rồi hỏi lại danh sách và chỉ đếm đúng các tệp đó.
 */
export function useReferenceReading(projectId: string) {
  const [reading, setReading] = useState<ReferenceReading | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stop = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  const list = useCallback(
    (): Promise<ProjectDocument[] | null> =>
      listProjectDocuments(projectId)
        .then((r) => r.data ?? null)
        .catch(() => null),
    [projectId]
  );

  /** Chạy `action` với dòng chờ. `onUnreadable`: xong mà có tệp AI không đọc được. Lỗi của `action` ném lại cho nơi gọi. */
  const track = useCallback(
    async <T>(action: () => Promise<T>, onUnreadable?: (count: number) => void): Promise<T> => {
      setReading({ total: null, done: 0, fileName: null });
      let finished = false;
      try {
        const waiting = (await list())?.filter((d) => d.parseStatus === "success" && d.summaryStatus === "pending") ?? [];
        const ids = new Set(waiting.map((d) => d._id));
        const ofRun = (docs: ProjectDocument[] | null) => docs?.filter((d) => ids.has(d._id)) ?? [];
        if (ids.size > 0) {
          setReading({ total: ids.size, done: 0, fileName: ids.size === 1 ? waiting[0].originalName : null });
          stop();
          timerRef.current = setInterval(() => {
            void list().then((docs) => {
              if (finished || !docs) return;
              const done = ofRun(docs).filter((d) => d.summaryStatus === "success" || d.summaryStatus === "failed").length;
              setReading((prev) => (prev ? { ...prev, done: Math.max(prev.done, done) } : prev));
            });
          }, REFERENCE_POLL_MS);
        }
        const result = await action();
        if (onUnreadable && ids.size > 0) {
          void list().then((docs) => {
            const failed = ofRun(docs).filter((d) => d.summaryStatus === "failed").length;
            if (failed > 0) onUnreadable(failed);
          });
        }
        return result;
      } finally {
        finished = true;
        stop();
        setReading(null);
      }
    },
    [list, stop]
  );

  return { reading, track };
}
