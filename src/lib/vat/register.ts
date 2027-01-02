import { createHash } from "crypto";

import { bangkokTodayIso } from "@/lib/bi/sales-periods";

export const VAT_SHEET_ORDER = [
  "TAR",
  "CNTAR",
  "TD",
  "TR",
  "TAD",
  "TO",
  "CN",
  "CNTAD",
  "3TAR",
  "3CNTAR",
  "3TD",
  "3TR",
  "3TAD",
  "3CN",
  "3CNTAD",
  "เครดิต",
  "สด",
  "ลดหนี้ซื้อ",
  "เพิ่มหนี้ซื้อ",
  "Unknown",
  "ค่าใช้จ่าย",
  "ลดหนี้ค่าใช้จ่าย",
  "Expense Receipt",
  "Expense Credit Note",
] as const;

export type VatRegisterSide = "sales" | "purchase";

/**
 * HQ purchase books that must stay on the sheet strip even when a month is empty.
 * Catch-all / sparse books (Unknown, ลดหนี้ค่าใช้จ่าย) only appear when the month has rows.
 */
export const VAT_PURCHASE_HQ_SHEETS = [
  "เครดิต",
  "สด",
  "ลดหนี้ซื้อ",
  "เพิ่มหนี้ซื้อ",
  "ค่าใช้จ่าย",
] as const;

/**
 * SYP purchase books (expense app only — no Parts9 purchase tax books).
 * Expense Credit Note only appears when the month has rows.
 */
export const VAT_PURCHASE_SYP_SHEETS = ["Expense Receipt"] as const;

const VAT_SHEET_LABELS: Record<string, string> = {
  เครดิต: "ซื้อเครดิต",
  สด: "ซื้อสด",
  ลดหนี้ซื้อ: "ลดหนี้ภาษีซื้อ",
  เพิ่มหนี้ซื้อ: "เพิ่มหนี้ภาษีซื้อ",
};

/** Ops wording for the sheet chips; unknown sheets keep their raw name. */
export function vatSheetLabel(sheet: string): string {
  return VAT_SHEET_LABELS[sheet] ?? sheet;
}

/**
 * Sheet chips for the register strip. Purchase inventory books stay visible
 * even when the month has no rows, matching the Excel books.
 */
export function vatRegisterSheetTabs(input: {
  sheets: readonly string[];
  side: "ALL" | VatRegisterSide;
  branch: "ALL" | "HQ" | "SYP";
}): string[] {
  const names = new Set(input.sheets);
  if (input.side === "purchase" || input.side === "ALL") {
    const includeHq = input.branch === "ALL" || input.branch === "HQ";
    const includeSyp = input.branch === "ALL" || input.branch === "SYP";
    if (includeHq) {
      for (const sheet of VAT_PURCHASE_HQ_SHEETS) names.add(sheet);
    }
    if (includeSyp) {
      for (const sheet of VAT_PURCHASE_SYP_SHEETS) names.add(sheet);
    }
  }
  return Array.from(names).sort(compareSheets);
}

/** Multi-select sheet chips: "ALL" = every available type; empty set = none. */
export type VatSheetSelection = "ALL" | ReadonlySet<string>;

export function vatSheetSelectionIsAll(
  selection: VatSheetSelection,
  available: readonly string[]
): boolean {
  if (selection === "ALL") return true;
  return available.length > 0 && available.every((name) => selection.has(name));
}

export function vatSheetSelectionHasAny(selection: VatSheetSelection): boolean {
  return selection === "ALL" || selection.size > 0;
}

export function filterVatRegisterBySheets<T extends { sheet: string }>(
  rows: readonly T[],
  selection: VatSheetSelection
): T[] {
  if (selection === "ALL") return [...rows];
  if (selection.size === 0) return [];
  return rows.filter((row) => selection.has(row.sheet));
}

/** Drop removed chips; collapse back to "ALL" when every available type is selected. */
export function pruneVatSheetSelection(
  selection: VatSheetSelection,
  available: readonly string[]
): VatSheetSelection {
  if (selection === "ALL") return "ALL";
  const next = new Set([...selection].filter((name) => available.includes(name)));
  if (vatSheetSelectionIsAll(next, available)) return "ALL";
  if (next.size === selection.size && [...selection].every((name) => next.has(name))) {
    return selection;
  }
  return next;
}

/**
 * Toggle one document-type chip.
 * From "all selected", the first click narrows to that type so the report
 * visibly changes (matching the old tab habit); further clicks add/remove.
 */
export function toggleVatSheetSelection(
  selection: VatSheetSelection,
  sheet: string,
  available: readonly string[]
): VatSheetSelection {
  if (vatSheetSelectionIsAll(selection, available)) {
    return new Set([sheet]);
  }
  const current = new Set(selection);
  if (current.has(sheet)) current.delete(sheet);
  else current.add(sheet);
  if (vatSheetSelectionIsAll(current, available)) return "ALL";
  return current;
}

/** Sheet names to send to Excel export; null means no sheet filter (all types). */
export function vatSheetSelectionExportParam(
  selection: VatSheetSelection,
  available: readonly string[]
): string[] | null {
  if (selection === "ALL" || vatSheetSelectionIsAll(selection, available)) return null;
  return [...selection];
}

export type VatPaidStatus = "unpaid" | "paid";
export type VatFileKind = "invoice" | "receipt";

