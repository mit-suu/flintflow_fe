import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithIntl } from "@/test/intl";
import type { RunStage } from "@/types/pipeline";
import { initialRunnerState, stepRunnerReducer, type RunnerState } from "../../hooks/useStepRunner";
import { activityLines, type LoggedEvent } from "../activity-log";
import ReferenceReadingLine from "../ReferenceReadingLine";
import RunPill from "../RunPill";
import StepProgress from "../StepProgress";

const stage = (step_id: string, s: RunStage): LoggedEvent => ({ type: "stage", step_id, stage: s, label_vi: s });
const progress = (step_id: string, phase: string): LoggedEvent => ({ type: "phase_progress", step_id, phase, step_index: 1, step_total: 3, needs_user: false });
const view = (events: LoggedEvent[], running = true) => activityLines(events, running).map((l) => [l.text, l.status, l.round ?? 1]);

const INTERVIEW: LoggedEvent[] = [stage("S-1", "intake"), stage("S-1", "ask")];
const started: RunnerState = stepRunnerReducer(initialRunnerState, { type: "startPhase", phase: "S-1" });

describe("nhật ký: lượt hỏi đầu giai đoạn", () => {
  it("chưa tới bước nào ⇒ hai dòng, không tiêu đề", () => {
    expect(activityLines(INTERVIEW, true).every((l) => l.kind === "task")).toBe(true);
    expect(view(INTERVIEW).slice(0, 2)).toEqual([
      ["Đọc dữ liệu dự án", "done", 1],
      ["Chuẩn bị câu hỏi cho bạn", "running", 1],
    ]);
  });

  it("bước đầu đọc và hỏi lại ⇒ dùng lại dòng cũ, không nhãn Lần 2, không tiêu đề thừa", () => {
    const events = [...INTERVIEW, progress("S-1.1", "S-1"), stage("S-1.1", "intake"), stage("S-1.1", "ask"), stage("S-1.1", "draft")];
    expect(view(events)).toEqual([
      ["Đọc dữ liệu dự án", "done", 1],
      ["Chuẩn bị câu hỏi cho bạn", "done", 1],
      ["Soạn nội dung", "running", 1],
      ["Kiểm tra lại nội dung", "todo", 1],
    ]);
  });

  it("nhiều bước ⇒ hai dòng của lượt hỏi nằm dưới tên bước đầu tiên", () => {
    const events = [...INTERVIEW, progress("S-1.1", "S-1"), stage("S-1.1", "intake"), stage("S-1.1", "draft"), progress("S-1.2", "S-1"), stage("S-1.2", "intake")];
    const lines = activityLines(events, false);
    expect(lines.filter((l) => l.kind === "step").map((l) => l.title)).toEqual(["S-1.1", "S-1.2"]);
    expect(lines[0].kind).toBe("step");
    expect(lines.map((l) => l.text)).not.toContain("Bước tiếp theo");
  });

  it("sang giai đoạn mới mà chưa tới bước nào ⇒ dòng mới nằm dưới tên giai đoạn đó, không dưới bước vừa xong", () => {
    const lines = activityLines([progress("B-0.3", "B-0"), stage("B-0.3", "intake"), stage("B-0.3", "check"), stage("B-1", "intake"), stage("B-1", "ask")], true);
    expect(lines.map((l) => l.text).slice(0, 6)).toEqual([expect.any(String), "Đọc dữ liệu dự án", "Kiểm tra lại nội dung", "Làm rõ ý tưởng", "Đọc dữ liệu dự án", "Chuẩn bị câu hỏi cho bạn"]);
  });

  it("bước sau đang soạn ⇒ việc đã xong của bước trước vẫn ✓, bước này vẫn báo việc sắp tới", () => {
    const events = [stage("B-1.1", "intake"), stage("B-1.1", "draft"), stage("B-1.1", "check"), stage("B-1.2", "intake"), stage("B-1.2", "draft")];
    expect(view(events).filter((l) => l[0] === "Kiểm tra lại nội dung")).toEqual([
      ["Kiểm tra lại nội dung", "done", 1],
      ["Kiểm tra lại nội dung", "todo", 1],
    ]);
  });

  it("vòng màn S-5: đơn vị S-5@S03 gộp vào bước của đúng màn đó", () => {
    const lines = activityLines([stage("S-5@S03", "intake"), progress("S-5.1@S03", "S-5@S03"), stage("S-5.1@S03", "intake")], true);
    expect(lines.filter((l) => l.text === "Đọc dữ liệu dự án")).toHaveLength(1);
  });

  it("soạn lại thật vẫn là Lần 2", () => {
    const events = [stage("S-1.1", "draft"), stage("S-1.1", "check"), stage("S-1.1", "draft")];
    expect(view(events)[0]).toEqual(["Soạn lại cho chuẩn hơn", "running", 2]);
  });

  it("gõ chat khi AI đang chờ trả lời ⇒ dòng đang làm là Đọc phản hồi của bạn, kể cả khi BE báo lại giai đoạn hỏi", () => {
    const asked: LoggedEvent[] = [stage("S-1.1", "intake"), stage("S-1.1", "ask"), { type: "answer_needed", step_id: "S-1.1", questions: [] }, { type: "answer_received", step_id: "S-1.1", count: 0 }];
    for (const events of [asked, [...asked, stage("S-1.1", "ask")]]) {
      expect(view(events).filter((l) => l[1] === "running")).toEqual([["Đọc phản hồi của bạn", "running", 1]]);
    }
  });
});

