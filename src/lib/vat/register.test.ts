import { describe, expect, it } from "vitest";

import {
  applyIssuedFullInvoices,
  tadRefFromToRemark,
  vatAccountingMonth,
  compareSheets,
  compareVatRegisterRows,
  filterVatRegisterBySheets,
  filterVatRegisterRows,
  fullInvoiceLineKey,
  isIssuedToBill,
  monthEndIso,
  pickVatEvidenceHealSource,
  pruneVatSheetSelection,
  purchaseShowsBnRef,
  purchaseTaxInvoiceDisplay,
  purchaseVatSheetFromBookno,
  summarizeVatRegister,
  VAT_MISSING_TAX_INVOICE_NO,
  summarizeVatRegisterMoney,
  vatRegisterCanceled,
  vatRegisterExcludedFromTotals,
  toggleVatSheetSelection,
  vatBillDrill,
  vatLineKey,
  vatCanSetDocMonth,
  VAT_DOC_MONTH_REQUIRES_INVOICE,
  vatDocumentsComplete,
  vatDocTrackingOutstanding,
  vatDocTrackingMonthWindows,
  vatIncludeInAccountingBook,
  vatInvoiceCount,
  vatInvoiceLabel,
  vatInvoiceOutstanding,
  vatPurchaseHasTaxInvoice,
  vatReceiptOutstanding,
  filterVatDocTrackingRows,
  groupVatRowsByParty,
  mergeVatUploadedBounds,
  applyPurchaseCreditNoteDates,
  vatDocumentDate,
  vatTaxPeriodMonth,
  vatRegisterInDateRange,
  vatRegisterInUploadDateRange,
  vatRegisterKpiMatch,
  vatRegisterMatchesQuery,
  resolveVatReceiptDate,
  vatReportingMonth,
  vatReceiptDateFromUpload,
  vatRegisterSheetTabs,
  vatRequiresReceipt,
  vatSheetLabel,
  vatSheetSelectionExportParam,
  vatSheetSelectionHasAny,
  vatSheetSelectionIsAll,
  vatTracksPayment,
  summarizeVatDocTracking,
  vatDocTrackingManualOnly,
  vatUploadDocMonth,
  splitInclusiveVat,
  VAT_DOC_TRACK_FROM,
  type VatRegisterKpiKey,
  type VatRegisterRow,
} from "./register";

describe("vat line key", () => {
  it("matches the postgres md5 of the natural key", () => {
    expect(
      vatLineKey({
        branch: "HQ",
        side: "purchase",
        sheet: "เครดิต",
        billNo: "VT6901209",
        billDate: "2026-02-01",
      })
    ).toBe("59a01df93a42627402c8d96de0efa547");
  });

  it("changes when sheet, bill no, or bill date changes", () => {
    const base = {
      branch: "HQ",
      side: "purchase" as const,
      sheet: "สด",
      billNo: "B2611-0865",
      billDate: "2026-11-25",
    };
    const cash = vatLineKey(base);
    expect(vatLineKey({ ...base, sheet: "เครดิต" })).not.toBe(cash);
    expect(vatLineKey({ ...base, billDate: "2026-11-26" })).not.toBe(cash);
    expect(vatLineKey({ ...base, billNo: "B2611-0866" })).not.toBe(cash);
  });
});

describe("purchaseVatSheetFromBookno", () => {
  it("maps BOOKNO to purchase VAT sheets", () => {
    expect(purchaseVatSheetFromBookno("1")).toBe("เครดิต");
    expect(purchaseVatSheetFromBookno("1_0")).toBe("เครดิต");
    expect(purchaseVatSheetFromBookno("2")).toBe("สด");
    expect(purchaseVatSheetFromBookno("2.0")).toBe("สด");
    expect(purchaseVatSheetFromBookno("5")).toBe("ลดหนี้ซื้อ");
    expect(purchaseVatSheetFromBookno("6")).toBe("เพิ่มหนี้ซื้อ");
    expect(purchaseVatSheetFromBookno("")).toBe("Unknown");
    expect(purchaseVatSheetFromBookno("9")).toBeNull();
  });
});

describe("purchase tax invoice display", () => {
  it("uses BILLNO for modern rows; ignores pay-note NOTENO", () => {
    expect(purchaseTaxInvoiceDisplay("BIL-H-261200135", "D-H-261100129")).toBe(
      "D-H-261100129"
    );
    expect(purchaseTaxInvoiceDisplay("BN-20261200099", "D-H-261100295")).toBe(
      "D-H-261100295"
    );
    expect(purchaseTaxInvoiceDisplay(null, "IV6911/271")).toBe("IV6911/271");
    expect(purchaseTaxInvoiceDisplay("  ", "IV6911/271")).toBe("IV6911/271");
    // Legacy leftover vendor invoice in NOTENO while BILLNO was still BN*.
    expect(purchaseTaxInvoiceDisplay("7STATE11/69", "BN691200351")).toBe("7STATE11/69");
    expect(purchaseTaxInvoiceDisplay("BIL-H-261200135", "BN691200303")).toBe(
      "BN691200303"
    );
    expect(purchaseTaxInvoiceDisplay(null, "  ")).toBe(VAT_MISSING_TAX_INVOICE_NO);
    expect(purchaseTaxInvoiceDisplay(null)).toBe(VAT_MISSING_TAX_INVOICE_NO);
  });

  it("shows BN subtitle only for legacy PARTS9 BN###### with a different เลขที่", () => {
    expect(
      purchaseShowsBnRef({
        side: "purchase",
        source: "parts9",
        bill_no: "BN691200351",
        display_bill_no: "7STATE11/69",
      })
    ).toBe(true);
    expect(
      purchaseShowsBnRef({
        side: "purchase",
        source: "parts9",
        bill_no: "D-H-261100129",
        display_bill_no: "D-H-261100129",
      })
    ).toBe(false);
    // Modern row must not label BILLNO as BN under a pay-note display.
    expect(
      purchaseShowsBnRef({
        side: "purchase",
        source: "parts9",
        bill_no: "D-H-261100129",
        display_bill_no: "BIL-H-261200135",
      })
    ).toBe(false);
    expect(
      purchaseShowsBnRef({
        side: "purchase",
        source: "expense",
        bill_no: "EXP-1",
        display_bill_no: "EXP-1",
      })
    ).toBe(false);
    expect(
      purchaseShowsBnRef({
        side: "sales",
        source: "parts9",
        bill_no: "TD1",
        display_bill_no: "TD1",
      })
    ).toBe(false);
  });
});

