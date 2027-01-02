import type { SupabaseClient } from "@supabase/supabase-js";
import ExcelJS from "exceljs";
import { describe, expect, it, vi } from "vitest";

import {
  loadPurchaseTaxIds,
  matchPimasBill,
  parseBranch,
  resolvePurchaseTaxId,
  snapshotTaxId,
  toPimasTaxBill,
  type CreditorRegistry,
} from "./purchase-tax-id";
import type { VatRegisterRow } from "./register";
import { vatRegisterWorkbookFiles } from "./register-excel";
import { writeVatWorkbook } from "./register-workbook";

const SMY = "0105528034221";
const CMT = "0205498000047";
const NAME = "บริษัท ทดสอบ จำกัด (สำนักงานใหญ่)";

const raw = (over: Record<string, unknown> = {}) => ({
  BILLNO: "OV1", BILLDATE: "2026-12-05 00:00:00", BOOKNO: "1", ACCTNO: "7SMY", ACCTNAME: NAME,
  BEFORETAX: "100.0", TAX: "7.0", AFTERTAX: "107.0", PO: "PO1", REMARKS: "KBN691201320 05/12/69",
  CANCELED: "N", ...over,
});
const bill = (over: Record<string, unknown> = {}) => toPimasTaxBill(raw(over));
const registry = (over: Partial<CreditorRegistry> = {}): CreditorRegistry => ({
  apmasName: NAME, apmasTaxId: SMY, partyName: NAME, partyTaxIds: [SMY], ...over,
});
const row = (over: Partial<VatRegisterRow> = {}): VatRegisterRow => ({
  line_key: "k1", report_month: "2026-12-01", branch: "HQ", side: "purchase", sheet: "เครดิต",
  source: "parts9", source_ref: null, bill_date: "2026-12-05", bill_no: "OV1", display_bill_no: "OV1",
  party_name: NAME, party_code: null, tax_id: null, before_vat: 100, vat: 7, after_vat: 107,
  detail: null, remark: "PO1", paid_status: "unpaid", paid_on: null, paid_from_reminder: false,
  note: null, invoice_count: 0, receipt_count: 0, accounting_unused: false, full_invoice_docno: null,
  ...over,
});

function client(tables: Record<string, unknown[]>, error: unknown = null) {
  const from = (table: string) => {
    let history = false;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "in", "eq", "gte", "lt", "not", "order"]) q[m] = () => q;
    q.or = () => ((history = true), q);
    q.like = q.or;
    q.range = async () => ({ data: history ? [] : (tables[table] ?? []), error });
    return q;
  };
  return { from, schema: () => ({ from }) } as unknown as SupabaseClient;
}