export type VatRegisterRow = {
  line_key: string;
  report_month: string;
  branch: string;
  side: VatRegisterSide;
  sheet: string;
  source: string;
  source_ref: string | null;
  /**
   * Tax-book date. Purchase parts9 prefers hq_receive.vendor_bill_date
   * (supplier invoice date) over PIMAS.BILLDATE (receive/posting date).
   * Identity for line_key, files, and the tax-period month. Do not replace
   * this with a later display date.
   */
  bill_date: string;
  /**
   * Date printed on the source document (YYYY-MM-DD). Purchase credit notes
   * use hq_receive.credit_notes.vendor_cn_date when the creditor document is
   * recorded. Falls back to bill_date. Independent of the tax-period month.
   */
  document_date?: string | null;
  /** Calendar month of the tax book (derived from bill_date). */
  bill_month?: string | null;
  /** Source document key (purchase: PIMAS BILLNO). Identity for line_key and files. */
  bill_no: string;
  /**
   * Value shown in the เลขที่ column.
   * Purchase inventory: truncated supplier invoice (PIMAS BILLNO). Pay-note NOTENO
   * must not win here; legacy PARTS9 BN###### may still fall back to a leftover
   * invoice in NOTENO when it is not a pay-note stamp.
   */
  display_bill_no: string;
  party_name: string | null;
  party_code: string | null;
  tax_id: string | null;
  /** Set when a purchase bill had no TAX ID of its own. */
  tax_id_status?: VatTaxIdStatus | null;
  tax_id_note?: string | null;
  before_vat: number;
  vat: number;
  after_vat: number;
  /** Book amounts before any accounting override. */
  book_before_vat?: number | null;
  book_vat?: number | null;
  book_after_vat?: number | null;
  /** True when accounting overrode the book total to match the document. */
  amount_overridden?: boolean;
  detail: string | null;
  remark: string | null;
  paid_status: VatPaidStatus;
  paid_on: string | null;
  /** Auto from payment_reminder and/or paid PVMAS (VOUCDATE via PIMAS.NOTENO); read-only in UI. */
  paid_from_reminder: boolean;
  note: string | null;
  /** Explicit document month for accounting (YYYY-MM-01), set by accounting. */
  doc_month?: string | null;
  /** Month that accounting uses for this line. doc_month overrides upload month. */
  accounting_month?: string | null;
  /** First and last evidence upload (any kind), when present. */
  first_uploaded_at?: string | null;
  last_uploaded_at?: string | null;
  /** First invoice upload; drives DOC month when doc_month is unset. */
  first_invoice_uploaded_at?: string | null;
  /** First / last receipt upload timestamps. */
  first_receipt_uploaded_at?: string | null;
  last_receipt_uploaded_at?: string | null;
  /**
   * Receipt tracking date (YYYY-MM-DD). Explicit evidence.receipt_date, else
   * Bangkok calendar day of the first receipt upload.
   */
  receipt_date?: string | null;
  invoice_count: number;
  receipt_count: number;
  /**
   * Opt-in: keep chasing an invoice even when bill_date is before the
   * auto-tracking cutoff (เอกสารเก่าที่ค้างจริง).
   */
  watch_invoice?: boolean;
  /**
   * Opt-in: keep chasing a receipt even when unpaid / paid before the
   * cutoff (or sheet would not auto-queue).
   */
  watch_receipt?: boolean;
  /** Images already attached on the expense bill (expense rows only). */
  expense_image_count?: number;
  /**
   * Online expense (หักจากรายได้ - ค่าธรรมเนียมออนไลน์): the original attachment
   * is the tax invoice, so it counts as the invoice automatically.
   */
  expense_images_as_invoice?: boolean;
  /**
   * General expense: original images staff chose to use as the tax invoice.
   * Counted in place of re-uploading; never duplicates the source file.
   */
  expense_invoice_image_count?: number;
  /** Accounting left this line out of the book. Totals skip it. */
  accounting_unused: boolean;
  /**
   * Source document was cancelled (Parts9 CANCELED=Y). Stays on the book in
   * bill-number order with status ยกเลิก; amounts stay out of tax totals.
   */
  canceled?: boolean;
  /** Issued full invoice that replaces this abbreviated TAD. Totals skip the TAD. */
  full_invoice_docno: string | null;
};

export type VatTaxIdStatus = "registry" | "missing" | "conflict";

/** Label for a purchase TAX ID that accounting must check on the document. */
export function vatTaxIdReviewLabel(
  row: Pick<VatRegisterRow, "tax_id_status">
): string | null {
  if (row.tax_id_status === "conflict") return "เลขภาษีขัดแย้ง";
  if (row.tax_id_status === "missing") return "เลขภาษีไม่ครบ";
  return null;
}

/** True when the source bill / purchase invoice was cancelled. */
export function vatRegisterCanceled(
  row: Pick<VatRegisterRow, "canceled">
): boolean {
  return row.canceled === true;
}

/** Lines that stay visible for sequence but must not enter tax or outstanding sums. */
export function vatRegisterExcludedFromTotals(
  row: Pick<VatRegisterRow, "accounting_unused" | "canceled">
): boolean {
  return row.accounting_unused || vatRegisterCanceled(row);
}

export type VatRegisterFile = {
  id: string;
  kind: VatFileKind;
  url: string;
  content_type: string | null;
  uploaded_at: string;
};

export type VatExpenseImage = {
  name: string;
  url: string;
};

/** Same string Postgres md5() hashes for vw_vat_register.line_key. */
export function vatLineKey(parts: {
  branch: string;
  side: string;
  sheet: string;
  billNo: string;
  billDate: string;
  sourceRef?: string | null;
}): string {
  const raw = [
    parts.branch,
    parts.side,
    parts.sheet,
    parts.billNo,
    parts.billDate,
    parts.sourceRef ?? "",
  ].join("|");
  return createHash("md5").update(raw, "utf8").digest("hex");
}

/** Purchase tax-invoice column when neither NOTENO nor BILLNO is available. */
export const VAT_MISSING_TAX_INVOICE_NO = "ไม่มีเลขที่ใบกำกับ";

/** Legacy HQ-receive PARTS9 key: BN + Buddhist YYMM + 5-digit seq (not pay-note BN-…). */
export function isLegacyParts9Bn(billNo: string | null | undefined): boolean {
  const s = (billNo ?? "").trim().toUpperCase();
  return s.length === 11 && s.startsWith("BN") && /^\d{9}$/.test(s.slice(2));
}