describe("pickVatEvidenceHealSource", () => {
  it("returns the single orphan key only when the target is empty", () => {
    expect(
      pickVatEvidenceHealSource({
        targetHasFiles: false,
        orphanKeys: ["abc"],
      })
    ).toBe("abc");
    expect(
      pickVatEvidenceHealSource({
        targetHasFiles: true,
        orphanKeys: ["abc"],
      })
    ).toBeNull();
    expect(
      pickVatEvidenceHealSource({
        targetHasFiles: false,
        orphanKeys: ["a", "b"],
      })
    ).toBeNull();
    expect(
      pickVatEvidenceHealSource({
        targetHasFiles: false,
        orphanKeys: [],
      })
    ).toBeNull();
  });
});

describe("vat reporting month", () => {
  it("uses Bangkok today minus 10 days", () => {
    expect(vatReportingMonth(new Date("2026-10-08T04:00:00.000Z"))).toBe(
      "2026-09"
    );
    expect(vatReportingMonth(new Date("2026-10-20T04:00:00.000Z"))).toBe(
      "2026-10"
    );
  });
});

describe("vat upload doc month", () => {
  it("assigns uploads on the 1st–10th to the prior month", () => {
    // 8 Nov 2026 12:00 Bangkok = 05:00 UTC
    expect(vatUploadDocMonth("2026-11-08T05:00:00.000Z")).toBe("2026-10");
    expect(vatUploadDocMonth("2026-11-10T05:00:00.000Z")).toBe("2026-10");
    expect(vatUploadDocMonth("2026-11-11T05:00:00.000Z")).toBe("2026-11");
  });
});

describe("vat accounting month", () => {
  it("uses bill month for TAR/TO and TAD (ignores upload −10 days)", () => {
    expect(
      vatAccountingMonth({
        billDate: "2026-11-05",
        sheet: "TAR",
        uploadedAt: "2026-11-08T05:00:00.000Z",
      })
    ).toBe("2026-11");
    expect(
      vatAccountingMonth({
        billDate: "2026-11-05",
        sheet: "TO",
        uploadedAt: "2026-11-08T05:00:00.000Z",
      })
    ).toBe("2026-11");
    expect(
      vatAccountingMonth({
        billDate: "2026-11-05",
        sheet: "TAD",
        uploadedAt: "2026-11-08T05:00:00.000Z",
      })
    ).toBe("2026-11");
    expect(
      vatAccountingMonth({
        billDate: "2026-11-05",
        sheet: "3TAD",
        uploadedAt: "2026-11-08T05:00:00.000Z",
      })
    ).toBe("2026-11");
  });

  it("uses the upload −10 day rule for purchase uploads", () => {
    expect(
      vatAccountingMonth({
        billDate: "2026-11-05",
        sheet: "เครดิต",
        uploadedAt: "2026-11-08T05:00:00.000Z",
      })
    ).toBe("2026-10");
  });

  it("prefers an explicit doc month", () => {
    expect(
      vatAccountingMonth({
        docMonth: "2026-09-01",
        billDate: "2026-11-05",
        sheet: "TAD",
        uploadedAt: "2026-11-08T05:00:00.000Z",
      })
    ).toBe("2026-09");
  });

  it("ignores receipt-only uploads for DOC month (invoice timestamp required)", () => {
    // Receipt upload alone must not be passed as uploadedAt by callers.
    expect(
      vatAccountingMonth({
        billDate: "2026-06-01",
        sheet: "เครดิต",
        uploadedAt: null,
      })
    ).toBeNull();
  });

  it("uses invoice upload time when both invoice and receipt exist", () => {
    expect(
      vatAccountingMonth({
        billDate: "2026-06-01",
        sheet: "เครดิต",
        // First invoice on 4 Dec → DOC Nov (Bangkok −10 days).
        uploadedAt: "2026-12-04T05:19:37.819142Z",
      })
    ).toBe("2026-11");
  });
});

describe("vat receipt date", () => {
  it("maps an upload timestamp to the Bangkok calendar day", () => {
    // 8 Dec 2026 02:40 UTC = 09:40 Bangkok → 2026-12-08
    expect(vatReceiptDateFromUpload("2026-12-08T02:40:01.407917Z")).toBe(
      "2026-12-08"
    );
  });

  it("prefers an explicit receipt_date over the upload day", () => {
    expect(
      resolveVatReceiptDate({
        receiptDate: "2026-06-15",
        firstReceiptUploadedAt: "2026-12-08T02:40:01.407917Z",
      })
    ).toBe("2026-06-15");
  });

  it("falls back to the first receipt upload day when unset", () => {
    expect(
      resolveVatReceiptDate({
        receiptDate: null,
        firstReceiptUploadedAt: "2026-12-08T02:40:01.407917Z",
      })
    ).toBe("2026-12-08");
  });
});

describe("split inclusive vat", () => {
  it("splits a 7% inclusive total into before and vat", () => {
    expect(splitInclusiveVat(107)).toEqual({ before: 100, vat: 7, after: 107 });
  });

  it("keeps the sign for purchase credit-note totals", () => {
    expect(splitInclusiveVat(-107)).toEqual({ before: -100, vat: -7, after: -107 });
  });
});

describe("month bounds", () => {
  it("ends on the last day of the month", () => {
    expect(monthEndIso("2026-09-01")).toBe("2026-09-30");
    expect(monthEndIso("2024-02-01")).toBe("2024-02-29");
  });
});

describe("bill drill-down", () => {
  it("opens sales, TAR, and purchase bills, and skips expenses", () => {
    expect(
      vatBillDrill({
        source: "parts9",
        side: "sales",
        sheet: "TD",
        bill_no: "TD6901001",
      })
    ).toEqual({ billno: "TD6901001", docType: "TD", source: "sales" });
    expect(
      vatBillDrill({
        source: "tar",
        side: "sales",
        sheet: "3TAR",
        bill_no: "3TAR6901001",
      })
    ).toEqual({ billno: "3TAR6901001", docType: "3TAR", source: "sales" });
    expect(
      vatBillDrill({
        source: "parts9",
        side: "purchase",
        sheet: "เครดิต",
        bill_no: "B2607-1080",
      })
    ).toEqual({ billno: "B2607-1080", source: "purchase" });
    expect(
      vatBillDrill({
        source: "to_bill",
        side: "sales",
        sheet: "TO",
        bill_no: "TO6910-002",
      })
    ).toBeNull();
    expect(
      vatBillDrill({
        source: "expense",
        side: "purchase",
        sheet: "ค่าใช้จ่าย",
        bill_no: "EXP-1",
      })
    ).toBeNull();
  });
});

