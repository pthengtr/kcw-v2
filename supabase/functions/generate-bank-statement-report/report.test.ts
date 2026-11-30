import { describe, expect, it } from "vitest";

import { attachMatchedPartyAndBills } from "./party-lookup.ts";
import {
  CHEQUE_ACCOUNT_COLUMN_ORDER,
  COLUMN_ORDER,
  cleanedBankDescription,
  columnsForAccount,
  enrichStatementRows,
  extractChequeNumber,
  extractCompanyFromNotes,
  formatBillNumbers,
  splitRefIds,
  formatInternalTransferDescription,
  formatNarumonCashSalesDescription,
  formatNarumonDirectorReimbursement,
  formatReportRemark,
  formatThaiQrPaymentDescription,
  isDocumentBillToken,
  normalizePartyDisplayName,
  resolveDescriptionColumn,
  type StatementLineRow,
} from "./report-format.ts";

function baseRow(overrides: Partial<StatementLineRow> = {}): StatementLineRow {
  return {
    account_no: "064-8-91723-6",
    bank_name: "KBANK",
    txn_date: "2026-08-01",
    value_date: null,
    description: "รับโอนเงิน",
    bank_reference: null,
    amount: 26508,
    direction: "in",
    debit: null,
    credit: 26508,
    balance_after: 1173631.99,
    raw_json: {
      รายการ: "รับโอนเงิน",
      รายละเอียด: "จาก SCB X3875 นางสาว ธัญญพัทธ์ ท++",
    },
    source_row_number: 12,
    source_file_id: null,
    match_status: "matched",
    match_reason: "ใบสำคัญรับเงิน (วันเดียวกัน)",
    match_notes:
      "จับคู่กับใบสำคัญรับเงิน RC6908-003 จำนวน 26,508.00 บาท วันที่ 01/08/2026 (วันเดียวกับใบสำคัญ) — บริษัท 168 เทรลเลอร์ทรานสปอร์ต จำกัด",
    report_remark: null,
    matched_ref_type: "rvmas",
    matched_ref_id: "RC6908-003",
    match_confidence: 0.98,
    original_filename: "stmt.xlsx",
    ...overrides,
  };
}