/** Pay-notes / ใบวางบิล stamps in PIMAS.NOTENO (not a supplier tax invoice). */
export function looksLikePayNoteNoteno(noteNo: string | null | undefined): boolean {
  const n = (noteNo ?? "").trim().toUpperCase();
  return n.startsWith("BN-") || n.startsWith("BIL-");
}

/**
 * Creditor tax invoice for the purchase เลขที่ column.
 *
 * Modern HQ-receive: PIMAS.BILLNO is the truncated supplier invoice; NOTENO is
 * pay-notes-owned and must not become เลขที่ (that produced
 * `BIL-H-…` main + `BN D-H-…` sub after #380/#381).
 *
 * Legacy PARTS9 BN######: BILLNO is the KCW id; use leftover NOTENO only when it
 * is not a pay-note stamp. bill_no stays the source key for identity/files.
 */
export function purchaseTaxInvoiceDisplay(
  noteNo: string | null | undefined,
  billNo?: string | null
): string {
  const bill = (billNo ?? "").trim();
  const note = (noteNo ?? "").trim();
  if (isLegacyParts9Bn(bill)) {
    if (note && !looksLikePayNoteNoteno(note)) return note;
    if (bill) return bill;
    return VAT_MISSING_TAX_INVOICE_NO;
  }
  if (bill) return bill;
  if (note && !looksLikePayNoteNoteno(note)) return note;
  return VAT_MISSING_TAX_INVOICE_NO;
}

/**
 * Show a BN subtitle only for legacy PARTS9 BN###### rows whose เลขที่ is the
 * supplier invoice (not the BN itself). Modern BILLNO is already the invoice.
 */
export function purchaseShowsBnRef(
  row: Pick<VatRegisterRow, "side" | "source" | "bill_no" | "display_bill_no">
): boolean {
  if (row.side !== "purchase" || row.source === "expense") return false;
  const bill = row.bill_no.trim();
  const display = row.display_bill_no.trim();
  if (!isLegacyParts9Bn(bill)) return false;
  return bill !== "" && display !== "" && display !== bill;
}

/**
 * Purchase tax-book sheet from PIMAS BOOKNO (same mapping as vw_vat_register).
 * Returns null when the book is not in the VAT purchase sheets.
 */
export function purchaseVatSheetFromBookno(
  bookno: string | null | undefined
): "เครดิต" | "สด" | "ลดหนี้ซื้อ" | "เพิ่มหนี้ซื้อ" | "Unknown" | null {
  const raw = String(bookno ?? "").trim().replace(/\.0$/, "");
  if (!raw) return "Unknown";
  if (raw === "1" || raw === "1_0") return "เครดิต";
  if (raw === "2" || raw === "2_0") return "สด";
  if (raw === "5" || raw === "5_0") return "ลดหนี้ซื้อ";
  if (raw === "6" || raw === "6_0") return "เพิ่มหนี้ซื้อ";
  return null;
}

/**
 * Auto-heal only when the current line has no files and exactly one orphan key
 * shares the bill. Used by unit tests; SQL heal_vat_line_evidence enforces the
 * same uniqueness rule against live orphans.
 */
export function pickVatEvidenceHealSource(input: {
  targetHasFiles: boolean;
  orphanKeys: readonly string[];
}): string | null {
  if (input.targetHasFiles) return null;
  const keys = [...new Set(input.orphanKeys.filter((key) => Boolean(key)))];
  return keys.length === 1 ? keys[0]! : null;
}

/** Notebook reporting month: Bangkok today minus 10 days. */
export function vatReportingMonth(now = new Date()): string {
  const [year, month, day] = bangkokTodayIso(now).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - 10);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/**
 * Doc-month view assignment from an evidence upload timestamp.
 * Same rule as vatReportingMonth: upload on 1–10 of a month belongs to the prior month.
 */
export function vatUploadDocMonth(uploadedAt: Date | string): string {
  return vatReportingMonth(
    typeof uploadedAt === "string" ? new Date(uploadedAt) : uploadedAt
  );
}

/**
 * Sheets whose DOC-view month follows bill_date (not upload −10 days).
 * Includes generated TAR/CNTAR/TO and abbreviated TAD family tax invoices.
 */
export const VAT_GENERATED_ACCT_SHEETS = new Set([
  "TAR",
  "CNTAR",
  "3TAR",
  "3CNTAR",
  "TO",
  "TAD",
  "3TAD",
  "CNTAD",
  "3CNTAD",
]);

/**
 * Month used in the “ตามเดือนที่ส่งบัญชี” view (YYYY-MM).
 * Priority: explicit doc_month → bill month for TAR/TO/TAD family →
 * first invoice upload −10 days. Receipt uploads never set DOC month.
 */
export function vatAccountingMonth(input: {
  docMonth?: string | null;
  /** Prefer invoice upload time; receipt-only timestamps must not be passed. */
  uploadedAt?: string | Date | null;
  billDate: string;
  sheet: string;
  /** Kept for callers; TAD* already uses bill month regardless of issued TO. */
  issuedFullInvoice?: boolean;
}): string | null {
  const doc = input.docMonth?.trim();
  if (doc) return doc.slice(0, 7);
  if (
    VAT_GENERATED_ACCT_SHEETS.has(input.sheet) ||
    input.issuedFullInvoice === true
  ) {
    const bill = input.billDate.trim();
    return bill.length >= 7 ? bill.slice(0, 7) : null;
  }
  if (input.uploadedAt) return vatUploadDocMonth(input.uploadedAt);
  return null;
}