describe("sheet order", () => {
  it("puts TAR before TD and credit purchases before cash", () => {
    expect(compareSheets("TD", "TAR")).toBeGreaterThan(0);
    expect(compareSheets("เครดิต", "สด")).toBeLessThan(0);
  });
});

describe("purchase sheet tabs", () => {
  it("keeps HQ purchase books on the strip when the month only has expenses", () => {
    const tabs = vatRegisterSheetTabs({
      sheets: ["ค่าใช้จ่าย", "ลดหนี้ค่าใช้จ่าย", "Expense Receipt"],
      side: "purchase",
      branch: "HQ",
    });
    expect(tabs).toEqual([
      "เครดิต",
      "สด",
      "ลดหนี้ซื้อ",
      "เพิ่มหนี้ซื้อ",
      "ค่าใช้จ่าย",
      "ลดหนี้ค่าใช้จ่าย",
      "Expense Receipt",
    ]);
  });

  it("omits Unknown and expense credit-note chips when the month has no rows", () => {
    expect(
      vatRegisterSheetTabs({
        sheets: ["ค่าใช้จ่าย"],
        side: "purchase",
        branch: "HQ",
      })
    ).toEqual(["เครดิต", "สด", "ลดหนี้ซื้อ", "เพิ่มหนี้ซื้อ", "ค่าใช้จ่าย"]);

    expect(
      vatRegisterSheetTabs({
        sheets: ["Expense Receipt"],
        side: "purchase",
        branch: "SYP",
      })
    ).toEqual(["Expense Receipt"]);
  });

  it("labels purchase inventory books the way ops name them", () => {
    expect(vatSheetLabel("เครดิต")).toBe("ซื้อเครดิต");
    expect(vatSheetLabel("สด")).toBe("ซื้อสด");
    expect(vatSheetLabel("ลดหนี้ซื้อ")).toBe("ลดหนี้ภาษีซื้อ");
    expect(vatSheetLabel("ค่าใช้จ่าย")).toBe("ค่าใช้จ่าย");
  });
});

describe("sheet multi-select", () => {
  const available = ["TAR", "TD", "TAD"];

  it("defaults to all types and filters to the selected subset", () => {
    const rows = [
      { sheet: "TAR" },
      { sheet: "TD" },
      { sheet: "TAD" },
    ];
    expect(filterVatRegisterBySheets(rows, "ALL")).toEqual(rows);
    expect(filterVatRegisterBySheets(rows, new Set(["TD", "TAD"]))).toEqual([
      { sheet: "TD" },
      { sheet: "TAD" },
    ]);
    expect(filterVatRegisterBySheets(rows, new Set())).toEqual([]);
    expect(vatSheetSelectionHasAny(new Set())).toBe(false);
    expect(vatSheetSelectionIsAll("ALL", available)).toBe(true);
  });

  it("toggles chips without marking accounting unused, and clears to empty", () => {
    // From all-selected, first click narrows to that type (visible filter change).
    expect(toggleVatSheetSelection("ALL", "TD", available)).toEqual(new Set(["TD"]));
    expect(toggleVatSheetSelection(new Set(["TAR", "TD", "TAD"]), "TD", available)).toEqual(
      new Set(["TD"])
    );
    // Further clicks multi-select add / remove.
    expect(toggleVatSheetSelection(new Set(["TAR"]), "TD", available)).toEqual(
      new Set(["TAR", "TD"])
    );
    expect(toggleVatSheetSelection(new Set(["TAR", "TD"]), "TAR", available)).toEqual(
      new Set(["TD"])
    );
    expect(toggleVatSheetSelection(new Set(["TAR", "TD"]), "TAD", available)).toBe("ALL");
    expect(pruneVatSheetSelection(new Set(["TAR", "GONE"]), available)).toEqual(new Set(["TAR"]));
    expect(vatSheetSelectionExportParam("ALL", available)).toBeNull();
    expect(vatSheetSelectionExportParam(new Set(["TD", "TAR"]), available)).toEqual([
      "TD",
      "TAR",
    ]);
  });
});

describe("register row order", () => {
  it("sorts by bill date then bill number", () => {
    const rows = [
      { bill_date: "2026-10-03", bill_no: "B-2" },
      { bill_date: "2026-10-02", bill_no: "B-10" },
      { bill_date: "2026-10-02", bill_no: "B-2" },
    ];
    expect([...rows].sort(compareVatRegisterRows).map((row) => row.bill_no)).toEqual([
      "B-2",
      "B-10",
      "B-2",
    ]);
    expect([...rows].sort(compareVatRegisterRows).map((row) => row.bill_date)).toEqual([
      "2026-10-02",
      "2026-10-02",
      "2026-10-03",
    ]);
  });
});

describe("credit payment status", () => {
  it("tracks sales credit books and purchase credit only", () => {
    expect(vatTracksPayment("TD")).toBe(true);
    expect(vatTracksPayment("3TAD")).toBe(true);
    expect(vatTracksPayment("CNTAD")).toBe(true);
    expect(vatTracksPayment("เครดิต")).toBe(true);
    expect(vatTracksPayment("TAR")).toBe(false);
    expect(vatTracksPayment("TR")).toBe(false);
    expect(vatTracksPayment("สด")).toBe(false);
    expect(vatTracksPayment("ค่าใช้จ่าย")).toBe(false);
  });
});

