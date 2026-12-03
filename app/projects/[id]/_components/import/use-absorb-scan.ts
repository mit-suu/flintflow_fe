"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { useReducedMotion } from "motion/react";
import type { SectionBinKey } from "@/lib/section-bins";

/**
 * Lõi hiệu ứng "cắt tài liệu vào kho" của màn đọc khung: một đường cắt chạy dọc trang (trang tự cuộn theo); dòng nào đường cắt đi qua
 * thì tách khỏi trang thành mảnh bay vào icon của nhóm ở cột phải. Chỉ kể lại kết quả BE đã tính: chạy một lần mỗi lần upload, bỏ
 * qua / xem lại được, giảm chuyển động thì vào thẳng trạng thái đã lắng. Số đo giữ nguyên bản đầu (không đổi khi đổi giao diện trang).
 */

interface Point {
  x: number;
  y: number;
}

/** Một mảnh cắt khỏi trang: vị trí / kích thước lúc cắt (theo khung bao) và đích là tâm icon của nhóm. */
export interface Piece<R> {
  id: string;
  row: R;
  bin: SectionBinKey;
  from: Point;
  w: number;
  h: number;
  to: Point;
}

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;
export const FLIGHT_S = 1;
/** Thời gian đường cắt chạy hết trang - tỉ lệ số mục, kẹp để file nhỏ không chớp nhoáng, file lớn không bắt chờ lâu. */
const SCAN_MS_PER_SECTION = 70;
const SCAN_MIN_MS = 2600;
const SCAN_MAX_MS = 6500;
/** Đường cắt đứng ở khoảng này của khung nhìn khi trang cuộn theo. */
const CUT_LINE_AT = 0.42;
/** Mảnh cuối vào ô rồi thì chờ chừng này mới lắng. */
const SETTLE_MS = 350;

const seenKey = (k: string) => `ff:absorb-seen:${k}`;
export const readSeen = (k: string) => {
  try {
    return localStorage.getItem(seenKey(k)) === "1";
  } catch {
    return false;
  }
};
const writeSeen = (k: string) => {
  try {
    localStorage.setItem(seenKey(k), "1");
  } catch {
    // chế độ riêng tư - lần sau chạy lại hiệu ứng
  }
};

interface UseAbsorbScanArgs<R extends { key: string }> {
  /** Dòng bay được, theo thứ tự trang; `binOf` trả `null` ⇒ dòng không bay (heading nhóm). */
  rows: readonly R[];
  binOf: (row: R) => SectionBinKey | null;
  wrapRef: RefObject<HTMLElement | null>;
  paperRef: RefObject<HTMLElement | null>;
  cutLineRef: RefObject<HTMLElement | null>;
  rowRefs: RefObject<Map<string, HTMLElement>>;
  chipRefs: RefObject<Map<SectionBinKey, HTMLElement>>;
  playKey: string;
}