/** YYYY-MM-DD tracking date from an upload timestamp (Bangkok calendar day). */
export function vatReceiptDateFromUpload(
  uploadedAt: Date | string | null | undefined
): string | null {
  if (!uploadedAt) return null;
  const date = typeof uploadedAt === "string" ? new Date(uploadedAt) : uploadedAt;
  if (Number.isNaN(date.getTime())) return null;
  // Asia/Bangkok = UTC+7 year-round (no DST).
  const bkk = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  const y = bkk.getUTCFullYear();
  const m = String(bkk.getUTCMonth() + 1).padStart(2, "0");
  const d = String(bkk.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Explicit receipt_date wins; else Bangkok day of first receipt upload. */
export function resolveVatReceiptDate(input: {
  receiptDate?: string | null;
  firstReceiptUploadedAt?: string | Date | null;
}): string | null {
  const explicit = input.receiptDate?.trim();
  if (explicit && /^\d{4}-\d{2}-\d{2}/.test(explicit)) {
    return explicit.slice(0, 10);
  }
  return vatReceiptDateFromUpload(input.firstReceiptUploadedAt);
}

/** Split an inclusive (after-VAT) total the same way as a printed 7% tax bill. */
export function splitInclusiveVat(afterVat: number): {
  before: number;
  vat: number;
  after: number;
} {
  const after = Math.round((Number.isFinite(afterVat) ? afterVat : 0) * 100) / 100;
  const vat = Math.round(after * (7 / 107) * 100) / 100;
  const before = Math.round((after - vat) * 100) / 100;
  return { before, vat, after };
}

export function monthStartIso(month: string): string {
  return `${month}-01`;
}

/** Last calendar day of the month that monthStartIso (YYYY-MM-01) begins. */
export function monthEndIso(monthStart: string): string {
  const [year, month] = monthStart.slice(0, 7).split("-").map(Number);
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${monthStart.slice(0, 7)}-${String(last).padStart(2, "0")}`;
}

/** Sales and purchase books open the shared bill dialog. Expense rows do not. */
export function vatBillDrill(row: {
  source: string;
  side: VatRegisterSide;
  sheet: string;
  bill_no: string;
}): { billno: string; docType?: string; source: "sales" | "purchase" } | null {
  if (row.source === "expense" || row.source === "to_bill" || row.bill_no.trim() === "") {
    return null;
  }
  if (row.side === "purchase") return { billno: row.bill_no, source: "purchase" };
  return { billno: row.bill_no, docType: row.sheet, source: "sales" };
}

export function compareSheets(a: string, b: string): number {
  const ia = VAT_SHEET_ORDER.indexOf(a as (typeof VAT_SHEET_ORDER)[number]);
  const ib = VAT_SHEET_ORDER.indexOf(b as (typeof VAT_SHEET_ORDER)[number]);
  const ra = ia === -1 ? VAT_SHEET_ORDER.length : ia;
  const rb = ib === -1 ? VAT_SHEET_ORDER.length : ib;
  if (ra !== rb) return ra - rb;
  return a.localeCompare(b, "th");
}

/** Document date shown on the register and Excel. Tax-book identity stays on bill_date. */
export function vatDocumentDate(
  row: Pick<VatRegisterRow, "bill_date"> & { document_date?: string | null }
): string {
  const doc = row.document_date?.trim() ?? "";
  if (/^\d{4}-\d{2}-\d{2}/.test(doc)) return doc.slice(0, 10);
  return (row.bill_date ?? "").slice(0, 10);
}

/** Tax-period month (YYYY-MM) from the book month, else the tax-book date. */
export function vatTaxPeriodMonth(
  row: Pick<VatRegisterRow, "bill_date"> & { report_month?: string | null }
): string {
  const report = row.report_month?.trim() ?? "";
  if (report.length >= 7) return report.slice(0, 7);
  return (row.bill_date ?? "").slice(0, 7);
}

/**
 * Overlay creditor credit-note dates onto purchase rows.
 * bill_date, report_month, and line_key stay unchanged.
 */
export function applyPurchaseCreditNoteDates<
  T extends {
    side: string;
    source: string;
    bill_no: string;
    document_date?: string | null;
  },
>(rows: T[], dates: ReadonlyMap<string, string>): T[] {
  if (dates.size === 0) return rows;
  return rows.map((row) => {
    if (row.side !== "purchase" || row.source === "expense") return row;
    const vendor = dates.get(row.bill_no.trim().toUpperCase());
    if (!vendor || !/^\d{4}-\d{2}-\d{2}/.test(vendor)) return row;
    return { ...row, document_date: vendor.slice(0, 10) };
  });
}

/** Book line order: document date, then bill number (numeric-aware). */
export function compareVatRegisterRows(
  a: Pick<VatRegisterRow, "bill_date" | "bill_no"> & { document_date?: string | null },
  b: Pick<VatRegisterRow, "bill_date" | "bill_no"> & { document_date?: string | null }
): number {
  const dateA = vatDocumentDate(a);
  const dateB = vatDocumentDate(b);
  if (dateA !== dateB) return dateA < dateB ? -1 : 1;
  return a.bill_no.localeCompare(b.bill_no, "th", {
    numeric: true,
    sensitivity: "base",
  });
}

/** Sales credit books, including the branch 3-prefix, plus purchase credit. */
const CREDIT_PAYMENT_SHEETS = new Set([
  "TD",
  "3TD",
  "TAD",
  "3TAD",
  "CNTAD",
  "3CNTAD",
  "เครดิต",
]);

export function vatTracksPayment(sheet: string): boolean {
  return CREDIT_PAYMENT_SHEETS.has(sheet);
}

/** Sales TD (including branch 3TD) and purchase credit need both documents. */
const RECEIPT_REQUIRED_SHEETS = new Set(["TD", "3TD", "เครดิต"]);

export function vatRequiresReceipt(sheet: string): boolean {
  return RECEIPT_REQUIRED_SHEETS.has(sheet);
}

type VatInvoiceCountRow = {
  invoice_count: number;
  expense_image_count?: number;
  expense_images_as_invoice?: boolean;
  expense_invoice_image_count?: number;
};

/**
 * Original expense images that act as the tax invoice: every image on an online
 * expense, or the images staff picked on a general expense.
 */
export function vatExpenseInvoiceImages(row: VatInvoiceCountRow): number {
  const images = row.expense_image_count ?? 0;
  if (row.expense_images_as_invoice) return images;
  return Math.min(Math.max(row.expense_invoice_image_count ?? 0, 0), images);
}

/** Invoices that count toward completeness: uploads plus original expense images used as the invoice. */
export function vatInvoiceCount(row: VatInvoiceCountRow): number {
  return row.invoice_count + vatExpenseInvoiceImages(row);
}

/**
 * Purchase tax invoice for DOC month: uploaded invoice files, online-fee expense
 * images, or general expense images staff marked as the invoice.
 */
export function vatPurchaseHasTaxInvoice(row: VatInvoiceCountRow): boolean {
  return vatInvoiceCount(row) > 0;
}

export const VAT_DOC_MONTH_REQUIRES_INVOICE =
  "ยังไม่มีใบกำกับภาษี — อัปโหลดหรือยืนยันรูปเป็นใบกำกับก่อนตั้งเดือนส่งบัญชี";

/** Explicit DOC month is allowed for sales always; purchase needs a tax invoice. Clearing is always ok. */
export function vatCanSetDocMonth(
  row: { side: string } & VatInvoiceCountRow,
  docMonth: string | null | undefined
): boolean {
  if (!docMonth) return true;
  if (row.side !== "purchase") return true;
  return vatPurchaseHasTaxInvoice(row);
}

/**
 * DOC view / Excel ส่งบัญชี: purchase lines without a tax invoice stay out
 * (even when doc_month was set by hand). Sales unchanged.
 */
export function vatIncludeInAccountingBook(
  row: { side: string } & VatInvoiceCountRow
): boolean {
  if (row.side !== "purchase") return true;
  return vatPurchaseHasTaxInvoice(row);
}

/** Document column text: invoices (uploaded or original images), else unused original images, else none. */
export function vatInvoiceLabel(row: VatInvoiceCountRow): string {
  const invoices = vatInvoiceCount(row);
  if (invoices > 0) return `ใบกำกับ ${invoices}`;
  const images = row.expense_image_count ?? 0;
  if (images > 0) return `มีรูปเอกสาร ${images}`;
  return "ยังไม่มีเอกสาร";
}

export function vatDocumentsComplete(row: {
  sheet: string;
  invoice_count: number;
  receipt_count: number;
  expense_image_count?: number;
  expense_images_as_invoice?: boolean;
  expense_invoice_image_count?: number;
}): boolean {
  if (vatInvoiceCount(row) === 0) return false;
  if (!vatRequiresReceipt(row.sheet)) return true;
  return row.receipt_count > 0;
}

/**
 * Auto document-tracking starts here (1 พ.ย. 2569). Pre-cutoff bills stay out
 * of the queue unless staff set watch_invoice / watch_receipt.
 */
export const VAT_DOC_TRACK_FROM = "2026-11-01";

/**
 * How far back the outstanding API looks for bills paid on/after the cutoff
 * (credit terms can span months before Nov).
 */
export const VAT_DOC_TRACK_RECEIPT_LOOKBACK = "2026-01-01";

/**
 * Split an inclusive date range into calendar-month windows.
 * One wide `fn_vat_register_json` call (e.g. Jan→today) hits PostgREST's
 * ~8s statement timeout; month-sized windows stay under ~2s each.
 */
export function vatDocTrackingMonthWindows(
  from: string,
  to: string
): Array<{ from: string; to: string }> {
  const start = from.slice(0, 10);
  const end = to.slice(0, 10);
  if (!start || !end || start > end) return [];

  const windows: Array<{ from: string; to: string }> = [];
  let cursor = monthStartIso(start.slice(0, 7));
  while (cursor <= end) {
    const monthEnd = monthEndIso(cursor);
    const winFrom = cursor < start ? start : cursor;
    const winTo = monthEnd < end ? monthEnd : end;
    windows.push({ from: winFrom, to: winTo });
    const [year, month] = cursor.slice(0, 7).split("-").map(Number);
    cursor =
      month === 12
        ? `${year + 1}-01-01`
        : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  }
  return windows;
}

type VatDocTrackRow = Pick<
  VatRegisterRow,
  | "bill_date"
  | "sheet"
  | "invoice_count"
  | "receipt_count"
  | "paid_status"
  | "paid_on"
  | "watch_invoice"
  | "watch_receipt"
  | "accounting_unused"
  | "canceled"
  | "expense_image_count"
  | "expense_images_as_invoice"
  | "expense_invoice_image_count"
  | "full_invoice_docno"
  | "source"
>;

/** True when this line still needs an invoice in the tracking queue. */
export function vatInvoiceOutstanding(
  row: VatDocTrackRow,
  cutoff: string = VAT_DOC_TRACK_FROM
): boolean {
  if (row.accounting_unused || vatRegisterCanceled(row)) return false;
  if (row.source === "to_bill" || row.full_invoice_docno) return false;
  if (vatInvoiceCount(row) > 0) return false;
  if (row.watch_invoice) return true;
  return row.bill_date.slice(0, 10) >= cutoff;
}

/**
 * True when this line still needs a receipt in the tracking queue.
 * Auto: sheet requires receipt, paid, paid_on >= cutoff.
 * Opt-in: watch_receipt (even if unpaid / paid earlier).
 */
export function vatReceiptOutstanding(
  row: VatDocTrackRow,
  cutoff: string = VAT_DOC_TRACK_FROM
): boolean {
  if (row.accounting_unused || vatRegisterCanceled(row)) return false;
  if (!vatRequiresReceipt(row.sheet)) return false;
  if (row.receipt_count > 0) return false;
  if (row.watch_receipt) return true;
  if (row.paid_status !== "paid") return false;
  const paidOn = row.paid_on?.slice(0, 10) ?? "";
  return paidOn !== "" && paidOn >= cutoff;
}

export function vatDocTrackingOutstanding(
  row: VatDocTrackRow,
  cutoff: string = VAT_DOC_TRACK_FROM
): boolean {
  return vatInvoiceOutstanding(row, cutoff) || vatReceiptOutstanding(row, cutoff);
}

/**
 * True when the line is in the queue only because staff opted in via
 * watch_invoice / watch_receipt (not the Nov-2569 auto rules).
 */
export function vatDocTrackingManualOnly(
  row: VatDocTrackRow,
  cutoff: string = VAT_DOC_TRACK_FROM
): boolean {
  if (!vatDocTrackingOutstanding(row, cutoff)) return false;
  const autoInvoice = vatInvoiceOutstanding(
    { ...row, watch_invoice: false },
    cutoff
  );
  const autoReceipt = vatReceiptOutstanding(
    { ...row, watch_receipt: false },
    cutoff
  );
  return !autoInvoice && !autoReceipt;
}

export type VatDocTrackKind = "invoice" | "receipt";

export type VatDocTrackingSummary = {
  /** Distinct outstanding lines (invoice and/or receipt). */
  total: number;
  /** Lines still missing an invoice (may also miss a receipt). */
  missingInvoice: number;
  /** Lines still missing a receipt (may also miss an invoice). */
  missingReceipt: number;
  invoiceOnly: number;
  receiptOnly: number;
  both: number;
  /** Opt-in watch rows that would not auto-queue. */
  manualOnly: number;
};

/** Split the tracking queue into invoice / receipt / manual buckets. */
export function summarizeVatDocTracking(
  rows: readonly VatDocTrackRow[],
  cutoff: string = VAT_DOC_TRACK_FROM
): VatDocTrackingSummary {
  let total = 0;
  let missingInvoice = 0;
  let missingReceipt = 0;
  let invoiceOnly = 0;
  let receiptOnly = 0;
  let both = 0;
  let manualOnly = 0;
  for (const row of rows) {
    const mi = vatInvoiceOutstanding(row, cutoff);
    const mr = vatReceiptOutstanding(row, cutoff);
    if (!mi && !mr) continue;
    total += 1;
    if (mi) missingInvoice += 1;
    if (mr) missingReceipt += 1;
    if (mi && mr) both += 1;
    else if (mi) invoiceOnly += 1;
    else receiptOnly += 1;
    if (vatDocTrackingManualOnly(row, cutoff)) manualOnly += 1;
  }
  return {
    total,
    missingInvoice,
    missingReceipt,
    invoiceOnly,
    receiptOnly,
    both,
    manualOnly,
  };
}

export function filterVatDocTrackingRows(
  rows: readonly VatRegisterRow[],
  input: {
    kind?: VatDocTrackKind | "ALL";
    query?: string;
    cutoff?: string;
  } = {}
): VatRegisterRow[] {
  const cutoff = input.cutoff ?? VAT_DOC_TRACK_FROM;
  const kind = input.kind ?? "ALL";
  const query = input.query ?? "";
  return rows.filter((row) => {
    if (!vatRegisterMatchesQuery(row, query)) return false;
    const missingInvoice = vatInvoiceOutstanding(row, cutoff);
    const missingReceipt = vatReceiptOutstanding(row, cutoff);
    if (kind === "invoice") return missingInvoice;
    if (kind === "receipt") return missingReceipt;
    return missingInvoice || missingReceipt;
  });
}

export type VatPartyGroup = {
  partyKey: string;
  partyName: string;
  rows: VatRegisterRow[];
};

/** Group outstanding lines by counterparty for the tracking tab. */
export function groupVatRowsByParty(
  rows: readonly VatRegisterRow[]
): VatPartyGroup[] {
  const groups = new Map<string, VatPartyGroup>();
  for (const row of rows) {
    const name = row.party_name?.trim() || "ไม่ระบุคู่ค้า";
    const code = row.party_code?.trim() || "";
    const partyKey = `${code}|${name}`.toLowerCase();
    const existing = groups.get(partyKey);
    if (existing) {
      existing.rows.push(row);
    } else {
      groups.set(partyKey, { partyKey, partyName: name, rows: [row] });
    }
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      rows: [...group.rows].sort(compareVatRegisterRows),
    }))
    .sort((a, b) =>
      a.partyName.localeCompare(b.partyName, "th", { sensitivity: "base" })
    );
}

export type VatRegisterKpiKey =
  | "missing_receipt"
  | "missing_invoice"
  | "unpaid"
  | "complete";

export type VatRegisterKpi = {
  total: number;
  missingReceipts: number;
  missingReceiptAmount: number;
  missingInvoices: number;
  missingInvoiceAmount: number;
  unpaid: number;
  unpaidAmount: number;
  complete: number;
  /** Rounded percent of lines that have the documents that sheet requires. */
  completePct: number;
};

type VatRegisterKpiRow = Pick<
  VatRegisterRow,
  | "sheet"
  | "invoice_count"
  | "receipt_count"
  | "paid_status"
  | "after_vat"
  | "expense_image_count"
  | "expense_images_as_invoice"
  | "expense_invoice_image_count"
>;

export function vatRegisterKpiMatch(
  row: Pick<
    VatRegisterRow,
    | "sheet"
    | "invoice_count"
    | "receipt_count"
    | "paid_status"
    | "expense_image_count"
    | "expense_images_as_invoice"
    | "expense_invoice_image_count"
  >,
  key: VatRegisterKpiKey
): boolean {
  switch (key) {
    case "missing_receipt":
      return vatRequiresReceipt(row.sheet) && row.receipt_count === 0;
    case "missing_invoice":
      return vatInvoiceCount(row) === 0;
    case "unpaid":
      return vatTracksPayment(row.sheet) && row.paid_status !== "paid";
    case "complete":
      return vatDocumentsComplete(row);
  }
}

/** Bill number, partner, or tax id. A blank query matches every line. */
export function vatRegisterMatchesQuery(
  row: Pick<
    VatRegisterRow,
    "bill_no" | "display_bill_no" | "party_name" | "party_code" | "tax_id"
  > & { full_invoice_docno?: string | null },
  query: string
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    row.display_bill_no,
    row.bill_no,
    row.party_name,
    row.party_code,
    row.tax_id,
    row.full_invoice_docno,
  ].some((value) => value?.toLowerCase().includes(needle));
}

export type IssuedFullInvoice = {
  tad_billno: string;
  docno: string;
  customer_name: string;
  tax_id: string;
  before_vat: number;
  vat: number;
  after_vat: number;
  /**
   * Issue date on the TO (informational). Synthetic TO rows always use the
   * parent TAD bill_date for line_key / DOC month — TO follows TAD.
   */
  bill_date?: string | null;
};

export function fullInvoiceLineKey(docno: string, billDate: string, branch = "HQ"): string {
  return vatLineKey({
    branch,
    side: "sales",
    sheet: "TO",
    billNo: docno.trim().toUpperCase(),
    billDate: billDate.slice(0, 10),
    sourceRef: null,
  });
}

/** Issued TO lines already have the tax invoice in to_bill — no file upload. */
export function isIssuedToBill(
  row: Pick<VatRegisterRow, "source" | "sheet"> | { source: string; sheet: string }
): boolean {
  return row.source === "to_bill" || row.sheet === "TO";
}

/** TAD remark / TO remark helpers for pairing. */
export function tadRefFromToRemark(remark: string | null | undefined): string | null {
  const match = /^อ้างอิง\s+(TAD\S+)/i.exec((remark ?? "").trim());
  return match ? match[1].toUpperCase() : null;
}

/**
 * Abbreviated TAD stays on screen, marked unused, and the issued TO is the line
 * that counts. TO always inherits the TAD bill_date and accounting month (DOC
 * view follows TAD).
 */
export function applyIssuedFullInvoices(
  rows: VatRegisterRow[],
  invoices: IssuedFullInvoice[]
): VatRegisterRow[] {
  const byTad = new Map<string, IssuedFullInvoice>();
  for (const invoice of invoices) {
    const tad = invoice.tad_billno.trim().toUpperCase();
    const docno = invoice.docno.trim().toUpperCase();
    if (!tad.startsWith("TAD") || !/^TO\d{4}-\d{3,}$/.test(docno)) continue;
    byTad.set(tad, { ...invoice, tad_billno: tad, docno });
  }
  const out: VatRegisterRow[] = [];
  for (const row of rows) {
    const invoice =
      row.side === "sales" && row.sheet === "TAD"
        ? byTad.get(row.bill_no.trim().toUpperCase())
        : undefined;
    if (!invoice) {
      out.push({ ...row, full_invoice_docno: row.full_invoice_docno ?? null });
      continue;
    }
    const tadNo = row.bill_no.trim().toUpperCase();
    // DOC / line identity follow the TAD date, not the TO issue date.
    const billDate = row.bill_date.slice(0, 10);
    const billMonth = row.bill_month ?? monthStartIso(billDate.slice(0, 7));
    const acctYm = vatAccountingMonth({
      docMonth: row.doc_month,
      billDate,
      sheet: "TAD",
      issuedFullInvoice: true,
    });
    const accountingMonth = acctYm ? monthStartIso(acctYm) : billMonth;
    out.push({
      ...row,
      bill_month: billMonth,
      accounting_month: accountingMonth,
      accounting_unused: true,
      full_invoice_docno: invoice.docno,
    });
    out.push({
      line_key: fullInvoiceLineKey(invoice.docno, billDate, row.branch),
      report_month: row.report_month,
      bill_month: billMonth,
      branch: row.branch,
      side: "sales",
      sheet: "TO",
      source: "to_bill",
      source_ref: null,
      bill_date: billDate,
      bill_no: invoice.docno,
      display_bill_no: invoice.docno,
      party_name: invoice.customer_name.trim() || null,
      party_code: null,
      tax_id: invoice.tax_id.trim() || null,
      before_vat: invoice.before_vat,
      vat: invoice.vat,
      after_vat: invoice.after_vat,
      detail: row.detail,
      remark: `อ้างอิง ${tadNo}`,
      paid_status: "unpaid",
      paid_on: null,
      paid_from_reminder: false,
      note: null,
      doc_month: row.doc_month ?? null,
      accounting_month: accountingMonth,
      first_uploaded_at: null,
      last_uploaded_at: null,
      first_invoice_uploaded_at: null,
      first_receipt_uploaded_at: null,
      last_receipt_uploaded_at: null,
      receipt_date: null,
      // The issued to_bill.invoices row is the tax invoice; no upload needed.
      invoice_count: 1,
      receipt_count: 0,
      accounting_unused: false,
      canceled: false,
      full_invoice_docno: null,
    });
  }
  return out;
}

export type VatRegisterMoneyTotals = {
  before: number;
  vat: number;
  after: number;
  /** Lines accounting still uses. */
  used: number;
  /** Lines marked accounting-unused. They stay on screen and stay out of the sums. */
  unused: number;
};

/** Money totals for the lines accounting uses. Unused lines are counted, not summed. */
export function summarizeVatRegisterMoney(
  rows: Pick<
    VatRegisterRow,
    "before_vat" | "vat" | "after_vat" | "accounting_unused" | "canceled"
  >[]
): VatRegisterMoneyTotals {
  const totals: VatRegisterMoneyTotals = {
    before: 0,
    vat: 0,
    after: 0,
    used: 0,
    unused: 0,
  };
  for (const row of rows) {
    if (vatRegisterCanceled(row)) {
      if (row.accounting_unused) totals.unused += 1;
      continue;
    }
    if (row.accounting_unused) {
      totals.unused += 1;
      continue;
    }
    totals.used += 1;
    totals.before += row.before_vat;
    totals.vat += row.vat;
    totals.after += row.after_vat;
  }
  return totals;
}

type VatRegisterListRow = Pick<
  VatRegisterRow,
  | "bill_no"
  | "display_bill_no"
  | "bill_date"
  | "document_date"
  | "party_name"
  | "party_code"
  | "tax_id"
  | "accounting_unused"
  | "canceled"
  | "sheet"
  | "invoice_count"
  | "receipt_count"
  | "paid_status"
  | "expense_image_count"
  | "expense_images_as_invoice"
  | "expense_invoice_image_count"
  | "first_uploaded_at"
  | "last_uploaded_at"
>;

/** Inclusive document-date window. Empty from/to means unbounded on that side. */
export function vatRegisterInDateRange(
  row: Pick<VatRegisterRow, "bill_date"> & { document_date?: string | null },
  dateFrom?: string | null,
  dateTo?: string | null
): boolean {
  const day = vatDocumentDate(row);
  if (!day) return !dateFrom && !dateTo;
  const from = dateFrom?.slice(0, 10) ?? "";
  const to = dateTo?.slice(0, 10) ?? "";
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
}

/** Earliest / latest non-empty upload timestamps (ISO). */
export function mergeVatUploadedBounds(
  ...times: Array<string | null | undefined>
): { first: string | null; last: string | null } {
  let first: string | null = null;
  let last: string | null = null;
  for (const raw of times) {
    if (typeof raw !== "string") continue;
    const value = raw.trim();
    if (!value) continue;
    if (first == null || value < first) first = value;
    if (last == null || value > last) last = value;
  }
  return { first, last };
}

/**
 * Inclusive evidence-upload window. Empty from/to means unbounded on that side.
 * Uses [first_uploaded_at, last_uploaded_at] so a late re-upload still matches.
 * Rows with no upload timestamp are excluded once either bound is set.
 */
export function vatRegisterInUploadDateRange(
  row: Pick<VatRegisterRow, "first_uploaded_at" | "last_uploaded_at">,
  uploadFrom?: string | null,
  uploadTo?: string | null
): boolean {
  const from = uploadFrom?.slice(0, 10) ?? "";
  const to = uploadTo?.slice(0, 10) ?? "";
  if (!from && !to) return true;
  const first = row.first_uploaded_at?.slice(0, 10) ?? "";
  const last =
    row.last_uploaded_at?.slice(0, 10) ||
    row.first_uploaded_at?.slice(0, 10) ||
    "";
  if (!first && !last) return false;
  const start = first || last;
  const end = last || first;
  if (from && end < from) return false;
  if (to && start > to) return false;
  return true;
}

/** Extra list filter for accounting-use checkbox (บัญชีใช้ / บัญชีไม่ใช้). */
export type VatAccountUseFilter = "ALL" | "USED" | "UNUSED";

/**
 * Search narrows the list. A status chip then keeps in-use lines in that group.
 * A search still returns unused lines, so a bill can be found and marked again.
 * accountUse further narrows by the accounting-unused checkbox without changing sums.
 * When omitted, accountUse is ALL (UI defaults to USED separately so totals can still
 * count unused lines outside the list filter).
 */
export function filterVatRegisterRows<T extends VatRegisterListRow>(
  rows: T[],
  input: {
    query: string;
    kpi: VatRegisterKpiKey | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    uploadFrom?: string | null;
    uploadTo?: string | null;
    accountUse?: VatAccountUseFilter | null;
  }
): T[] {
  const accountUse = input.accountUse ?? "ALL";
  const matched = rows.filter((row) => {
    if (!vatRegisterInDateRange(row, input.dateFrom, input.dateTo)) return false;
    if (!vatRegisterInUploadDateRange(row, input.uploadFrom, input.uploadTo)) return false;
    if (!vatRegisterMatchesQuery(row, input.query)) return false;
    // Cancelled bills stay on the default "บัญชีใช้" list so the bill sequence
    // does not skip, even when staff also marked the line unused.
    if (
      accountUse === "USED" &&
      row.accounting_unused &&
      !vatRegisterCanceled(row)
    ) {
      return false;
    }
    if (accountUse === "UNUSED" && !row.accounting_unused) return false;
    return true;
  });
  const kpi = input.kpi;
  if (kpi == null) return matched;
  const searching = input.query.trim() !== "";
  return matched.filter(
    (row) =>
      (searching && (row.accounting_unused || vatRegisterCanceled(row))) ||
      (!row.accounting_unused &&
        !vatRegisterCanceled(row) &&
        vatRegisterKpiMatch(row, kpi))
  );
}

/** Counts and net amounts for the lines currently in view. */
export function summarizeVatRegister(rows: VatRegisterKpiRow[]): VatRegisterKpi {
  const summary: VatRegisterKpi = {
    total: rows.length,
    missingReceipts: 0,
    missingReceiptAmount: 0,
    missingInvoices: 0,
    missingInvoiceAmount: 0,
    unpaid: 0,
    unpaidAmount: 0,
    complete: 0,
    completePct: 0,
  };

  for (const row of rows) {
    if (vatRegisterKpiMatch(row, "missing_receipt")) {
      summary.missingReceipts += 1;
      summary.missingReceiptAmount += row.after_vat;
    }
    if (vatRegisterKpiMatch(row, "missing_invoice")) {
      summary.missingInvoices += 1;
      summary.missingInvoiceAmount += row.after_vat;
    }
    if (vatRegisterKpiMatch(row, "unpaid")) {
      summary.unpaid += 1;
      summary.unpaidAmount += row.after_vat;
    }
    if (vatRegisterKpiMatch(row, "complete")) {
      summary.complete += 1;
    }
  }

  summary.completePct =
    rows.length === 0 ? 0 : Math.round((summary.complete / rows.length) * 100);
  return summary;
}