describe("required documents", () => {
  it("requires a receipt only for TD sales and credit purchases", () => {
    expect(vatRequiresReceipt("TD")).toBe(true);
    expect(vatRequiresReceipt("3TD")).toBe(true);
    expect(vatRequiresReceipt("เครดิต")).toBe(true);
    expect(vatRequiresReceipt("TAD")).toBe(false);
    expect(vatRequiresReceipt("TAR")).toBe(false);
    expect(vatRequiresReceipt("TR")).toBe(false);
    expect(vatRequiresReceipt("สด")).toBe(false);
    expect(vatRequiresReceipt("ค่าใช้จ่าย")).toBe(false);
  });

  it("treats other books as complete with an invoice alone", () => {
    expect(
      vatDocumentsComplete({ sheet: "TAD", invoice_count: 1, receipt_count: 0 })
    ).toBe(true);
    expect(
      vatDocumentsComplete({ sheet: "TD", invoice_count: 1, receipt_count: 0 })
    ).toBe(false);
    expect(
      vatDocumentsComplete({ sheet: "เครดิต", invoice_count: 1, receipt_count: 1 })
    ).toBe(true);
    expect(
      vatRegisterKpiMatch(
        { sheet: "TAR", invoice_count: 1, receipt_count: 0, paid_status: "paid" },
        "missing_receipt"
      )
    ).toBe(false);
  });
});

describe("vat document tracking queue", () => {
  const base = {
    sheet: "เครดิต",
    invoice_count: 0,
    receipt_count: 0,
    paid_status: "unpaid" as const,
    paid_on: null as string | null,
    watch_invoice: false,
    watch_receipt: false,
    accounting_unused: false,
    full_invoice_docno: null as string | null,
    source: "parts9",
  };

  it("auto-tracks invoices from the Nov 2569 cutoff", () => {
    expect(
      vatInvoiceOutstanding({ ...base, bill_date: "2026-11-01" })
    ).toBe(true);
    expect(
      vatInvoiceOutstanding({ ...base, bill_date: "2026-10-31" })
    ).toBe(false);
    expect(
      vatInvoiceOutstanding({
        ...base,
        bill_date: "2026-10-31",
        watch_invoice: true,
      })
    ).toBe(true);
    expect(
      vatInvoiceOutstanding({
        ...base,
        bill_date: "2026-11-15",
        invoice_count: 1,
      })
    ).toBe(false);
  });

  it("auto-tracks receipts by paid_on cutoff, not bill_date", () => {
    expect(
      vatReceiptOutstanding({
        ...base,
        bill_date: "2026-09-15",
        paid_status: "paid",
        paid_on: "2026-11-05",
      })
    ).toBe(true);
    expect(
      vatReceiptOutstanding({
        ...base,
        bill_date: "2026-11-15",
        paid_status: "unpaid",
        paid_on: null,
      })
    ).toBe(false);
    expect(
      vatReceiptOutstanding({
        ...base,
        bill_date: "2026-09-15",
        paid_status: "unpaid",
        paid_on: null,
        watch_receipt: true,
      })
    ).toBe(true);
    expect(
      vatReceiptOutstanding({
        ...base,
        sheet: "สด",
        bill_date: "2026-11-15",
        paid_status: "paid",
        paid_on: "2026-11-15",
      })
    ).toBe(false);
  });

  it("drops lines from the queue once documents are present", () => {
    expect(
      vatDocTrackingOutstanding({
        ...base,
        bill_date: "2026-11-01",
        invoice_count: 1,
        receipt_count: 1,
        paid_status: "paid",
        paid_on: "2026-11-02",
      })
    ).toBe(false);
  });

  it("splits tracking lookback into month-sized RPC windows", () => {
    expect(vatDocTrackingMonthWindows("2026-01-01", "2026-03-15")).toEqual([
      { from: "2026-01-01", to: "2026-01-31" },
      { from: "2026-02-01", to: "2026-02-28" },
      { from: "2026-03-01", to: "2026-03-15" },
    ]);
    expect(vatDocTrackingMonthWindows("2026-11-01", "2026-11-01")).toEqual([
      { from: "2026-11-01", to: "2026-11-01" },
    ]);
    expect(vatDocTrackingMonthWindows("2026-12-01", "2026-11-01")).toEqual([]);
  });

  it("groups outstanding rows by party and filters by kind", () => {
    const rows: VatRegisterRow[] = [
      {
        ...minimalTrackRow("a", "Acme", "2026-11-02", "เครดิต"),
        invoice_count: 0,
        receipt_count: 0,
        paid_status: "paid",
        paid_on: "2026-11-10",
      },
      {
        ...minimalTrackRow("b", "Acme", "2026-11-03", "เครดิต"),
        invoice_count: 1,
        receipt_count: 0,
        paid_status: "paid",
        paid_on: "2026-11-11",
      },
      {
        ...minimalTrackRow("c", "Beta", "2026-11-04", "สด"),
        invoice_count: 0,
        receipt_count: 0,
      },
    ];
    const groups = groupVatRowsByParty(filterVatDocTrackingRows(rows));
    expect(groups.map((g) => g.partyName)).toEqual(["Acme", "Beta"]);
    expect(groups[0]?.rows).toHaveLength(2);
    expect(filterVatDocTrackingRows(rows, { kind: "receipt" }).map((r) => r.line_key)).toEqual([
      "a",
      "b",
    ]);
    expect(VAT_DOC_TRACK_FROM).toBe("2026-11-01");
  });

  it("summarizes invoice / receipt / manual buckets without double-counting total", () => {
    const rows: VatRegisterRow[] = [
      {
        ...minimalTrackRow("both", "Acme", "2026-11-02", "เครดิต"),
        invoice_count: 0,
        receipt_count: 0,
        paid_status: "paid",
        paid_on: "2026-11-10",
      },
      {
        ...minimalTrackRow("inv", "Acme", "2026-11-03", "สด"),
        invoice_count: 0,
      },
      {
        ...minimalTrackRow("rec", "Beta", "2026-09-01", "เครดิต"),
        invoice_count: 1,
        receipt_count: 0,
        paid_status: "paid",
        paid_on: "2026-11-05",
      },
      {
        ...minimalTrackRow("old", "Gamma", "2026-08-01", "สด"),
        invoice_count: 0,
        watch_invoice: true,
      },
      {
        ...minimalTrackRow("done", "Delta", "2026-11-04", "สด"),
        invoice_count: 1,
      },
    ];
    expect(summarizeVatDocTracking(rows)).toEqual({
      total: 4,
      missingInvoice: 3,
      missingReceipt: 2,
      invoiceOnly: 2,
      receiptOnly: 1,
      both: 1,
      manualOnly: 1,
    });
    expect(vatDocTrackingManualOnly(rows[3]!)).toBe(true);
    expect(vatDocTrackingManualOnly(rows[0]!)).toBe(false);
    // Pre-cutoff unpaid invoice without watch must not enter the queue.
    expect(
      vatInvoiceOutstanding({
        ...minimalTrackRow("pre", "X", "2026-10-31", "สด"),
        invoice_count: 0,
      })
    ).toBe(false);
  });
});

