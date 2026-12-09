import { renderHook, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { http, HttpResponse } from "msw";
import { mockTiming, resetMockChangeFlowState } from "@/mocks/handlers";
import { mockServer } from "@/mocks/server";
import { MOCK_PROJECT_ID, resetMockState } from "@/mocks/state";
import { useChangeTurns } from "./useChangeTurns";

const P = MOCK_PROJECT_ID;

beforeAll(() => {
  mockTiming.stepDelayMs = 0;
  mockServer.listen({ onUnhandledRequest: "error" });
});
beforeEach(() => {
  resetMockState();
  resetMockChangeFlowState();
});
afterEach(() => mockServer.resetHandlers());
afterAll(() => mockServer.close());

describe("useChangeTurns", () => {
  it("tắt ⇒ không gọi; bật ⇒ tải lượt, chi tiết lượt gọi một lần rồi nhớ", async () => {
    const off = renderHook(() => useChangeTurns(P, 1, false));
    expect(off.result.current.data).toBeNull();

    let detailCalls = 0;
    mockServer.use(
      http.get("*/projects/:projectId/change-turns", () =>
        HttpResponse.json({ data: { turns: [{ turn_id: "t3", kind: "edit", sections: [], summary: [] }], import_seed_at: null, sections_since_import: [] } }),
      ),
      http.get("*/projects/:projectId/change-turns/:turnId/changes", () => {
        detailCalls++;
        return HttpResponse.json({ data: [{ seq: 3, op: "set", path: "project.name", before: "A", value: "Renamed", at: "x" }] });
      }),
    );
    const { result } = renderHook(() => useChangeTurns(P, 2, true));
    await waitFor(() => expect(result.current.data?.turns.length).toBe(1));
    const turnId = result.current.data!.turns[0].turn_id;
    const first = result.current.loadDetail(turnId);
    expect(result.current.loadDetail(turnId)).toBe(first);
    expect(await first).toEqual([expect.objectContaining({ path: "project.name", value: "Renamed" })]);
    expect(detailCalls).toBe(1);
  });
});