describe("bank statement report columns", () => {
  it("uses the simplified operator-facing column set", () => {
    expect([...COLUMN_ORDER]).toEqual([
      "#",
      "วันที่",
      "รายการ / ชื่อบริษัท",
      "ประเภท",
      "เลขที่บิล",
      "ถอนเงิน",
      "ฝากเงิน",
      "ยอดคงเหลือ",
      "หมายเหตุ",
    ]);
  });

  it("prefers matched party name over bank txn description", () => {
    const row = baseRow({
      matched_party_name: "บริษัท 168 เทรลเลอร์ทรานสปอร์ต จำกัด (สำนักงานใหญ่)",
    });
    expect(resolveDescriptionColumn(row)).toBe(
      "บริษัท 168 เทรลเลอร์ทรานสปอร์ต จำกัด",
    );
  });

  it("falls back to company extracted from match_notes", () => {
    const row = baseRow({ matched_party_name: null });
    expect(extractCompanyFromNotes(row.match_notes)).toContain(
      "168 เทรลเลอร์ทรานสปอร์ต",
    );
    expect(resolveDescriptionColumn(row)).toContain("168 เทรลเลอร์ทรานสปอร์ต");
  });

  it("falls back to bank narrative detail when unmatched", () => {
    const row = baseRow({
      match_status: "pending",
      match_reason: null,
      match_notes: null,
      matched_ref_type: null,
      matched_ref_id: null,
      matched_party_name: null,
    });
    expect(cleanedBankDescription(row)).toBe("จาก SCB X3875 นางสาว ธัญญพัทธ์ ท++");
    expect(resolveDescriptionColumn(row)).toBe(
      "จาก SCB X3875 นางสาว ธัญญพัทธ์ ท++",
    );
  });

  it("shows matched bill numbers and blanks non-document refs", () => {
    expect(formatBillNumbers(baseRow())).toBe("RC6908-003");
    expect(
      formatBillNumbers(
        baseRow({ matched_ref_id: "TR6908-020,TR6908-021" }),
      ),
    ).toBe("TR6908-020, TR6908-021");
    expect(splitRefIds("SCT0448/09-69")).toEqual(["SCT0448/09-69"]);
    expect(splitRefIds("SO69/043224,SO69/043232")).toEqual([
      "SO69/043224",
      "SO69/043232",
    ]);
    expect(
      formatBillNumbers(baseRow({ matched_ref_id: "SCT0448/09-69" })),
    ).toBe("SCT0448/09-69");
    expect(isDocumentBillToken("2026-08-06")).toBe(false);
    expect(
      formatBillNumbers(
        baseRow({
          matched_ref_type: "tar_cntar_net",
          matched_ref_id: "2026-08-06",
        }),
      ),
    ).toBe("");
    expect(
      formatBillNumbers(
        baseRow({
          matched_ref_type: "expense_pv",
          matched_ref_id: "ca9ff494-0d91-4ebe-bcf0-f7bf555d9c33",
          matched_bill_nos: "1015583",
        }),
      ),
    ).toBe("1015583");
  });

  it("uses short document-type notes and unmatched fallback", () => {
    expect(formatReportRemark(baseRow())).toBe("ใบสำคัญรับเงิน");
    expect(
      formatReportRemark(
        baseRow({ matched_ref_type: "pvmas", match_reason: "ใบสำคัญจ่าย (วันเดียวกัน)" }),
      ),
    ).toBe("ใบสำคัญจ่าย");
    expect(
      formatReportRemark(
        baseRow({
          matched_ref_type: "expense_pv",
          match_reason: "ใบสำคัญจ่าย PV (วันเดียวกัน)",
          matched_expense_has_pv: true,
        }),
      ),
    ).toBe("ใบสำคัญจ่าย");
    expect(
      formatReportRemark(
        baseRow({
          matched_ref_type: "expense_pv",
          match_reason: "ค่าใช้จ่ายบริษัท (วันเดียวกัน)",
          matched_expense_has_pv: false,
        }),
      ),
    ).toBe("ค่าใช้จ่ายบริษัท");
    expect(
      formatReportRemark(
        baseRow({
          matched_ref_type: "expense_pv",
          match_reason: "ค่าใช้จ่ายบริษัท (ใกล้วัน)",
        }),
      ),
    ).toBe("ค่าใช้จ่ายบริษัท");
    expect(
      formatReportRemark(
        baseRow({
          matched_ref_type: "tar_cntar_net",
          match_reason: "ยอดขายสุทธิ TAR (เข้าวันถัดไป)",
        }),
      ),
    ).toBe("รับชำระลูกหนี้");
    expect(
      formatReportRemark(
        baseRow({
          match_status: "pending",
          matched_ref_type: null,
          matched_ref_id: null,
          match_reason: null,
        }),
      ),
    ).toBe("ยังไม่พบรายการจับคู่");
  });

  it("labels matched TAR / 3TAR daily net sales with the sales date", () => {
    expect(
      resolveDescriptionColumn(
        baseRow({
          description: "รับโอนเงิน",
          match_status: "matched",
          match_reason: "ยอดขายสุทธิ TAR (เข้าวันถัดไป)",
          match_notes:
            "ยอดขายสุทธิรายวัน (TAR หัก CNTAR) ของวันที่ 31/07/2026 จำนวน 88,170.70 บาท",
          matched_ref_type: "tar_cntar_net",
          matched_ref_id: "2026-07-31",
          matched_party_name: null,
          credit: 88170.7,
        }),
      ),
    ).toBe("ยอดขายสุทธิรายวัน (TAR หัก CNTAR) ของวันที่ 31/07/2026");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "064-8-92039-3",
          description: "รับโอนเงิน",
          match_status: "matched",
          match_reason: "ยอดขายสุทธิ 3TAR (เข้าวันถัดไป)",
          match_notes:
            "ยอดขายสุทธิรายวัน (3TAR หัก 3CNTAR) ของวันที่ 31/07/2026 จำนวน 40,357.40 บาท",
          matched_ref_type: "tar_cntar_net",
          matched_ref_id: "2026-07-31",
          matched_party_name: null,
          credit: 40357.4,
        }),
      ),
    ).toBe("ยอดขายสุทธิรายวัน (3TAR หัก 3CNTAR) ของวันที่ 31/07/2026");
  });

  it("labels KTB marketplace settlements from detail keywords", () => {
    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "248-0-42113-9",
          bank_name: "KTB",
          description: "TR from 9825080752 Shopeepay (Thailand)C",
          match_status: "unmatched",
          match_reason: null,
          match_notes: null,
          matched_ref_type: null,
          matched_ref_id: null,
          matched_party_name: null,
          raw_json: {
            DESCRIPTION: "TR from 9825080752 Shopeepay (Thailand)C",
          },
        }),
      ),
    ).toBe("ลูกค้า Shopee");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "248-0-42113-9",
          bank_name: "KTB",
          description: "BPS/017/01/Lazada Ltd./108682",
          match_status: "manual",
          matched_party_name: null,
          raw_json: { DESCRIPTION: "BPS/017/01/Lazada Ltd./108682" },
        }),
      ),
    ).toBe("ลูกค้า Lazada");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "248-0-42113-9",
          bank_name: "KTB",
          description: "TT from TikTok Shop payout",
          match_status: "unmatched",
          matched_party_name: null,
          raw_json: { DESCRIPTION: "TT from TikTok Shop payout" },
        }),
      ),
    ).toBe("ลูกค้า TikTok");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "248-0-42113-9",
          bank_name: "KTB",
          description: "004-1521670041",
          match_status: "manual",
          match_reason: "TikTok",
          match_notes: "ยอด 23,838.16 บาท วันที่ 09/09/2026 มาจาก TikTok",
          matched_ref_type: "rvi",
          matched_ref_id: null,
          matched_party_name: null,
          raw_json: {
            DESCRIPTION: "004-1521670041",
            "TRANSACTION CODE": "IORSDT",
          },
        }),
      ),
    ).toBe("ลูกค้า TikTok");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "248-0-42113-9",
          bank_name: "KTB",
          description: "024-6993647915 Future Amount: 35070.58",
          match_status: "unmatched",
          match_reason: null,
          match_notes: null,
          matched_ref_type: null,
          matched_ref_id: null,
          matched_party_name: null,
          raw_json: {
            DESCRIPTION: "024-6993647915 Future Amount: 35070.58",
            "TRANSACTION CODE": "IORSDT",
          },
        }),
      ),
    ).toBe("ลูกค้า TikTok");

    // Other accounts keep bank narrative even if a marketplace keyword appears.
    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "064-8-91723-6",
          bank_name: "KBANK",
          description: "Shopee transfer",
          match_status: "unmatched",
          match_reason: null,
          match_notes: null,
          matched_ref_type: null,
          matched_ref_id: null,
          matched_party_name: null,
          raw_json: { รายการ: "รับโอนเงิน", รายละเอียด: "Shopee" },
        }),
      ),
    ).toBe("Shopee");
  });

  it("labels PIMAS vendor names from match_notes when lookup is missing", () => {
    expect(
      extractCompanyFromNotes(
        "จับคู่กับบิลซื้อ 9033541 บริษัท คูโบต้า ก.แสงยนต์ 5,022.00 บาท วันที่บิล 03/09/2026 ตรงยอดและคู่ค้า",
      ),
    ).toBe("บริษัท คูโบต้า ก.แสงยนต์");
    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "141-1-72355-7",
          bank_name: "KBANK",
          direction: "out",
          description: "โอนเงิน",
          match_status: "matched",
          match_reason: "บิลซื้อ PIMAS (วันเดียวกัน)",
          match_notes:
            "จับคู่กับบิลซื้อ 9033541 บริษัท คูโบต้า ก.แสงยนต์ 5,022.00 บาท วันที่บิล 03/09/2026 ตรงยอดและคู่ค้า",
          matched_ref_type: "pimas",
          matched_ref_id: "9033541",
          matched_party_name: null,
          debit: 5022,
          credit: null,
          raw_json: {
            รายการ: "โอนเงิน",
            รายละเอียด: "โอนไป SCB X7654 บริษัท คูโบต้า ก.แ++",
          },
        }),
      ),
    ).toBe("บริษัท คูโบต้า ก.แสงยนต์");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "141-1-72355-7",
          bank_name: "KBANK",
          direction: "out",
          description: "โอนเงิน",
          match_status: "matched",
          match_reason: "บิลซื้อ PIMAS (วันเดียวกัน)",
          match_notes:
            "จับคู่กับบิลซื้อ SCT0448/09-69 หจก.ซีลเซ็นเตอร์ จำนวน 290.33 บาท วันที่ 02/09/2026 ตรงยอดและชื่อคู่ค้า",
          matched_ref_type: "pimas",
          matched_ref_id: "SCT0448/09-69",
          matched_party_name: null,
          debit: 290.33,
          credit: null,
          raw_json: {
            รายการ: "โอนเงิน",
            รายละเอียด: "โอนไป X3992 หจก. ซีลเซ็นเตอ++",
          },
        }),
      ),
    ).toBe("หจก.ซีลเซ็นเตอร์");

    const [fromMaster] = enrichStatementRows([
      baseRow({
        account_no: "141-1-72355-7",
        bank_name: "KBANK",
        direction: "out",
        description: "โอนเงิน",
        match_status: "matched",
        match_reason: "บิลซื้อ PIMAS (วันเดียวกัน)",
        match_notes:
          "จับคู่กับบิลซื้อ SCT0448/09-69 หจก.ซีลเซ็นเตอร์ จำนวน 290.33 บาท วันที่ 02/09/2026 ตรงยอดและชื่อคู่ค้า",
        matched_ref_type: "pimas",
        matched_ref_id: "SCT0448/09-69",
        matched_party_name: "ห้างหุ้นส่วนจำกัด ซีลเซ็นเตอร์ (สำนักงานใหญ่)",
        debit: 290.33,
        credit: null,
        raw_json: { รายการ: "โอนเงิน" },
      }),
    ]);
    expect(fromMaster["รายการ / ชื่อบริษัท"]).toBe(
      "ห้างหุ้นส่วนจำกัด ซีลเซ็นเตอร์",
    );
    expect(fromMaster["เลขที่บิล"]).toBe("SCT0448/09-69");
  });

  it("looks up PIMAS names for slash bill numbers instead of leaving โอนเงิน", async () => {
    const seen: string[][] = [];
    const query = {
      in(column: string, keys: string[]) {
        if (column === "BILLNO") seen.push(keys);
        const hits =
          column === "BILLNO"
            ? [
                {
                  BILLNO: "SCT0448/09-69",
                  ACCTNAME: "ห้างหุ้นส่วนจำกัด ซีลเซ็นเตอร์ (สำนักงานใหญ่)",
                },
              ].filter((row) => keys.includes(row.BILLNO))
            : [];
        return Promise.resolve({ data: hits, error: null });
      },
    };
    const admin = {
      schema: () => ({
        from: () => ({
          select: () => query,
        }),
      }),
      from: () => ({
        select: () => ({
          in: () => Promise.resolve({ data: [], error: null }),
        }),
      }),
    };

    const [row] = await attachMatchedPartyAndBills(admin, [
      baseRow({
        account_no: "141-1-72355-7",
        description: "โอนเงิน",
        match_status: "matched",
        match_reason: "บิลซื้อ PIMAS (วันเดียวกัน)",
        matched_ref_type: "pimas",
        matched_ref_id: "SCT0448/09-69",
        debit: 290.33,
        raw_json: { รายการ: "โอนเงิน" },
      }),
    ]);
    expect(seen.some((keys) => keys.includes("SCT0448/09-69"))).toBe(true);
    expect(seen.some((keys) => keys.includes("SCT0448"))).toBe(false);
    const [enriched] = enrichStatementRows([row]);
    expect(enriched["รายการ / ชื่อบริษัท"]).toBe(
      "ห้างหุ้นส่วนจำกัด ซีลเซ็นเตอร์",
    );
    expect(enriched["เลขที่บิล"]).toBe("SCT0448/09-69");
  });

  it("labels a 4759 Narumon reimbursement from the shop and expense item", async () => {
    const receiptId = "3a2d2c59-9eb5-41e8-81c5-8038cb9f41db";
    const admin = {
      schema: () => ({
        from: () => ({
          select: () => ({
            in: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      }),
      from: (table: string) => ({
        select: () => ({
          in: () => {
            if (table === "expense_receipt") {
              return Promise.resolve({
                data: [
                  {
                    receipt_uuid: receiptId,
                    receipt_number: "IV0000090086",
                    pv_number: null,
                    voucher_description: "เติมน้ำมันรถส่งของ ผฉ.1929 ระยอง",
                    party: {
                      party_name: "สหกรณ์นิคมชุมเเสงจันทร์ จำกัด (สำนักงานใหญ่)",
                    },
                    payment_method: {
                      payment_description: "คืนเงินสำรองจ่ายกรรมการ",
                    },
                  },
                ],
                error: null,
              });
            }
            if (table === "expense_entry") {
              return Promise.resolve({
                data: [
                  {
                    receipt_uuid: receiptId,
                    expense_item: { item_name: "ค่าน้ำมัน" },
                  },
                ],
                error: null,
              });
            }
            return Promise.resolve({ data: [], error: null });
          },
        }),
      }),
    };

    const [row] = await attachMatchedPartyAndBills(admin, [
      baseRow({
        account_no: "233-1-18475-9",
        direction: "out",
        debit: 1000,
        credit: null,
        description: "โอนเงิน",
        match_status: "matched",
        match_reason: "ใบสำคัญจ่าย PV (วันเดียวกัน)",
        match_notes: "พบใบสำคัญจ่าย IV0000090086 สุทธิ 1,000.00 บาท",
        matched_ref_type: "expense_pv",
        matched_ref_id: receiptId,
        matched_party_name: null,
        raw_json: {
          รายการ: "โอนเงิน",
          รายละเอียด: "โอนไป KTB X2446 น.ส.นฤมล วิทยผโลท++",
        },
      }),
    ]);

    expect(row.matched_expense_label).toBe(
      "สหกรณ์นิคมชุมเเสงจันทร์ จำกัด ค่าน้ำมัน",
    );
    expect(row.matched_expense_has_pv).toBe(false);
    expect(formatReportRemark(row)).toBe("ค่าใช้จ่ายบริษัท");
    expect(resolveDescriptionColumn(row)).toBe(
      "คืนเงินสำรองจ่ายนฤมล / สหกรณ์นิคมชุมเเสงจันทร์ จำกัด ค่าน้ำมัน",
    );
  });

  it("resolves legacy expense_pv receipt_number refs for no-PV report labels", async () => {
    const receiptId = "e8598b61-65db-45c5-a3b3-b5f62df15045";
    const admin = {
      schema: () => ({
        from: () => ({
          select: () => ({
            in: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      }),
      from: (table: string) => ({
        select: () => ({
          in: () => {
            if (table === "expense_receipt") {
              return Promise.resolve({
                data: [
                  {
                    receipt_uuid: receiptId,
                    receipt_number: "100512",
                    pv_number: null,
                    voucher_description: "เติมน้ำมันรถส่งของ กษ.8118 ระยอง",
                    party: { party_name: "บริษัท ปตท.น้ำมันและการค้าปลีก จำกัด" },
                    payment_method: {
                      payment_description: "คืนเงินสำรองจ่ายกรรมการ",
                    },
                  },
                ],
                error: null,
              });
            }
            return Promise.resolve({ data: [], error: null });
          },
        }),
      }),
    };

    const [row] = await attachMatchedPartyAndBills(admin, [
      baseRow({
        match_status: "matched",
        match_reason: "ใบสำคัญจ่าย PV (ตรงยอด)",
        matched_ref_type: "expense_pv",
        matched_ref_id: "100512",
      }),
    ]);

    expect(row.matched_expense_has_pv).toBe(false);
    expect(row.matched_bill_nos).toBe("100512");
    expect(formatReportRemark(row)).toBe("ค่าใช้จ่ายบริษัท");
  });

  it("enriches the example RC6908-003 row into the simplified layout", () => {
    const [enriched] = enrichStatementRows([
      baseRow({
        matched_party_name: "บริษัท 168 เทรลเลอร์ทรานสปอร์ต จำกัด",
      }),
    ]);
    expect(enriched["รายการ / ชื่อบริษัท"]).toBe(
      "บริษัท 168 เทรลเลอร์ทรานสปอร์ต จำกัด",
    );
    expect(enriched["ประเภท"]).toBe("ใบสำคัญรับเงิน");
    expect(enriched["เลขที่บิล"]).toBe("RC6908-003");
    expect(enriched["ถอนเงิน"]).toBeNull();
    expect(enriched["ฝากเงิน"]).toBe(26508);
    expect(enriched["ยอดคงเหลือ"]).toBe(1173631.99);
    expect(enriched["หมายเหตุ"]).toBe("");
    expect(enriched._match_status).toBe("matched");
    expect(enriched.วันที่).toBeInstanceOf(Date);
  });

  it("fills Excel หมายเหตุ from report_remark", () => {
    const [enriched] = enrichStatementRows([
      baseRow({ report_remark: "  รับชำระตามใบแจ้งหนี้  " }),
    ]);
    expect(enriched["หมายเหตุ"]).toBe("รับชำระตามใบแจ้งหนี้");
    expect(enriched["ประเภท"]).toBe("ใบสำคัญรับเงิน");
  });

  it("normalizes HQ suffix on party names", () => {
    expect(
      normalizePartyDisplayName(
        "บริษัท ไทยไม้ซุง จำกัด  (สำนักงานใหญ่)",
      ),
    ).toBe("บริษัท ไทยไม้ซุง จำกัด");
    expect(
      normalizePartyDisplayName(
        "บริษัท คูโบต้า ก.แสงยนต์ ลูกแก-กาญจนบุรี จำกัด (สนญ.)",
      ),
    ).toBe("บริษัท คูโบต้า ก.แสงยนต์ ลูกแก-กาญจนบุรี จำกัด");
  });

  it("adds เลขที่เช็ค only on the KTB 248-6-00618-4 sheet", () => {
    expect([...COLUMN_ORDER]).not.toContain("เลขที่เช็ค");
    expect([...CHEQUE_ACCOUNT_COLUMN_ORDER]).toEqual([
      "#",
      "วันที่",
      "รายการ / ชื่อบริษัท",
      "ประเภท",
      "เลขที่บิล",
      "เลขที่เช็ค",
      "ถอนเงิน",
      "ฝากเงิน",
      "ยอดคงเหลือ",
      "หมายเหตุ",
    ]);
    expect(columnsForAccount("KTB", "248-6-00618-4")).toBe(
      CHEQUE_ACCOUNT_COLUMN_ORDER,
    );
    expect(columnsForAccount("KTB", "248-0-42113-9")).toBe(COLUMN_ORDER);
    expect(columnsForAccount("KBANK", "064-8-91723-6")).toBe(COLUMN_ORDER);
  });

  it("extracts only the cheque number from KTB 6184 CHEQUE NO. / bank_reference", () => {
    const chequeRow = baseRow({
      account_no: "248-6-00618-4",
      bank_name: "KTB",
      direction: "out",
      debit: 91153,
      credit: null,
      description: "SBK:11 SBR:642 ICAS INCL R1",
      bank_reference: "10127932",
      matched_ref_type: "pimas",
      matched_ref_id: "D-O-260700015",
      matched_party_name: "บจก.ศรีสยามกลการ",
      raw_json: {
        DESCRIPTION: "SBK:11 SBR:642 ICAS INCL R1",
        "CHEQUE NO.": "10127932",
        "TRANSACTION CODE": "CBCA",
      },
    });
    expect(extractChequeNumber(chequeRow)).toBe("10127932");
    expect(enrichStatementRows([chequeRow])[0]["เลขที่เช็ค"]).toBe("10127932");

    const transferIn = baseRow({
      account_no: "248-6-00618-4",
      bank_name: "KTB",
      description: "TR fr 2480421139 KIATCHAI AUTO PART 2007",
      bank_reference: null,
      matched_ref_type: "internal_transfer",
      matched_ref_id: "248-0-42113-9",
      matched_party_name: null,
      raw_json: {
        DESCRIPTION: "TR fr 2480421139 KIATCHAI AUTO PART 2007",
        "CHEQUE NO.": "",
      },
    });
    expect(extractChequeNumber(transferIn)).toBe("");

    expect(
      extractChequeNumber(
        baseRow({
          account_no: "064-8-91723-6",
          bank_name: "KBANK",
          bank_reference: "10127932",
          raw_json: { "CHEQUE NO.": "10127932" },
        }),
      ),
    ).toBe("");
  });

  it("keeps Thai QR Payment as the item name without company or payer suffix", () => {
    const row = baseRow({
      description: "รับเงินจากการขายด้วย Thai QR Payment",
      match_status: "matched",
      match_reason: "ยอดเหลือ TR ผ่าน Thai QR",
      match_notes:
        "ยอดเหลือจากบิลโอน TR ที่ยังไม่ถูกโอนแยก (TR6909-004) รวม 8,358.34 บาท เข้าผ่าน Thai QR",
      matched_ref_type: "tr_remainder",
      matched_ref_id: "TR6909-004",
      matched_party_name: "บริษัท ลูกค้า จำกัด",
      raw_json: {
        รายการ: "รับเงินจากการขายด้วย Thai QR Payment",
        รายละเอียด: "จาก KB000002091234 เกียรติชัยอะไหล่ยนต์ 2007",
        ช่องทาง: "EDC/K SHOP/MYQR",
      },
    });
    expect(formatThaiQrPaymentDescription(row)).toBe(
      "รับเงินจากการขายด้วย Thai QR Payment",
    );
    expect(resolveDescriptionColumn(row)).toBe(
      "รับเงินจากการขายด้วย Thai QR Payment",
    );
  });

  it("labels Narumon cash deposits matched to TR / 3TR with bill date", () => {
    expect(
      formatNarumonCashSalesDescription(
        baseRow({
          description: "รับโอนเงิน",
          match_reason: "เงินสดหน้าร้าน (บิลโอน TR)",
          match_notes:
            "เงินสดหน้าร้านจาก X2446 วันที่ 31/08/2026 จำนวน 1,285.00 บาท ตรงกับ TR6908-062 วันที่บิล 30/08/2026 แบบ T+1",
          matched_ref_type: "tr_bill",
          matched_ref_id: "TR6908-062",
          matched_party_name: "ลูกค้าเงินสด",
          matched_bill_date: "2026-08-30",
          raw_json: {
            รายการ: "รับโอนเงิน",
            รายละเอียด: "จาก KTB X2446 NARUMON WITHAYAPAL++",
          },
        }),
      ),
    ).toBe("ขายเงินสด TR 30/08/2026");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "064-8-92039-3",
          description: "รับโอนเงิน",
          match_reason: "บิลโอน 3TR (ใบเดียว)",
          match_notes:
            "รับโอน 650.00 บาท วันที่ 27/08/2026 ตรงกับ 3TR6908-014 วันที่ 26/08/2026 (T+1)",
          matched_ref_type: "tr_bill",
          matched_ref_id: "3TR6908-014",
          matched_party_name: "ลูกค้าเงินสด",
          raw_json: {
            รายการ: "รับโอนเงิน",
            รายละเอียด: "จาก KTB X2446 นฤมล วิทยผโลทัย / Narumon Withayapalothai",
          },
        }),
      ),
    ).toBe("ขายเงินสด 3TR 26/08/2026");

    expect(
      formatNarumonDirectorReimbursement(
        baseRow({
          account_no: "233-1-18475-9",
          direction: "out",
          debit: 1000,
          credit: null,
          description: "โอนเงิน",
          match_reason: "ใบสำคัญจ่าย PV (วันเดียวกัน)",
          match_notes:
            "จับคู่กับใบสำคัญจ่าย IV0000090086 (เติมน้ำมันรถส่งของ) จำนวน 1,000.00 บาท ผ่าน คืนเงินสำรองจ่ายกรรมการ",
          matched_ref_type: "expense_pv",
          matched_ref_id: "3a2d2c59-9eb5-41e8-81c5-8038cb9f41db",
          matched_party_name: "สหกรณ์นิคมชุมเเสงจันทร์ จำกัด (สำนักงานใหญ่)",
          matched_payment_description: "คืนเงินสำรองจ่ายกรรมการ",
          matched_expense_label: "สหกรณ์นิคมชุมเเสงจันทร์ จำกัด ค่าน้ำมัน",
          raw_json: {
            รายการ: "โอนเงิน",
            รายละเอียด: "โอนไป KTB X2446 น.ส.นฤมล วิทยผโลท++",
          },
        }),
      ),
    ).toBe("คืนเงินสำรองจ่ายนฤมล / สหกรณ์นิคมชุมเเสงจันทร์ จำกัด ค่าน้ำมัน");
    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "233-1-18475-9",
          direction: "out",
          debit: 1000,
          credit: null,
          description: "โอนเงิน",
          match_reason: "ใบสำคัญจ่าย PV (วันเดียวกัน)",
          match_notes:
            "จับคู่กับใบสำคัญจ่าย IV0000090086 (เติมน้ำมันรถส่งของ) จำนวน 1,000.00 บาท ผ่าน คืนเงินสำรองจ่ายกรรมการ",
          matched_ref_type: "expense_pv",
          matched_ref_id: "3a2d2c59-9eb5-41e8-81c5-8038cb9f41db",
          matched_party_name: "สหกรณ์นิคมชุมเเสงจันทร์ จำกัด (สำนักงานใหญ่)",
          matched_payment_description: "คืนเงินสำรองจ่ายกรรมการ",
          matched_expense_label: "สหกรณ์นิคมชุมเเสงจันทร์ จำกัด ค่าน้ำมัน",
          raw_json: {
            รายการ: "โอนเงิน",
            รายละเอียด: "โอนไป KTB X2446 น.ส.นฤมล วิทยผโลท++",
          },
        }),
      ),
    ).toBe("คืนเงินสำรองจ่ายนฤมล / สหกรณ์นิคมชุมเเสงจันทร์ จำกัด ค่าน้ำมัน");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "233-1-18475-9",
          direction: "out",
          debit: 19000,
          credit: null,
          description: "โอนเงิน",
          match_reason: "ใบสำคัญจ่าย PV (วันเดียวกัน)",
          match_notes:
            "จับคู่กับใบสำคัญจ่าย ** (ค่าเช่าสำนักงาน สาขา) ผ่าน กสิกร xxxxxx4759",
          matched_ref_type: "expense_pv",
          matched_party_name: "นางสาวนฤมล วิทยผโลทัย",
          matched_payment_description: "กสิกร xxxxxx4759",
          raw_json: {
            รายการ: "โอนเงิน",
            รายละเอียด: "โอนไป KTB X8822 น.ส.นฤมล วิทยผโลท++",
          },
        }),
      ),
    ).toBe("นางสาวนฤมล วิทยผโลทัย");

    // TAR net from Narumon keeps the daily-net sales label, not ขายเงินสด.
    expect(
      resolveDescriptionColumn(
        baseRow({
          description: "รับโอนเงิน",
          match_reason: "ยอดขายสุทธิ TAR (เข้าวันถัดไป)",
          match_notes:
            "ยอดขายสุทธิรายวัน (TAR หัก CNTAR) ของวันที่ 04/09/2026 จำนวน 138,208.20 บาท",
          matched_ref_type: "tar_cntar_net",
          matched_ref_id: "2026-09-04",
          matched_party_name: null,
          raw_json: {
            รายการ: "รับโอนเงิน",
            รายละเอียด: "จาก KTB X2446 NARUMON WITHAYAPAL++",
          },
        }),
      ),
    ).toBe("ยอดขายสุทธิรายวัน (TAR หัก CNTAR) ของวันที่ 04/09/2026");
  });

  it("labels internal company-account sweeps as โอนไป / รับโอน with bank code", () => {
    expect(
      formatInternalTransferDescription(
        baseRow({
          account_no: "248-0-42113-9",
          bank_name: "KTB",
          direction: "out",
          description: "TR to 2486006184 KIATCHAI AUTO PART 2007",
          matched_ref_type: "internal_transfer",
          matched_ref_id: "248-6-00618-4",
          matched_party_name: "บริษัท เกียรติชัยอะไหล่ยนต์ 2007 จำกัด",
          raw_json: {
            DESCRIPTION: "TR to 2486006184 KIATCHAI AUTO PART 2007",
          },
        }),
      ),
    ).toBe("โอนไป KTB 2486006184");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "248-6-00618-4",
          bank_name: "KTB",
          direction: "in",
          description: "TR fr 2480421139 KIATCHAI AUTO PART 2007",
          match_reason: "โอนภายใน",
          matched_ref_type: "internal_transfer",
          matched_ref_id: "248-0-42113-9",
          matched_party_name: null,
          raw_json: {
            DESCRIPTION: "TR fr 2480421139 KIATCHAI AUTO PART 2007",
          },
        }),
      ),
    ).toBe("รับโอน KTB 2480421139");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "064-8-91723-6",
          bank_name: "KBANK",
          direction: "out",
          description: "โอนเงิน",
          match_reason: "โอนภายใน",
          matched_ref_type: "internal_transfer",
          matched_ref_id: "141-1-72355-7",
          matched_party_name: null,
          raw_json: {
            รายการ: "โอนเงิน",
            รายละเอียด: "โอนไป X3557 บจก. เกียรติชัยอะไ++",
          },
        }),
      ),
    ).toBe("โอนไป KBANK 1411723557");

    expect(
      resolveDescriptionColumn(
        baseRow({
          account_no: "248-6-00618-4",
          bank_name: "KTB",
          direction: "in",
          description: "004-0648920393",
          match_reason: "โอนภายใน",
          matched_ref_type: "internal_transfer",
          matched_ref_id: "064-8-92039-3",
          matched_party_name: null,
          raw_json: { DESCRIPTION: "004-0648920393" },
        }),
      ),
    ).toBe("รับโอน KBANK 0648920393");
  });
});
