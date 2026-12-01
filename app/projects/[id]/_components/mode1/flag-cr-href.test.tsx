import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { Flag } from "@/types/spine";
import { useFlagCrHref } from "./flag-cr-href";

const flag = { id: "F1", level: "red", rule_id: "vague_wording", section_id: null, target_id: "FR-1", message: 'Yêu cầu chức năng "Tìm kiếm" dùng từ chưa rõ nghĩa', resolved_at: null } as unknown as Flag;

function Probe() {
  const href = useFlagCrHref("p1");
  return <a href={href(flag)}>link</a>;
}

describe("useFlagCrHref (FLF-507)", () => {
  it("mở khung chat với câu yêu cầu từ cờ và nguồn gap report điền sẵn", () => {
    renderWithIntl(<Probe />);
    const url = new URL(screen.getByRole("link").getAttribute("href")!, "http://x");
    expect(url.pathname).toBe("/projects/p1");
    expect(url.searchParams.get("crdraft")).toBe("1");
    expect(url.searchParams.get("source")).toBe("gap_report");
    expect(url.searchParams.get("text")).toContain("Tìm kiếm");
  });
});