describe("purchase tax id", () => {
  it("reads the document snapshot", () => {
    expect(snapshotTaxId(`18/11/69##${CMT}`)).toBe(CMT);
    expect(snapshotTaxId(`KBN691200001##${CMT}`)).toBe(CMT);
    expect(snapshotTaxId(`##${CMT}|CX183.76`)).toBe(CMT);
    expect(snapshotTaxId("KCCN6906-007 28/06/69")).toBe("");
    expect(parseBranch("บจก. ก (สนญ.)")).toBe("00000");
    expect(parseBranch("บจก. ก (สาขา 1)")).toBe("00001");
  });

  it("keeps the snapshot over the current registry", () => {
    const r = resolvePurchaseTaxId({ bill: bill({ REMARKS: `##${CMT}` }), registry: registry() });
    expect(r).toEqual({ taxId: CMT, status: null, note: null });
    expect(resolvePurchaseTaxId({ bill: bill(), registry: registry(), sourceTaxId: CMT }).taxId).toBe(CMT);
  });

  it("falls back to the registry", () => {
    expect(resolvePurchaseTaxId({ bill: bill(), registry: registry() })).toMatchObject({ taxId: SMY, status: "registry" });
    expect(resolvePurchaseTaxId({ bill: bill(), registry: registry({ partyTaxIds: [] }) }).taxId).toBe(SMY);
    expect(resolvePurchaseTaxId({ bill: bill(), registry: registry({ apmasTaxId: "" }) }).taxId).toBe(SMY);
  });

  it("leaves uncertain ids blank", () => {
    const status = (over: Partial<Parameters<typeof resolvePurchaseTaxId>[0]>) => {
      const r = resolvePurchaseTaxId({ bill: bill(), registry: registry(), ...over });
      expect(r.taxId).toBeNull();
      return r.status;
    };
    expect(status({ registry: undefined })).toBe("missing");
    expect(status({ registry: registry({ apmasTaxId: "", partyTaxIds: [] }) })).toBe("missing");
    expect(status({ registry: registry({ apmasTaxId: CMT }) })).toBe("conflict");
    expect(status({ registry: registry({ partyTaxIds: [SMY, CMT] }) })).toBe("conflict");
    expect(status({ registry: registry({ apmasTaxId: "0105446028679", partyTaxIds: [] }) })).toBe("conflict");
    expect(status({ registry: registry({ partyName: "บริษัท ทดสอบ จำกัด (สาขาที่ 00002)" }) })).toBe("conflict");
    expect(status({ registry: registry({ apmasTaxId: "", partyName: "หจก. ทดสอบ" }) })).toBe("conflict");
    expect(status({ history: [{ taxId: CMT, billDate: "2026-06-01" }] })).toBe("conflict");
    expect(status({ invoiceTaxId: CMT })).toBe("conflict");
    expect(status({ bill: bill({ REMARKS: "##01055280342" }) })).toBe("conflict");
  });

  it("does not match a reused bill number of another creditor", () => {
    const other = bill({ ACCTNO: "KCY", ACCTNAME: "อื่น", TAX: "0" });
    expect(matchPimasBill(row(), [other, bill()])).toMatchObject({ code: "7SMY" });
    expect(matchPimasBill(row(), [other])).toBeNull();
    expect(matchPimasBill(row(), [bill({ ACCTNO: "7X" }), bill()])).toBe("ambiguous");
  });

  it("enriches parts9 rows only and exports text ids", async () => {
    const rows = [
      row(),
      row({ line_key: "k2", bill_no: "OV2", display_bill_no: "OV2" }),
      row({ line_key: "k3", source: "expense", sheet: "ค่าใช้จ่าย" }),
    ];
    const apply = await loadPurchaseTaxIds(
      client({
        raw_hq_pimas_purchase_bills: [raw(), raw({ BILLNO: "OV2", ACCTNO: "7NONE" })],
        raw_hq_apmas_payable: [{ ACCTNO: "7SMY ", ACCTNAME: NAME, MOBILE: SMY }],
        party: [{ party_code: "7SMY", party_name: NAME, tax_info: [{ legal_name: NAME, tax_payer_id: SMY }] }],
      }),
      rows
    );
    const out = apply(rows.map((r) => ({ ...r, party_code: "WRONG" })));
    expect(out.failed).toBe(false);
    expect(out.rows[0]).toMatchObject({ line_key: "k1", party_code: "7SMY", tax_id: SMY, tax_id_status: "registry" });
    expect(out.rows[1]).toMatchObject({ tax_id: null, tax_id_status: "missing" });
    expect(out.rows[2]!.tax_id_status).toBeUndefined();

    const [file] = vatRegisterWorkbookFiles(out.rows, { month: "2026-12", branch: "HQ", side: "purchase" });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await writeVatWorkbook(file!)) as unknown as ArrayBuffer);
    const ws = wb.getWorksheet("เครดิต")!;
    expect(ws.getCell("E8").value).toBe(SMY);
    expect(ws.getCell("E8").numFmt).toBe("@");
    expect(ws.getCell("E9").value || "").toBe("");
    expect(ws.getCell("J9").value).toBe("PO1 · ตรวจเลขภาษีไม่ครบ");
  });

  it("reports a failed lookup", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const out = (await loadPurchaseTaxIds(client({}, { message: "down" }), [row()]))([row()]);
    expect(out.failed).toBe(true);
    expect(out.rows[0]!.tax_id).toBeNull();
    spy.mockRestore();
  });
});
