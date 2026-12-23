import { describe, expect, it } from "vitest";

import {
  describeUploadFailure,
  uploadAlertsStillOpen,
  uploadStatusLabel,
} from "@/lib/online-statements/upload-status";

describe("online statement upload status", () => {
  it("labels the queue states in Thai", () => {
    expect(uploadStatusLabel("pending")).toBe("รอเครื่อง HQ");
    expect(uploadStatusLabel("applied")).toBe("เข้ารายงานแล้ว");
    expect(uploadStatusLabel("rejected")).toBe("ไม่เข้ารายงาน");
  });

  it("translates the worker temp-file rejection", () => {
    expect(
      describeUploadFailure(
        "openpyxl does not support .upload file format, please check you can open it with Excel first. Supported formats are: .xlsx,.xlsm,.xltx,.xltm"
      )
    ).toBe("รับไฟล์แล้ว แต่เครื่อง HQ เปิดไฟล์ไม่สำเร็จ จึงยังไม่ขึ้นในรายงาน");
    expect(describeUploadFailure("[<class 'decimal.ConversionSyntax'>]")).toBe(
      "รับไฟล์แล้ว แต่เครื่อง HQ อ่านยอดในไฟล์ TikTok ไม่สำเร็จ จึงยังไม่ขึ้นในรายงาน"
    );
    expect(describeUploadFailure("ไฟล์ไม่ใช่ Lazada Transaction Overview")).toBe(
      "ไฟล์ไม่ใช่ Lazada Transaction Overview"
    );
    expect(describeUploadFailure(null)).toBeNull();
  });

  it("hides a failed upload after a later copy of the same file entered the report", () => {
    const failed = {
      format: "tiktok",
      shop: "ICE",
      original_filename: "ICE_week_07-13_ยอด_56075.xlsx",
      status: "rejected",
      created_at: "2026-12-18T05:42:02.263Z",
    };
    const applied = {
      ...failed,
      status: "applied",
      created_at: "2026-12-21T09:56:15.884Z",
    };
    const otherFailure = {
      format: "lazada",
      shop: "LAZ1",
      original_filename: "LAZ1_week_07-13.xlsx",
      status: "rejected",
      created_at: "2026-12-18T06:00:00.000Z",
    };

    expect(uploadAlertsStillOpen([applied, failed, otherFailure])).toEqual([otherFailure]);
    expect(
      uploadAlertsStillOpen(
        [
          {
            ...failed,
            created_at: "2026-12-22T01:00:00.000Z",
          },
        ],
        [applied]
      )
    ).toHaveLength(1);
  });
});