function minimalTrackRow(
  lineKey: string,
  party: string,
  billDate: string,
  sheet: string
): VatRegisterRow {
  return {
    line_key: lineKey,
    report_month: `${billDate.slice(0, 7)}-01`,
    branch: "HQ",
    side: sheet === "สด" || sheet === "เครดิต" ? "purchase" : "sales",
    sheet,
    source: "parts9",
    source_ref: null,
    bill_date: billDate,
    bill_no: lineKey.toUpperCase(),
    display_bill_no: lineKey.toUpperCase(),
    party_name: party,
    party_code: null,
    tax_id: null,
    before_vat: 100,
    vat: 7,
    after_vat: 107,
    detail: null,
    remark: null,
    paid_status: "unpaid",
    paid_on: null,
    paid_from_reminder: false,
    note: null,
    invoice_count: 0,
    receipt_count: 0,
    accounting_unused: false,
    full_invoice_docno: null,
  };
}

describe("vat register summary", () => {
  const rows = [
    { sheet: "TD", invoice_count: 1, receipt_count: 1, paid_status: "paid" as const, after_vat: 100 },
    { sheet: "TAD", invoice_count: 1, receipt_count: 0, paid_status: "unpaid" as const, after_vat: 40 },
    { sheet: "TAR", invoice_count: 0, receipt_count: 2, paid_status: "paid" as const, after_vat: 25 },
    { sheet: "เครดิต", invoice_count: 0, receipt_count: 0, paid_status: "unpaid" as const, after_vat: 10 },
  ];

  it("counts missing documents, unpaid lines, and complete lines", () => {
    expect(summarizeVatRegister(rows)).toEqual({
      total: 4,
      missingReceipts: 1,
      missingReceiptAmount: 10,
      missingInvoices: 2,
      missingInvoiceAmount: 35,
      unpaid: 2,
      unpaidAmount: 50,
      complete: 2,
      completePct: 50,
    });
  });

  it("rounds the complete share to the nearest percent", () => {
    const mostlyComplete = [
      ...Array.from({ length: 6 }, () => rows[0]),
      rows[2],
    ];
    expect(summarizeVatRegister(mostlyComplete).completePct).toBe(86);
  });

  it("returns zeros for an empty list", () => {
    expect(summarizeVatRegister([])).toEqual({
      total: 0,
      missingReceipts: 0,
      missingReceiptAmount: 0,
      missingInvoices: 0,
      missingInvoiceAmount: 0,
      unpaid: 0,
      unpaidAmount: 0,
      complete: 0,
      completePct: 0,
    });
  });

  it("leaves cash and expense lines out of the unpaid total", () => {
    expect(
      summarizeVatRegister([
        { sheet: "สด", invoice_count: 1, receipt_count: 1, paid_status: "unpaid" as const, after_vat: 80 },
        { sheet: "TR", invoice_count: 1, receipt_count: 0, paid_status: "unpaid" as const, after_vat: 15 },
        { sheet: "CNTAD", invoice_count: 1, receipt_count: 1, paid_status: "unpaid" as const, after_vat: 20 },
      ])
    ).toMatchObject({ unpaid: 1, unpaidAmount: 20 });
    expect(
      vatRegisterKpiMatch(
        { sheet: "TAR", invoice_count: 0, receipt_count: 0, paid_status: "unpaid" },
        "unpaid"
      )
    ).toBe(false);
  });

  it("uses the same groups the summary counts", () => {
    const keys: VatRegisterKpiKey[] = [
      "missing_receipt",
      "missing_invoice",
      "unpaid",
      "complete",
    ];
    const summary = summarizeVatRegister(rows);
    const counts = {
      missing_receipt: summary.missingReceipts,
      missing_invoice: summary.missingInvoices,
      unpaid: summary.unpaid,
      complete: summary.complete,
    };
    for (const key of keys) {
      expect(rows.filter((row) => vatRegisterKpiMatch(row, key)).length).toBe(
        counts[key]
      );
    }
  });
});

