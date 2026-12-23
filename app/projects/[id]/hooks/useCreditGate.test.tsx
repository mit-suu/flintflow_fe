import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CreditGateRequest } from "../_components/CreditGateCard";
import { useCreditGate, useSharedRequest } from "./useCreditGate";

const REQUEST = { title: "Soạn phần còn lại", lines: [], total: 1, available: 10 } as unknown as CreditGateRequest;
const setup = () =>
  renderHook(() => {
    const gate = useCreditGate();
    const { confirm } = gate;
    return { gate, ask: useSharedRequest(() => confirm(REQUEST)) };
  });

describe("useSharedRequest với thẻ credit", () => {
  it("lượt chạy và trang cùng hỏi ⇒ một thẻ, bấm Chạy thì cả hai cùng đi tiếp", async () => {
    const { result } = setup();
    let answers: Promise<boolean[]>;
    act(() => void (answers = Promise.all([result.current.ask(), result.current.ask()])));
    act(() => result.current.gate.run());
    await expect(answers!).resolves.toEqual([true, true]);
  });

  it("Huỷ ⇒ cả hai dừng; lần hỏi sau là thẻ mới", async () => {
    const { result } = setup();
    let answers: Promise<boolean[]>;
    act(() => void (answers = Promise.all([result.current.ask(), result.current.ask()])));
    act(() => result.current.gate.cancel());
    await act(async () => void (await expect(answers!).resolves.toEqual([false, false])));
    let next: Promise<boolean>;
    act(() => void (next = result.current.ask()));
    expect(result.current.gate.pending).toEqual(REQUEST);
    act(() => result.current.gate.run());
    await expect(next!).resolves.toBe(true);
  });
});
