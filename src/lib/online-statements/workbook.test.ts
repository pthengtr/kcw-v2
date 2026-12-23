import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

import { normalizeTiktokWorkbook, validateOnlineWorkbook } from "@/lib/online-statements/workbook";

function book(sheets: Record<string, unknown[][]>): Uint8Array {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Uint8Array;
}

describe("online statement workbook format", () => {
  it("accepts a Lazada transaction overview and rejects another sheet", () => {
    const good = book({
      "Transaction Overview": [
        ["Amount", "Statement", "Paid Status", "Order No.", "Fee Name", "Transaction Type"],
        [10, "20 Sep 2026 - 20 Sep 2026", "paid", "1118594800859773", "Item Price Credit", "Orders-Sales"],
      ],
    });
    expect(validateOnlineWorkbook(good, "lazada")).toEqual({ ok: true, rowCount: 1 });

    const bad = book({ Sheet1: [["hello"]] });
    expect(validateOnlineWorkbook(bad, "lazada").ok).toBe(false);
  });

  it("accepts a Shopee transaction report and rejects a file without the header", () => {
    const good = book({
      "Transaction Report": [
        ["รายงาน"],
        ["วันที่", "ประเภทการทำธุรกรรม", "คำอธิบาย", "รหัสคำสั่งซื้อ", "รูปแบบธุรกรรม", "จำนวนเงิน", "สถานะ", "ยอด"],
        ["2026-09-15 01:45:10", "การถอนเงิน", "การถอนเงินอัตโนมัติ", "-", "เงินออก", -10, "ทำรายการสำเร็จ", 0],
      ],
    });
    expect(validateOnlineWorkbook(good, "shopee")).toEqual({ ok: true, rowCount: 1 });

    const bad = book({
      "Transaction Report": [["วันที่", "อย่างอื่น"]],
    });
    expect(validateOnlineWorkbook(bad, "shopee").ok).toBe(false);
  });

  it("accepts a Shopee income report that includes fee columns", () => {
    const good = book({
      Income: [
        ["ชื่อผู้ใช้ (ผู้ขาย)", "จาก", "ถึง"],
        ["kc.industry", "2026-09-14", "2026-09-25"],
        [
          "ลำดับที่",
          "หมายเลขคำสั่งซื้อ",
          "สินค้าราคาปกติ",
          "ค่าคอมมิชชั่น",
          "จำนวนเงินทั้งหมดที่โอนแล้ว (฿)",
        ],
        [1, "260911R83ACM85", 1350, -219, 1131],
      ],
    });
    expect(validateOnlineWorkbook(good, "shopee")).toEqual({ ok: true, rowCount: 1 });
  });

  it("accepts a TikTok order plus withdrawal workbook and rejects one missing the withdrawal sheet", () => {
    const good = book({
      รายละเอียดคำสั่งซื้อ: [
        ["หมายเลขคำสั่งซื้อ/การปรับ", "ประเภทธุรกรรม"],
        ["585982682407208429", "คำสั่งซื้อ"],
      ],
      บันทึกการถอน: [
        ["ประเภทธุรกรรม", "ID อ้างอิง", "จำนวน", "สถานะ"],
        ["Withdrawal", "3701", -80, "Transferred"],
      ],
    });
    expect(validateOnlineWorkbook(good, "tiktok")).toEqual({ ok: true, rowCount: 2 });

    const bad = book({
      รายละเอียดคำสั่งซื้อ: [
        ["หมายเลขคำสั่งซื้อ/การปรับ"],
        ["585982682407208429"],
      ],
    });
    expect(validateOnlineWorkbook(bad, "tiktok").ok).toBe(false);
  });

  it("accepts Thai TikTok withdrawal labels and rewrites them for the HQ reader", () => {
    const thai = book({
      รายละเอียดคำสั่งซื้อ: [
        ["หมายเลขคำสั่งซื้อ/การปรับ", "ประเภทธุรกรรม", "ยอดการชำระเงินทั้งหมด"],
        ["587822470512084366", "คำสั่งซื้อ", "0"],
        ["587717549026870738", "คำสั่งซื้อ", "301.6"],
      ],
      บันทึกการถอน: [
        ["ประเภทธุรกรรม", "ID อ้างอิง", "จำนวน", "สถานะ", "บัญชีธนาคาร"],
        ["การชำระเงินตามคำสั่งซื้อ", "3870677040927246058", "8296.62", "ชำระเงินแล้ว", "/"],
        ["จำนวนเงินที่ชำระ", "3862762139287848682", "-49428.18", "โอนสำเร็จแล้ว", "********1139"],
      ],
    });
    expect(validateOnlineWorkbook(thai, "tiktok")).toEqual({ ok: true, rowCount: 3 });

    const normalized = normalizeTiktokWorkbook(thai);
    const wb = XLSX.read(normalized, { type: "array" });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets["บันทึกการถอน"], {
      header: 1,
      defval: null,
      raw: true,
    }) as unknown[][];
    expect(rows[1]?.[0]).toBe("Earnings");
    expect(rows[1]?.[3]).toBe("Transferred");
    expect(rows[2]?.[0]).toBe("Withdrawal");
    expect(rows[2]?.[2]).toBe("-49428.18");
    expect(rows[2]?.[3]).toBe("Transferred");
    expect(validateOnlineWorkbook(normalized, "tiktok")).toEqual({ ok: true, rowCount: 3 });
    expect(normalizeTiktokWorkbook(normalized)).toBe(normalized);
  });
});