describe("issued full invoice in the tax book", () => {
  const tad: VatRegisterRow = {
    line_key: "tad",
    report_month: "2026-10-01",
    branch: "HQ",
    side: "sales",
    sheet: "TAD",
    source: "parts9",
    source_ref: null,
    bill_date: "2026-10-02",
    bill_no: "TAD6910-054",
    display_bill_no: "TAD6910-054",
    party_name: "คุณลูกค้าทั่วไป LAZADA (KC INDUSTRY)",
    party_code: null,
    tax_id: null,
    before_vat: 100,
    vat: 7,
    after_vat: 107,
    detail: "แหวน",
    remark: null,
    paid_status: "unpaid",
    paid_on: null,
    paid_from_reminder: false,
    note: null,
    invoice_count: 0,
    receipt_count: 0,
    accounting_unused: false,
    full_invoice_docno: null,
  };

  it("marks the abbreviated bill unused and counts the full invoice", () => {
    const [kept, full] = applyIssuedFullInvoices(
      [tad],
      [
        {
          tad_billno: "tad6910-054",
          docno: "to6910-002",
          customer_name: "บริษัท อินเตอร์เนชั่นแนล ฟรอนเทียร์ ยูนิเทรด จำกัด",
          tax_id: "0105556003920",
          before_vat: 584.11,
          vat: 40.89,
          after_vat: 625,
        },
      ]
    );
    expect(kept.accounting_unused).toBe(true);
    expect(kept.full_invoice_docno).toBe("TO6910-002");
    expect(kept.bill_no).toBe("TAD6910-054");
    expect(full).toMatchObject({
      sheet: "TO",
      source: "to_bill",
      bill_no: "TO6910-002",
      display_bill_no: "TO6910-002",
      party_name: "บริษัท อินเตอร์เนชั่นแนล ฟรอนเทียร์ ยูนิเทรด จำกัด",
      tax_id: "0105556003920",
      before_vat: 584.11,
      vat: 40.89,
      after_vat: 625,
      remark: "อ้างอิง TAD6910-054",
      accounting_unused: false,
      detail: "แหวน",
    });
    expect(summarizeVatRegisterMoney([kept, full])).toEqual({
      before: 584.11,
      vat: 40.89,
      after: 625,
      used: 1,
      unused: 1,
    });
    expect(vatRegisterMatchesQuery(kept, "TO6910-002")).toBe(true);
    expect(compareSheets("TAD", "TO")).toBeLessThan(0);
  });

  it("keeps the abbreviated bill when the issued document is a receipt", () => {
    const [kept] = applyIssuedFullInvoices(
      [tad],
      [
        {
          tad_billno: "TAD6910-054",
          docno: "RVO6910-001",
          customer_name: "บริษัท ทดสอบ จำกัด",
          tax_id: "1234567890123",
          before_vat: 100,
          vat: 7,
          after_vat: 107,
        },
      ]
    );
    expect(kept.accounting_unused).toBe(false);
    expect(kept.full_invoice_docno).toBeNull();
    expect(kept.bill_no).toBe("TAD6910-054");
  });

  it("uses the TAD bill date for the synthetic TO (TO follows TAD)", () => {
    const [kept, full] = applyIssuedFullInvoices(
      [tad],
      [
        {
          tad_billno: "TAD6910-054",
          docno: "TO6910-002",
          customer_name: "บริษัท ทดสอบ จำกัด",
          tax_id: "1234567890123",
          before_vat: 100,
          vat: 7,
          after_vat: 107,
          bill_date: "2026-10-15",
        },
      ]
    );
    expect(full.bill_date).toBe("2026-10-02");
    expect(full.line_key).toBe(fullInvoiceLineKey("TO6910-002", "2026-10-02"));
    expect(full.accounting_month).toBe("2026-10-01");
    expect(kept.accounting_month).toBe("2026-10-01");
    expect(kept.full_invoice_docno).toBe("TO6910-002");
    expect(tadRefFromToRemark(full.remark)).toBe("TAD6910-054");
  });

  it("ignores TAD upload month once a TO is issued", () => {
    const uploaded: VatRegisterRow = {
      ...tad,
      first_uploaded_at: "2026-11-08T05:00:00.000Z",
      accounting_month: "2026-10-01",
      bill_date: "2026-11-05",
      report_month: "2026-11-01",
    };
    const [kept, full] = applyIssuedFullInvoices(
      [uploaded],
      [
        {
          tad_billno: "TAD6910-054",
          docno: "TO6911-001",
          customer_name: "บริษัท ทดสอบ จำกัด",
          tax_id: "1234567890123",
          before_vat: 100,
          vat: 7,
          after_vat: 107,
          bill_date: "2026-11-20",
        },
      ]
    );
    expect(kept.accounting_month).toBe("2026-11-01");
    expect(full.accounting_month).toBe("2026-11-01");
    expect(full.bill_date).toBe("2026-11-05");
  });

  it("counts the issued TO record as the tax invoice without uploads", () => {
    const [, full] = applyIssuedFullInvoices(
      [tad],
      [
        {
          tad_billno: "TAD6910-054",
          docno: "TO6910-002",
          customer_name: "บริษัท ทดสอบ จำกัด",
          tax_id: "1234567890123",
          before_vat: 100,
          vat: 7,
          after_vat: 107,
        },
      ]
    );
    expect(full.invoice_count).toBe(1);
    expect(isIssuedToBill(full)).toBe(true);
    expect(vatDocumentsComplete(full)).toBe(true);
  });
});

describe("expense images as documents", () => {
  const base = {
    sheet: "Expense Receipt",
    invoice_count: 0,
    receipt_count: 0,
    paid_status: "unpaid" as const,
    after_vat: 621,
  };

  it("labels invoices, original images, or none", () => {
    expect(vatInvoiceLabel({ invoice_count: 2, expense_image_count: 1 })).toBe("ใบกำกับ 2");
    expect(vatInvoiceLabel({ invoice_count: 0, expense_image_count: 3 })).toBe("มีรูปเอกสาร 3");
    expect(vatInvoiceLabel({ invoice_count: 0 })).toBe("ยังไม่มีเอกสาร");
  });

  it("shows ใบกำกับ for online expense images and picked general images", () => {
    expect(
      vatInvoiceLabel({ invoice_count: 0, expense_image_count: 1, expense_images_as_invoice: true })
    ).toBe("ใบกำกับ 1");
    expect(
      vatInvoiceLabel({ invoice_count: 0, expense_image_count: 3, expense_invoice_image_count: 2 })
    ).toBe("ใบกำกับ 2");
    expect(
      vatInvoiceLabel({ invoice_count: 0, expense_image_count: 3, expense_invoice_image_count: 0 })
    ).toBe("มีรูปเอกสาร 3");
  });

  it("completes a general expense once images are picked, counting the bill once", () => {
    const general = { ...base, expense_image_count: 2, expense_images_as_invoice: false };
    const picked = { ...general, expense_invoice_image_count: 1 };
    expect(vatDocumentsComplete(general)).toBe(false);
    expect(vatDocumentsComplete(picked)).toBe(true);
    // Uploaded invoice plus picked image: still one complete bill.
    const both = { ...picked, invoice_count: 1 };
    expect(vatInvoiceCount(both)).toBe(2);
    expect(vatRegisterKpiMatch(both, "missing_invoice")).toBe(false);
    const summary = summarizeVatRegister([general, picked, both]);
    expect(summary.complete).toBe(2);
    expect(summary.missingInvoices).toBe(1);
    expect(summary.missingInvoiceAmount).toBe(621);
    // A stale pick never exceeds the images that still exist.
    expect(vatInvoiceCount({ ...general, expense_image_count: 0, expense_invoice_image_count: 2 })).toBe(0);
  });

  it("counts original images as the invoice for online expenses only", () => {
    const online = { ...base, expense_image_count: 1, expense_images_as_invoice: true };
    const general = { ...base, expense_image_count: 1, expense_images_as_invoice: false };
    expect(vatDocumentsComplete(online)).toBe(true);
    expect(vatDocumentsComplete(general)).toBe(false);
    expect(vatDocumentsComplete({ ...online, expense_image_count: 0 })).toBe(false);
    const summary = summarizeVatRegister([online, general]);
    expect(summary.missingInvoices).toBe(1);
    expect(summary.complete).toBe(1);
    expect(summary.completePct).toBe(50);
  });
});

