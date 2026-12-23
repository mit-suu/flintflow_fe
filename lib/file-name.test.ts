import { describe, expect, it } from "vitest";
import { shortenFileName } from "./file-name";

describe("shortenFileName", () => {
  it("tên ngắn giữ nguyên", () => {
    expect(shortenFileName("Biên bản họp.docx")).toBe("Biên bản họp.docx");
  });

  it("tên dài rút ở giữa, còn đuôi tệp và phần cuối tên", () => {
    const short = shortenFileName("Bien-ban-hop-khao-sat-yeu-cau-phong-kham-lan-3.docx", 24);
    expect(short).toBe("Bien-ban-hop-…lan-3.docx");
    expect(Array.from(short)).toHaveLength(24);
  });

  it("dấu tiếng Việt tách rời (macOS) không bị cắt rời khỏi chữ", () => {
    const name = "Biên bản họp khảo sát yêu cầu phòng khám lần thứ ba.docx";
    expect(shortenFileName(name.normalize("NFD"))).toBe(shortenFileName(name));
    expect(shortenFileName(name)).toMatch(/^Biên bản họp.*….*\.docx$/);
  });

  it("nhiều dấu chấm: chỉ giữ đuôi cuối; không đuôi: vẫn giữ cuối tên", () => {
    expect(shortenFileName("bao.cao.khao.sat.nguoi.dung.v1.2.final.pdf", 20)).toMatch(/…final\.pdf$/);
    expect(shortenFileName("ghi chu cuoc hop voi khach hang ngay 12 thang 3", 20)).toMatch(/…ang 3$/);
  });

  it("dấu chấm giữa câu không bị coi là đuôi tệp", () => {
    expect(Array.from(shortenFileName("Họp. Nội dung trao đổi với khách hàng về phạm vi", 20))).toHaveLength(20);
  });
});