export function useAbsorbScan<R extends { key: string }>({ rows, binOf, wrapRef, paperRef, cutLineRef, rowRefs, chipRefs, playKey }: UseAbsorbScanArgs<R>) {
  const reduceMotion = useReducedMotion();
  const rafRef = useRef(0);
  const [pieces, setPieces] = useState<Piece<R>[]>([]);
  const [cut, setCut] = useState<ReadonlySet<string>>(new Set());
  const [arrived, setArrived] = useState<Record<string, number>>({});
  const [playing, setPlaying] = useState(false);
  /** Hiệu ứng sắp chạy (chưa tới khung hình đầu) - trang đã phải ở dạng thô, không được loé nhãn trạng thái. */
  const [pending, setPending] = useState(() => typeof window !== "undefined" && rows.length > 0 && !readSeen(playKey));
  const [scanning, setScanning] = useState(false);
  const [round, setRound] = useState(0);

  // Màn cha poll lại dữ liệu ⇒ `rows` đổi tham chiếu; vòng cắt đọc qua ref để không bị huỷ giữa chừng
  const dataRef = useRef({ rows, binOf });
  useEffect(() => {
    dataRef.current = { rows, binOf };
  }, [rows, binOf]);

  const finish = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    setPlaying(false);
    setPending(false);
    setScanning(false);
    setPieces([]);
    setCut(new Set());
    if (paperRef.current) paperRef.current.scrollTop = 0;
  }, [paperRef]);

  // Chạy một lần mỗi lần upload (hoặc khi bấm Xem lại); giảm chuyển động / đã xem ⇒ vào thẳng trạng thái đã lắng
  useEffect(() => {
    if (reduceMotion || (round === 0 && readSeen(playKey))) return;
    const paper = paperRef.current;
    const wrap = wrapRef.current;
    const { rows, binOf } = dataRef.current;
    if (!paper || !wrap || rows.length === 0) return;
    const duration = Math.min(Math.max(rows.length * SCAN_MS_PER_SECTION, SCAN_MIN_MS), SCAN_MAX_MS);
    const launched = new Set<string>();
    let start = 0;

    const tick = (now: number) => {
      if (!start) {
        start = now;
        paper.scrollTop = 0;
        setArrived({});
        setCut(new Set());
        setPieces([]);
        setPlaying(true);
        setScanning(true);
        writeSeen(playKey);
      }
      const p = Math.min((now - start) / duration, 1);
      const total = paper.scrollHeight;
      const view = paper.clientHeight;
      // Con trỏ cắt theo toạ độ nội dung; trang cuộn để con trỏ đứng ở CUT_LINE_AT của khung nhìn
      const cursor = p * total;
      paper.scrollTop = Math.min(Math.max(cursor - view * CUT_LINE_AT, 0), Math.max(total - view, 0));
      if (cutLineRef.current) cutLineRef.current.style.transform = `translateY(${cursor - paper.scrollTop}px)`;

      const box = wrap.getBoundingClientRect();
      const paperBox = paper.getBoundingClientRect();
      const fresh: Piece<R>[] = [];
      for (const r of rows) {
        if (launched.has(r.key)) continue;
        const el = rowRefs.current.get(r.key);
        // Toạ độ dòng theo nội dung trang (không phụ thuộc phần tử cha định vị)
        const top = el ? el.getBoundingClientRect().top - paperBox.top + paper.scrollTop : 0;
        if (!el || top + el.offsetHeight / 2 > cursor) continue;
        launched.add(r.key);
        const bin = binOf(r);
        if (!bin) continue;
        // Cột phải dính khi cuộn: đọc lại toạ độ icon đích ngay lúc phóng mảnh
        const chip = chipRefs.current.get(bin)?.getBoundingClientRect();
        if (!chip) continue;
        const rect = el.getBoundingClientRect();
        fresh.push({
          id: r.key,
          row: r,
          bin,
          from: { x: rect.left - box.left, y: rect.top - box.top },
          w: rect.width,
          h: rect.height,
          to: { x: chip.left + chip.width / 2 - box.left, y: chip.top + chip.height / 2 - box.top },
        });
      }
      if (fresh.length) {
        setPieces((cur) => [...cur, ...fresh]);
        setCut((cur) => new Set([...cur, ...fresh.map((f) => f.id)]));
      }
      if (p < 1) rafRef.current = requestAnimationFrame(tick);
      else setScanning(false);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playKey, reduceMotion, round, paperRef, wrapRef, cutLineRef, rowRefs, chipRefs]);

  // Đường cắt đã hết trang và mảnh cuối đã vào ô ⇒ lắng (trang liền lại, ô giữ số cuối)
  useEffect(() => {
    if (!playing || scanning || pieces.length) return;
    const timer = setTimeout(finish, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [playing, scanning, pieces.length, finish]);

  const land = useCallback((piece: Piece<R>) => {
    setPieces((cur) => cur.filter((p) => p.id !== piece.id));
    setArrived((a) => ({ ...a, [piece.bin]: (a[piece.bin] ?? 0) + 1 }));
  }, []);

  const replay = useCallback(() => setRound((r) => r + 1), []);

  /** Trang thô: tài liệu như khách viết, chưa đọc. */
  const raw = playing || (pending && !reduceMotion);
  return { pieces, cut, arrived, playing, scanning, raw, round, reduceMotion, finish, replay, land };
}