describe("DOC month requires purchase tax invoice", () => {
  const general = {
    side: "purchase",
    invoice_count: 0,
    expense_image_count: 1,
    expense_images_as_invoice: false,
    expense_invoice_image_count: 0,
  };

  it("treats uploads, online fees, and picked images as tax invoices", () => {
    expect(vatPurchaseHasTaxInvoice({ invoice_count: 1 })).toBe(true);
    expect(
      vatPurchaseHasTaxInvoice({
        invoice_count: 0,
        expense_image_count: 2,
        expense_images_as_invoice: true,
      })
    ).toBe(true);
    expect(
      vatPurchaseHasTaxInvoice({
        invoice_count: 0,
        expense_image_count: 2,
        expense_invoice_image_count: 1,
      })
    ).toBe(true);
    expect(vatPurchaseHasTaxInvoice(general)).toBe(false);
  });

  it("blocks setting DOC month on purchase without a tax invoice", () => {
    expect(vatCanSetDocMonth(general, null)).toBe(true);
    expect(vatCanSetDocMonth(general, "")).toBe(true);
    expect(vatCanSetDocMonth(general, "2026-11")).toBe(false);
    expect(
      vatCanSetDocMonth({ ...general, side: "sales" }, "2026-11")
    ).toBe(true);
    expect(
      vatCanSetDocMonth(
        { ...general, expense_images_as_invoice: true },
        "2026-11"
      )
    ).toBe(true);
    expect(VAT_DOC_MONTH_REQUIRES_INVOICE).toMatch(/ใบกำกับ/);
  });

  it("keeps purchase without tax invoice out of the accounting book", () => {
    expect(vatIncludeInAccountingBook(general)).toBe(false);
    expect(
      vatIncludeInAccountingBook({ ...general, invoice_count: 1 })
    ).toBe(true);
    expect(
      vatIncludeInAccountingBook({
        ...general,
        expense_images_as_invoice: true,
      })
    ).toBe(true);
    expect(
      vatIncludeInAccountingBook({ ...general, side: "sales" })
    ).toBe(true);
  });
});