describe("dòng chờ khi chưa biết bước", () => {
  it("vừa bắt đầu giai đoạn, chưa có sự kiện ⇒ khung chat nói Đọc dữ liệu dự án", () => {
    renderWithIntl(<StepProgress state={started} />);
    expect(screen.getByText("Đọc dữ liệu dự án")).toBeInTheDocument();
  });

  it("ô thu nhỏ hiện tên giai đoạn khi chưa có bước; rảnh ⇒ ẩn", () => {
    const { container, unmount } = renderWithIntl(<RunPill state={started} onOpen={() => {}} />);
    expect(container).toHaveTextContent("Phân tích");
    unmount();
    expect(renderWithIntl(<RunPill state={initialRunnerState} onOpen={() => {}} />).container.querySelector("button")).toBeNull();
  });

  it("vừa gửi trả lời ⇒ nhật ký đổi ngay sang Đọc phản hồi của bạn, không chờ BE", () => {
    const waiting = [...INTERVIEW, { type: "answer_needed" as const, step_id: "S-1", questions: [] }].reduce((s, event) => stepRunnerReducer(s, { type: "event", event }), started);
    const answered = stepRunnerReducer(waiting, { type: "answered", count: 0 });
    expect(view(answered.events).filter((l) => l[1] === "running")).toEqual([["Đọc phản hồi của bạn", "running", 1]]);
  });
});

describe("ReferenceReadingLine", () => {
  it("một tệp ⇒ tên (rút giữa, tên đủ ở tooltip, giữ cả dấu ngoặc nhọn); nhiều tệp ⇒ số đã xong; không rõ ⇒ nói chung", () => {
    const name = "Biên bản họp khảo sát yêu cầu {phòng khám} lần thứ ba.docx";
    const { unmount } = renderWithIntl(<ReferenceReadingLine reading={{ total: 1, done: 0, fileName: name }} />);
    expect(screen.getByText(/^Đọc Biên bản.*….*\.docx$/)).toBeInTheDocument();
    expect(screen.getByTitle(name)).toBeInTheDocument();
    unmount();
    const many = renderWithIntl(<ReferenceReadingLine reading={{ total: 3, done: 1, fileName: null }} />);
    expect(screen.getByText("Đọc 3 tài liệu tham khảo, đã xong 1/3")).toBeInTheDocument();
    many.unmount();
    renderWithIntl(<ReferenceReadingLine reading={{ total: null, done: 0, fileName: null }} />);
    expect(screen.getByText("Đọc tài liệu tham khảo")).toBeInTheDocument();
  });

  it("tên có dấu {} đi nguyên vào câu", () => {
    renderWithIntl(<ReferenceReadingLine reading={{ total: 1, done: 0, fileName: "mau-{v1}.docx" }} />);
    expect(screen.getByText("Đọc mau-{v1}.docx")).toBeInTheDocument();
  });
});