describe("vat register search and accounting use", () => {
  const line = {
    bill_no: "TD6901001",
    display_bill_no: "TD6901001",
    party_name: "บริษัท ทดสอบ",
    party_code: "C001",
    tax_id: "0105551234567",
    accounting_unused: false,
    sheet: "TD",
    invoice_count: 1,
    receipt_count: 1,
    paid_status: "paid" as const,
    before_vat: 100,
    vat: 7,
    after_vat: 107,
  };
  const unused = {
    ...line,
    bill_no: "B2607-9",
    display_bill_no: "B2607-9",
    party_name: "ร้านไม่ใช้",
    accounting_unused: true,
    sheet: "เครดิต",
    before_vat: 50,
    vat: 3.5,
    after_vat: 53.5,
  };

  it("matches a bill number, partner, or tax id and ignores blank space", () => {
    expect(vatRegisterMatchesQuery(line, "  td6901001 ")).toBe(true);
    expect(vatRegisterMatchesQuery(line, "ทดสอบ")).toBe(true);
    expect(vatRegisterMatchesQuery(line, "010555")).toBe(true);
    expect(vatRegisterMatchesQuery(line, "ไม่มี")).toBe(false);
    expect(vatRegisterMatchesQuery(line, "   ")).toBe(true);
  });

  it("matches purchase BN and creditor tax invoice separately", () => {
    const purchase = {
      ...line,
      bill_no: "B2611-0865",
      display_bill_no: "7STATE11/69",
      sheet: "เครดิต",
    };
    expect(vatRegisterMatchesQuery(purchase, "B2611-0865")).toBe(true);
    expect(vatRegisterMatchesQuery(purchase, "7STATE11")).toBe(true);
    expect(vatRegisterMatchesQuery(purchase, "ไม่มีเลข")).toBe(false);
  });

  it("sums only lines accounting still uses", () => {
    expect(summarizeVatRegisterMoney([line, unused])).toEqual({
      before: 100,
      vat: 7,
      after: 107,
      used: 1,
      unused: 1,
    });
  });

  it("keeps cancelled bills on the default used list and out of tax totals", () => {
    const cancelled = {
      ...line,
      bill_no: "CNTAD6911-013",
      display_bill_no: "CNTAD6911-013",
      sheet: "CNTAD",
      accounting_unused: true,
      canceled: true,
      before_vat: -15560.75,
      vat: -1089.25,
      after_vat: -16650,
    };
    const next = {
      ...line,
      bill_no: "CNTAD6911-015",
      display_bill_no: "CNTAD6911-015",
      sheet: "CNTAD",
      paid_status: "unpaid" as const,
    };
    const rows = [cancelled, next];
    expect(vatRegisterCanceled(cancelled)).toBe(true);
    expect(vatRegisterExcludedFromTotals(cancelled)).toBe(true);
    expect(
      filterVatRegisterRows(rows, { query: "", kpi: null, accountUse: "USED" }).map(
        (row) => row.bill_no
      )
    ).toEqual(["CNTAD6911-013", "CNTAD6911-015"]);
    expect(filterVatRegisterRows(rows, { query: "CNTAD6911-013", kpi: null })).toEqual([
      cancelled,
    ]);
    expect(
      filterVatRegisterRows(rows, { query: "", kpi: "unpaid", accountUse: "USED" }).map(
        (row) => row.bill_no
      )
    ).toEqual(["CNTAD6911-015"]);
    expect(summarizeVatRegisterMoney(rows)).toEqual({
      before: 100,
      vat: 7,
      after: 107,
      used: 1,
      unused: 1,
    });
    expect(
      vatInvoiceOutstanding({
        ...cancelled,
        bill_date: "2026-11-16",
        invoice_count: 0,
        receipt_count: 0,
        paid_status: "unpaid",
        paid_on: null,
        watch_invoice: false,
        watch_receipt: false,
        source: "parts9",
        full_invoice_docno: null,
      })
    ).toBe(false);
  });

  it("keeps an unused bill in search results until a status chip is on", () => {
    const rows = [line, unused];
    expect(filterVatRegisterRows(rows, { query: "ไม่ใช้", kpi: null })).toEqual([unused]);
    expect(filterVatRegisterRows(rows, { query: "", kpi: "complete" })).toEqual([line]);
    expect(filterVatRegisterRows(rows, { query: "B2607", kpi: "unpaid" })).toEqual([unused]);
  });

  it("filters by accounting use without changing money totals rules", () => {
    const rows = [line, unused];
    expect(filterVatRegisterRows(rows, { query: "", kpi: null }).map((row) => row.bill_no)).toEqual([
      "TD6901001",
      "B2607-9",
    ]);
    expect(
      filterVatRegisterRows(rows, { query: "", kpi: null, accountUse: "ALL" }).map(
        (row) => row.bill_no
      )
    ).toEqual(["TD6901001", "B2607-9"]);
    expect(
      filterVatRegisterRows(rows, { query: "", kpi: null, accountUse: "USED" }).map(
        (row) => row.bill_no
      )
    ).toEqual(["TD6901001"]);
    expect(
      filterVatRegisterRows(rows, { query: "", kpi: null, accountUse: "UNUSED" }).map(
        (row) => row.bill_no
      )
    ).toEqual(["B2607-9"]);
    expect(
      summarizeVatRegisterMoney(
        filterVatRegisterRows(rows, { query: "", kpi: null, accountUse: "UNUSED" })
      )
    ).toEqual({ before: 0, vat: 0, after: 0, used: 0, unused: 1 });
  });

  it("filters by inclusive bill_date range", () => {
    const early = { ...line, bill_date: "2026-11-01", bill_no: "A1" };
    const mid = { ...line, bill_date: "2026-11-15", bill_no: "A2" };
    const late = { ...line, bill_date: "2026-11-30", bill_no: "A3" };
    const rows = [early, mid, late];
    expect(vatRegisterInDateRange(mid, "2026-11-01", "2026-11-15")).toBe(true);
    expect(vatRegisterInDateRange(late, "2026-11-01", "2026-11-15")).toBe(false);
    expect(
      filterVatRegisterRows(rows, {
        query: "",
        kpi: null,
        dateFrom: "2026-11-01",
        dateTo: "2026-11-15",
      }).map((row) => row.bill_no)
    ).toEqual(["A1", "A2"]);
  });

  it("treats empty bill-date bounds as unbounded", () => {
    const early = { ...line, bill_date: "2026-11-01", bill_no: "A1" };
    const late = { ...line, bill_date: "2026-11-30", bill_no: "A3" };
    expect(vatRegisterInDateRange(early, "", "")).toBe(true);
    expect(vatRegisterInDateRange(late, null, undefined)).toBe(true);
    expect(vatRegisterInDateRange(early, "", "2026-11-15")).toBe(true);
    expect(vatRegisterInDateRange(late, "", "2026-11-15")).toBe(false);
    expect(vatRegisterInDateRange(early, "2026-11-15", "")).toBe(false);
    expect(vatRegisterInDateRange(late, "2026-11-15", "")).toBe(true);
  });

  it("defaults to no upload-date limit and filters by upload window", () => {
    const direct = {
      ...line,
      bill_date: "2026-11-05",
      bill_no: "U1",
      first_uploaded_at: "2026-12-01T10:00:00.000Z",
      last_uploaded_at: "2026-12-01T10:00:00.000Z",
    };
    const expense = {
      ...line,
      bill_date: "2026-11-08",
      bill_no: "U2",
      // Expense-sourced image uses receipt created_at merged into upload bounds.
      first_uploaded_at: "2026-12-10T03:00:00.000Z",
      last_uploaded_at: "2026-12-10T03:00:00.000Z",
    };
    const none = {
      ...line,
      bill_date: "2026-11-09",
      bill_no: "U3",
      first_uploaded_at: null,
      last_uploaded_at: null,
    };
    const rows = [direct, expense, none];
    expect(mergeVatUploadedBounds(null, "2026-12-10T03:00:00.000Z", "2026-12-01T10:00:00.000Z")).toEqual({
      first: "2026-12-01T10:00:00.000Z",
      last: "2026-12-10T03:00:00.000Z",
    });
    expect(vatRegisterInUploadDateRange(direct, null, null)).toBe(true);
    expect(vatRegisterInUploadDateRange(none, "2026-12-01", "2026-12-15")).toBe(false);
    expect(vatRegisterInUploadDateRange(direct, "2026-12-01", "2026-12-05")).toBe(true);
    expect(vatRegisterInUploadDateRange(expense, "2026-12-01", "2026-12-05")).toBe(false);
    expect(
      filterVatRegisterRows(rows, {
        query: "",
        kpi: null,
        uploadFrom: "2026-12-01",
        uploadTo: "2026-12-15",
      }).map((row) => row.bill_no)
    ).toEqual(["U1", "U2"]);
  });
});

describe("purchase credit-note document date", () => {
  it("shows the creditor date without changing the tax-book date", () => {
    const row = {
      side: "purchase",
      source: "parts9",
      bill_no: "-202608/00100",
      bill_date: "2026-12-24",
      report_month: "2026-12-01",
      document_date: null as string | null,
    };
    const [next] = applyPurchaseCreditNoteDates(
      [row],
      new Map([["-202608/00100", "2026-08-29"]])
    );
    expect(next.bill_date).toBe("2026-12-24");
    expect(next.report_month).toBe("2026-12-01");
    expect(vatDocumentDate(next)).toBe("2026-08-29");
    expect(vatTaxPeriodMonth(next)).toBe("2026-12");
    expect(vatRegisterInDateRange(next, "2026-08-29", "2026-08-29")).toBe(true);
    expect(vatRegisterInDateRange(next, "2026-12-24", "2026-12-24")).toBe(false);
  });

  it("leaves expense rows and unmatched purchase bills on the book date", () => {
    const expense = {
      side: "purchase",
      source: "expense",
      bill_no: "-202608/00100",
      bill_date: "2026-12-24",
    };
    const invoice = {
      side: "purchase",
      source: "parts9",
      bill_no: "IV-1",
      bill_date: "2026-12-02",
    };
    const dates = new Map([["-202608/00100", "2026-08-29"]]);
    expect(applyPurchaseCreditNoteDates([expense, invoice], dates)).toEqual([
      expense,
      invoice,
    ]);
    expect(vatDocumentDate(invoice)).toBe("2026-12-02");
  });
});
