import type { SupabaseClient } from "@supabase/supabase-js";

import { isOnlineFeeDeductionPayment } from "@/lib/expense/pv-issue";
import { creditorIdentity } from "@/lib/po/creditor";

import { bangkokTodayIso } from "@/lib/bi/sales-periods";

import { displayInvoiceCount } from "./generated-bill";
import { loadPurchaseTaxIds } from "./purchase-tax-id";
import {
  applyIssuedFullInvoices,
  applyPurchaseCreditNoteDates,
  fullInvoiceLineKey,
  mergeVatUploadedBounds,
  monthEndIso,
  monthStartIso,
  purchaseTaxInvoiceDisplay,
  VAT_DOC_TRACK_FROM,
  VAT_DOC_TRACK_RECEIPT_LOOKBACK,
  vatDocTrackingMonthWindows,
  vatDocTrackingOutstanding,
  vatIncludeInAccountingBook,
  vatLineKey,
  vatPurchaseHasTaxInvoice,
  type IssuedFullInvoice,
  type VatPaidStatus,
  type VatRegisterRow,
  type VatRegisterSide,
} from "./register";

function asNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return String(value);
}

function asNullable(value: unknown): string | null {
  const text = asString(value).trim();
  return text === "" ? null : text;
}

function mapVatRegisterRow(row: Record<string, unknown>): VatRegisterRow {
  const status: VatPaidStatus =
    asString(row.paid_status) === "paid" ? "paid" : "unpaid";
  return {
    line_key: asString(row.line_key),
    report_month: asString(row.report_month).slice(0, 10),
    bill_month: row.bill_month ? asString(row.bill_month).slice(0, 10) : null,
    branch: asString(row.branch),
    side: asString(row.side) === "purchase" ? "purchase" : "sales",
    sheet: asString(row.sheet),
    source: asString(row.source),
    source_ref: asNullable(row.source_ref),
    bill_date: asString(row.bill_date).slice(0, 10),
    document_date: row.document_date
      ? asString(row.document_date).slice(0, 10)
      : null,
    bill_no: asString(row.bill_no),
    display_bill_no: asString(row.display_bill_no),
    party_name: asNullable(row.party_name),
    party_code: asNullable(row.party_code),
    tax_id: asNullable(row.tax_id),
    before_vat: asNumber(row.before_vat),
    vat: asNumber(row.vat),
    after_vat: asNumber(row.after_vat),
    book_before_vat:
      row.book_before_vat == null ? asNumber(row.before_vat) : asNumber(row.book_before_vat),
    book_vat: row.book_vat == null ? asNumber(row.vat) : asNumber(row.book_vat),
    book_after_vat:
      row.book_after_vat == null ? asNumber(row.after_vat) : asNumber(row.book_after_vat),
    amount_overridden: row.amount_overridden === true,
    detail: asNullable(row.detail),
    remark: asNullable(row.remark),
    paid_status: status,
    paid_on: row.paid_on ? asString(row.paid_on).slice(0, 10) : null,
    paid_from_reminder: row.paid_from_reminder === true,
    note: asNullable(row.note),
    doc_month: row.doc_month ? asString(row.doc_month).slice(0, 10) : null,
    accounting_month: row.accounting_month
      ? asString(row.accounting_month).slice(0, 10)
      : null,
    first_uploaded_at: row.first_uploaded_at
      ? asString(row.first_uploaded_at)
      : null,
    last_uploaded_at: row.last_uploaded_at ? asString(row.last_uploaded_at) : null,
    first_invoice_uploaded_at: row.first_invoice_uploaded_at
      ? asString(row.first_invoice_uploaded_at)
      : null,
    first_receipt_uploaded_at: row.first_receipt_uploaded_at
      ? asString(row.first_receipt_uploaded_at)
      : null,
    last_receipt_uploaded_at: row.last_receipt_uploaded_at
      ? asString(row.last_receipt_uploaded_at)
      : null,
    receipt_date: row.receipt_date
      ? asString(row.receipt_date).slice(0, 10)
      : null,
    invoice_count: displayInvoiceCount(
      asString(row.sheet),
      asNumber(row.invoice_count),
      asString(row.bill_date)
    ),
    receipt_count: asNumber(row.receipt_count),
    watch_invoice: row.watch_invoice === true,
    watch_receipt: row.watch_receipt === true,
    accounting_unused: row.accounting_unused === true,
    canceled: row.canceled === true || row.canceled === "true" || row.canceled === "Y",
    full_invoice_docno: null,
  };
}

export type VatRegisterFetchResult = {
  rows: VatRegisterRow[];
  /**
   * True when expense-image / invoice-pick enrichment failed. DOC (ส่งบัญชี)
   * membership for purchase expense lines depends on that data — a silent
   * partial load under-counts vs a complete load or Excel.
   */
  incomplete: boolean;
};

export async function fetchVatRegister(
  supabase: SupabaseClient,
  input: {
    monthStart: string;
    branch: string | null;
    side: VatRegisterSide | null;
    basis?: "bill" | "accounting";
  }
): Promise<VatRegisterFetchResult> {
  const basis = input.basis ?? "bill";
  const { data, error } =
    basis === "accounting"
      ? await supabase.rpc("fn_vat_register_accounting_json", {
          p_month: input.monthStart,
          p_branch: input.branch,
          p_side: input.side,
        })
      : await supabase.rpc("fn_vat_register_json", {
          p_from: input.monthStart,
          p_to: monthEndIso(input.monthStart),
          p_branch: input.branch,
          p_side: input.side,
          p_expense: "created",
        });
  if (error) throw error;
  if (!Array.isArray(data)) return { rows: [], incomplete: false };

  const rows = (data as Record<string, unknown>[]).map(mapVatRegisterRow);
  const taxIds = loadPurchaseTaxIds(supabase, rows);
  const withCanceled = await attachCanceledFlags(
    supabase,
    rows,
    input.monthStart,
    monthEndIso(input.monthStart)
  );
  const withCreditors = await attachPurchaseCreditors(
    supabase,
    withCanceled,
    input.monthStart,
    monthEndIso(input.monthStart)
  );
  const withTaxIds = (await taxIds)(withCreditors);
  const withDocumentDates = await attachPurchaseCreditNoteDates(
    supabase,
    withTaxIds.rows
  );
  const withInvoices = await attachFullInvoices(supabase, withDocumentDates);
  const expense = await attachExpenseImages(supabase, withInvoices);
  const enriched = expense.rows;
  const incomplete = expense.incomplete || withTaxIds.failed;
  if (basis !== "accounting") return { rows: enriched, incomplete };
  // After TAD↔TO enrich, accounting_month may move to the TAD bill month.
  // Purchase lines still need a tax invoice (upload / online fee / picked image).
  const want = input.monthStart.slice(0, 7);
  return {
    rows: enriched.filter((row) => {
      if (!vatIncludeInAccountingBook(row)) return false;
      const acct = row.accounting_month?.slice(0, 7) ?? row.doc_month?.slice(0, 7);
      if (!acct) return true;
      return acct === want;
    }),
    incomplete,
  };
}

/** Multi-month BOOK lines (used by document-tracking outstanding queue). */
export async function fetchVatRegisterRange(
  supabase: SupabaseClient,
  input: {
    from: string;
    to: string;
    branch: string | null;
    side: VatRegisterSide | null;
  }
): Promise<VatRegisterRow[]> {
  const { data, error } = await supabase.rpc("fn_vat_register_json", {
    p_from: input.from,
    p_to: input.to,
    p_branch: input.branch,
    p_side: input.side,
    p_expense: "created",
  });
  if (error) throw error;
  if (!Array.isArray(data)) return [];

  const rows = (data as Record<string, unknown>[]).map(mapVatRegisterRow);
  const taxIds = loadPurchaseTaxIds(supabase, rows);
  const withCanceled = await attachCanceledFlags(
    supabase,
    rows,
    input.from,
    input.to
  );
  const withCreditors = await attachPurchaseCreditors(
    supabase,
    withCanceled,
    input.from,
    input.to
  );
  const withTaxIds = (await taxIds)(withCreditors);
  const withDocumentDates = await attachPurchaseCreditNoteDates(
    supabase,
    withTaxIds.rows
  );
  const withInvoices = await attachFullInvoices(supabase, withDocumentDates);
  const { rows: enriched } = await attachExpenseImages(supabase, withInvoices);
  return enriched;
}

/** Cap concurrent month RPCs — unbounded parallel overloads PostgREST and times out. */
const VAT_DOC_TRACK_FETCH_CONCURRENCY = 2;

async function mapPool<T, R>(
  items: readonly T[],
  concurrency: number,
  mapper: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await mapper(items[index]!, index);
    }
  }
  const workers = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return results;
}

/**
 * Cross-month document chase queue: auto from cutoff + lookback for paid
 * receipts, plus any watch-flagged older lines.
 *
 * Fetches month-sized `fn_vat_register_json` windows with limited concurrency.
 * A single Jan→today call times out under PostgREST (~8s); months stay ~1–2s
 * each, and unbounded parallel overloads the pool.
 */
export async function fetchVatDocTrackingOutstanding(
  supabase: SupabaseClient,
  input: {
    branch: string | null;
    side: VatRegisterSide | null;
  }
): Promise<VatRegisterRow[]> {
  const today = bangkokTodayIso();
  let from = VAT_DOC_TRACK_RECEIPT_LOOKBACK;

  const { data: watchRows, error: watchError } = await supabase
    .schema("ops")
    .from("vat_line_evidence")
    .select("bill_date")
    .or("watch_invoice.eq.true,watch_receipt.eq.true")
    .lt("bill_date", from)
    .order("bill_date", { ascending: true })
    .limit(1);
  if (!watchError && Array.isArray(watchRows) && watchRows[0]) {
    const earliest = asString(
      (watchRows[0] as { bill_date?: unknown }).bill_date
    ).slice(0, 10);
    if (earliest && earliest < from) from = earliest;
  }

  const windows = vatDocTrackingMonthWindows(from, today);
  const chunks = await mapPool(
    windows,
    VAT_DOC_TRACK_FETCH_CONCURRENCY,
    (window) =>
      fetchVatRegisterRange(supabase, {
        from: window.from,
        to: window.to,
        branch: input.branch,
        side: input.side,
      })
  );

  const byKey = new Map<string, VatRegisterRow>();
  for (const chunk of chunks) {
    for (const row of chunk) {
      if (!byKey.has(row.line_key)) byKey.set(row.line_key, row);
    }
  }
  return [...byKey.values()].filter((row) =>
    vatDocTrackingOutstanding(row, VAT_DOC_TRACK_FROM)
  );
}

type PurchaseBillMeta = {
  code: string | null;
  name: string | null;
  /**
   * PIMAS.NOTENO — pay-notes stamp on modern rows; may still hold a leftover
   * supplier invoice on legacy PARTS9 BN###### bills.
   */
  noteNo: string | null;
};

function isCanceledFlag(value: unknown): boolean {
  if (value === true) return true;
  const text = asString(value).trim().toUpperCase();
  return text === "Y" || text === "TRUE";
}

/**
 * Sales JSON already carries `canceled` for HQ and branch 00003 parts9 bills.
 * Purchase PIMAS cancel is not on the JSON payload, so fill it from source.
 */
async function attachCanceledFlags(
  supabase: SupabaseClient,
  rows: VatRegisterRow[],
  fromDate: string,
  toDate: string
): Promise<VatRegisterRow[]> {
  const purchaseWanted = rows.some(
    (row) => row.side === "purchase" && row.source !== "expense" && !row.canceled
  );
  if (!purchaseWanted) return rows;

  const purchaseCanceled = new Set<string>();
  const { data, error } = await supabase
    .schema("raw_kcw")
    .from("raw_hq_pimas_purchase_bills")
    .select("BILLNO, CANCELED")
    .eq("CANCELED", "Y")
    .gte("BILLDATE", shiftIsoDate(fromDate, -45))
    .lte("BILLDATE", shiftIsoDate(toDate, 45))
    .limit(2000);
  if (error || !Array.isArray(data)) return rows;
  for (const record of data as Record<string, unknown>[]) {
    if (!isCanceledFlag(record.CANCELED)) continue;
    const billNo = asString(record.BILLNO).trim().toUpperCase();
    if (billNo) purchaseCanceled.add(billNo);
  }
  if (purchaseCanceled.size === 0) return rows;

  return rows.map((row) => {
    if (row.canceled) return row;
    if (
      row.side === "purchase" &&
      row.source !== "expense" &&
      purchaseCanceled.has(row.bill_no.trim().toUpperCase())
    ) {
      return { ...row, canceled: true };
    }
    return row;
  });
}

/** Shift YYYY-MM-DD by whole UTC days (purchase meta window padding). */
function shiftIsoDate(iso: string, days: number): string {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d!));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

/**
 * Fill purchase creditor identity and เลขที่ (BILLNO first; NOTENO only for
 * legacy BN###### when it is not a pay-note). bill_no is unchanged so
 * line_key, files, and amounts stay put.
 */
async function attachPurchaseCreditors(
  supabase: SupabaseClient,
  rows: VatRegisterRow[],
  fromDate: string,
  toDate: string
): Promise<VatRegisterRow[]> {
  const wanted = rows.some(
    (row) => row.side === "purchase" && row.source !== "expense"
  );
  if (!wanted) return rows;

  // Register bill_date may be hq_receive.vendor_bill_date while PIMAS.BILLDATE
  // is the receive date (can differ by a few days / cross month). Widen the
  // meta lookup so ACCTNO/NOTENO still resolve.
  const { data, error } = await supabase
    .schema("raw_kcw")
    .from("raw_hq_pimas_purchase_bills")
    .select("BILLNO, ACCTNO, ACCTNAME, NOTENO")
    .gte("BILLDATE", shiftIsoDate(fromDate, -45))
    .lte("BILLDATE", shiftIsoDate(toDate, 45))
    .limit(20000);
  if (error || !Array.isArray(data)) return rows;

  const byBill = new Map<string, PurchaseBillMeta>();
  for (const record of data as Record<string, unknown>[]) {
    const billNo = asString(record.BILLNO).trim().toUpperCase();
    if (!billNo) continue;
    const identity = creditorIdentity({
      code: asNullable(record.ACCTNO),
      name: asNullable(record.ACCTNAME),
    });
    const next: PurchaseBillMeta = {
      ...identity,
      noteNo: asNullable(record.NOTENO),
    };
    const prev = byBill.get(billNo);
    if (
      !prev ||
      (!prev.name && next.name) ||
      (!prev.code && next.code) ||
      (!prev.noteNo && next.noteNo)
    ) {
      byBill.set(billNo, {
        code: next.code ?? prev?.code ?? null,
        name: next.name ?? prev?.name ?? null,
        noteNo: next.noteNo ?? prev?.noteNo ?? null,
      });
    }
  }

  const missing = [
    ...new Set(
      [...byBill.values()]
        .filter((party) => party.code && !party.name)
        .map((party) => party.code as string)
    ),
  ];
  if (missing.length > 0) {
    const masters = await supabase
      .schema("raw_kcw")
      .from("raw_hq_apmas_payable")
      .select("ACCTNO, ACCTNAME")
      .in("ACCTNO", missing)
      .limit(missing.length);
    if (!masters.error && Array.isArray(masters.data)) {
      const names = new Map<string, string>();
      for (const record of masters.data as Record<string, unknown>[]) {
        const code = asNullable(record.ACCTNO);
        const name = asNullable(record.ACCTNAME);
        if (code && name && name !== code) names.set(code, name);
      }
      for (const [billNo, party] of byBill) {
        if (party.code && !party.name && names.has(party.code)) {
          byBill.set(billNo, {
            ...party,
            name: names.get(party.code) ?? null,
          });
        }
      }
    }
  }

  return rows.map((row) => {
    if (row.side !== "purchase" || row.source === "expense") return row;
    const party = byBill.get(row.bill_no.trim().toUpperCase());
    return {
      ...row,
      party_code: party?.code ?? row.party_code,
      party_name: row.party_name || party?.name || null,
      // BILLNO is the truncated supplier invoice after the KBN split. Pay-note
      // NOTENO must not replace it in เลขที่.
      display_bill_no: purchaseTaxInvoiceDisplay(party?.noteNo, row.bill_no),
    };
  });
}

/**
 * Purchase credit notes: show the creditor document date.
 * bill_date / line_key / report_month stay on the tax-book line so files,
 * paid status, and the filing month do not move.
 */
async function attachPurchaseCreditNoteDates(
  supabase: SupabaseClient,
  rows: VatRegisterRow[]
): Promise<VatRegisterRow[]> {
  const billNos = [
    ...new Set(
      rows
        .filter((row) => row.side === "purchase" && row.source !== "expense")
        .map((row) => row.bill_no.trim().toUpperCase())
        .filter(Boolean)
    ),
  ];
  if (billNos.length === 0) return rows;

  const dates = new Map<string, string>();
  for (let index = 0; index < billNos.length; index += 200) {
    const group = billNos.slice(index, index + 200);
    const { data, error } = await supabase.rpc(
      "fn_vat_purchase_credit_note_dates",
      { p_bill_nos: group }
    );
    if (error || !Array.isArray(data)) {
      if (error) console.error("vat credit note dates", error);
      return rows;
    }
    for (const record of data as Record<string, unknown>[]) {
      const billNo = asString(record.bill_no).trim().toUpperCase();
      const vendorDate = asString(record.vendor_cn_date).slice(0, 10);
      if (billNo && /^\d{4}-\d{2}-\d{2}$/.test(vendorDate)) {
        dates.set(billNo, vendorDate);
      }
    }
  }
  return applyPurchaseCreditNoteDates(rows, dates);
}

function chunk<T>(items: T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    groups.push(items.slice(index, index + size));
  }
  return groups;
}

/**
 * General expense lines: how many original images staff picked as the tax
 * invoice, keyed by line_key. Failures set incomplete so callers can refuse
 * to treat DOC totals as final.
 */
async function fetchExpenseInvoicePicks(
  supabase: SupabaseClient,
  rows: Array<{ line_key: string }>
): Promise<{ picked: Map<string, number>; incomplete: boolean }> {
  const picked = new Map<string, number>();
  const keys = [...new Set(rows.map((row) => row.line_key))];
  if (keys.length === 0) return { picked, incomplete: false };
  try {
    for (const group of chunk(keys, 100)) {
      const { data, error } = await supabase
        .schema("ops")
        .from("vat_line_expense_invoice_images")
        .select("line_key")
        .in("line_key", group);
      if (error) throw error;
      for (const record of (data ?? []) as Record<string, unknown>[]) {
        const key = asString(record.line_key);
        picked.set(key, (picked.get(key) ?? 0) + 1);
      }
    }
    return { picked, incomplete: false };
  } catch (error) {
    console.error("vat register fetchExpenseInvoicePicks", error);
    return { picked, incomplete: true };
  }
}

/**
 * Expense bills already carry their document photos from creation. Count them
 * (read-only) in one batched DB RPC so staff need not re-attach and the route
 * never stalls on N+1 Storage list() calls; online expenses treat them as the
 * tax invoice. Failures leave rows untouched and set incomplete — DOC
 * membership for purchase expenses would otherwise under-count.
 */
async function attachExpenseImages(
  supabase: SupabaseClient,
  rows: VatRegisterRow[]
): Promise<{ rows: VatRegisterRow[]; incomplete: boolean }> {
  const refs = [
    ...new Set(
      rows
        .filter((row) => row.source === "expense" && row.source_ref)
        .map((row) => row.source_ref as string)
    ),
  ];
  if (refs.length === 0) return { rows, incomplete: false };

  try {
    const meta = new Map<
      string,
      { hasImages: boolean; online: boolean; createdAt: string | null }
    >();
    for (const group of chunk(refs, 100)) {
      const { data, error } = await supabase
        .from("expense_receipt")
        .select(
          "receipt_uuid, has_images, created_at, payment_method:payment_uuid(payment_description)"
        )
        .in("receipt_uuid", group);
      if (error) throw error;
      for (const record of (data ?? []) as Record<string, unknown>[]) {
        const method = Array.isArray(record.payment_method)
          ? record.payment_method[0]
          : record.payment_method;
        meta.set(asString(record.receipt_uuid), {
          hasImages: record.has_images !== false,
          online: isOnlineFeeDeductionPayment(
            (method ?? null) as { payment_description?: string | null } | null
          ),
          createdAt: asNullable(record.created_at),
        });
      }
    }

    const counts = new Map<string, number>();
    const listable = refs.filter((ref) => meta.get(ref)?.hasImages);
    for (const group of chunk(listable, 500)) {
      const { data, error } = await supabase.rpc("fn_vat_expense_image_counts", {
        p_receipt_uuids: group,
      });
      if (error) throw error;
      for (const record of (data ?? []) as Record<string, unknown>[]) {
        const ref = asString(record.receipt_uuid);
        const count = asNumber(record.image_count);
        if (ref && count > 0) counts.set(ref, count);
      }
    }

    const { picked, incomplete: picksIncomplete } = await fetchExpenseInvoicePicks(
      supabase,
      rows.filter((row) => row.source === "expense" && row.source_ref)
    );

    return {
      rows: rows.map((row) => {
        if (row.source !== "expense" || !row.source_ref) return row;
        const info = meta.get(row.source_ref);
        const expenseImageCount = counts.get(row.source_ref) ?? 0;
        // Expense photos arrive with the receipt; fold that into upload bounds so
        // the upload-date filter covers pulled expense images, not only vat_line_files.
        const bounds =
          expenseImageCount > 0 && info?.createdAt
            ? mergeVatUploadedBounds(
                row.first_uploaded_at,
                row.last_uploaded_at,
                info.createdAt
              )
            : null;
        return {
          ...row,
          expense_image_count: expenseImageCount,
          expense_images_as_invoice: info?.online === true,
          expense_invoice_image_count: picked.get(row.line_key) ?? 0,
          first_uploaded_at: bounds?.first ?? row.first_uploaded_at,
          last_uploaded_at: bounds?.last ?? row.last_uploaded_at,
        };
      }),
      incomplete: picksIncomplete,
    };
  } catch (error) {
    console.error("vat register attachExpenseImages", error);
    return { rows, incomplete: true };
  }
}

/**
 * Whether a purchase register line currently has a tax invoice for DOC month.
 * Sales always true. Uses vat_line_files plus expense image rules (online / picked).
 */
export async function purchaseLineHasTaxInvoice(
  supabase: SupabaseClient,
  line: {
    side: string;
    line_key: string;
    source?: string | null;
    source_ref?: string | null;
  }
): Promise<boolean> {
  if (line.side !== "purchase") return true;

  const { count, error } = await supabase
    .schema("ops")
    .from("vat_line_files")
    .select("id", { count: "exact", head: true })
    .eq("line_key", line.line_key)
    .eq("kind", "invoice");
  if (error) throw error;
  if ((count ?? 0) > 0) return true;

  if (line.source !== "expense" || !line.source_ref) return false;

  const ref = line.source_ref;
  const { data: receipt, error: receiptError } = await supabase
    .from("expense_receipt")
    .select("receipt_uuid, has_images, payment_method:payment_uuid(payment_description)")
    .eq("receipt_uuid", ref)
    .maybeSingle();
  if (receiptError) throw receiptError;
  if (!receipt || receipt.has_images === false) return false;

  const method = Array.isArray(receipt.payment_method)
    ? receipt.payment_method[0]
    : receipt.payment_method;
  const online = isOnlineFeeDeductionPayment(
    (method ?? null) as { payment_description?: string | null } | null
  );

  const { data: counts, error: countError } = await supabase.rpc(
    "fn_vat_expense_image_counts",
    { p_receipt_uuids: [ref] }
  );
  if (countError) throw countError;
  const imageCount = asNumber(
    (counts as Record<string, unknown>[] | null)?.[0]?.image_count
  );
  if (imageCount <= 0) return false;
  if (online) return true;

  const { picked } = await fetchExpenseInvoicePicks(supabase, [
    { line_key: line.line_key },
  ]);
  return vatPurchaseHasTaxInvoice({
    invoice_count: 0,
    expense_image_count: imageCount,
    expense_images_as_invoice: false,
    expense_invoice_image_count: picked.get(line.line_key) ?? 0,
  });
}

async function attachFullInvoices(
  supabase: SupabaseClient,
  rows: VatRegisterRow[]
): Promise<VatRegisterRow[]> {
  const tadBills = [
    ...new Set(
      rows
        .filter((row) => row.side === "sales" && row.sheet === "TAD")
        .map((row) => row.bill_no.trim().toUpperCase())
        .filter((billno) => billno.startsWith("TAD"))
    ),
  ];
  if (tadBills.length === 0) return rows;

  const invoices: IssuedFullInvoice[] = [];
  for (const group of chunk(tadBills, 150)) {
    const { data, error } = await supabase
      .schema("to_bill")
      .from("invoices")
      .select("tad_billno,docno,customer_name,tax_id,beforetax,tax,aftertax,bill_date")
      .eq("status", "issued")
      .in("tad_billno", group);
    // Don't blank the whole VAT register if full-invoice enrichment fails
    // (e.g. PostgREST schema exposure drift). Book lines still load.
    if (error) {
      console.error("vat register attachFullInvoices", error);
      return rows;
    }
    for (const record of (data ?? []) as Record<string, unknown>[]) {
      invoices.push({
        tad_billno: asString(record.tad_billno),
        docno: asString(record.docno),
        customer_name: asString(record.customer_name),
        tax_id: asString(record.tax_id),
        before_vat: asNumber(record.beforetax),
        vat: asNumber(record.tax),
        after_vat: asNumber(record.aftertax),
        bill_date: asNullable(record.bill_date)?.slice(0, 10) ?? null,
      });
    }
  }
  return applyIssuedFullInvoices(rows, invoices);
}

async function findIssuedFullInvoiceLine(
  supabase: SupabaseClient,
  lineKey: string,
  monthStart: string
) {
  // TO line_key uses the parent TAD bill_date (TO follows TAD), so resolve via
  // TAD book lines in the report month rather than the TO issue date.
  const { data: bookJson, error: bookError } = await supabase.rpc(
    "fn_vat_register_json",
    {
      p_from: monthStart,
      p_to: monthEndIso(monthStart),
      p_branch: null,
      p_side: "sales",
      p_expense: "created",
    }
  );
  if (bookError) throw bookError;
  if (!Array.isArray(bookJson)) return null;

  const tadRows = (bookJson as Record<string, unknown>[]).filter(
    (row) =>
      asString(row.sheet) === "TAD" &&
      asString(row.bill_no).trim().toUpperCase().startsWith("TAD")
  );
  if (tadRows.length === 0) return null;

  const tadNos = [
    ...new Set(
      tadRows.map((row) => asString(row.bill_no).trim().toUpperCase())
    ),
  ];
  const invoices = new Map<string, string>();
  for (const group of chunk(tadNos, 150)) {
    const { data, error } = await supabase
      .schema("to_bill")
      .from("invoices")
      .select("tad_billno,docno")
      .eq("status", "issued")
      .in("tad_billno", group);
    if (error) throw error;
    for (const record of (data ?? []) as Record<string, unknown>[]) {
      const tad = asString(record.tad_billno).trim().toUpperCase();
      const docno = asString(record.docno).trim().toUpperCase();
      if (!tad || !/^TO\d{4}-\d{3,}$/.test(docno)) continue;
      invoices.set(tad, docno);
    }
  }

  for (const row of tadRows) {
    const tadNo = asString(row.bill_no).trim().toUpperCase();
    const docno = invoices.get(tadNo);
    if (!docno) continue;
    const billDate = asString(row.bill_date).slice(0, 10);
    const branch = asString(row.branch) || "HQ";
    if (fullInvoiceLineKey(docno, billDate, branch) !== lineKey) continue;
    return {
      line_key: lineKey,
      branch,
      side: "sales",
      sheet: "TO",
      bill_no: docno,
      bill_date: billDate,
      source: "to_bill",
      source_ref: null,
    };
  }
  return null;
}

export type VatEvidenceLine = {
  line_key: string;
  branch: string;
  side: string;
  sheet: string;
  bill_no: string;
  bill_date: string;
  source: string;
  source_ref: string | null;
};

/** TAD ↔ TO partners that share a doc_month override (DOC follows TAD). */
export async function findVatDocMonthSyncTargets(
  supabase: SupabaseClient,
  line: VatEvidenceLine,
  monthStart: string
): Promise<VatEvidenceLine[]> {
  const targets: VatEvidenceLine[] = [line];

  if (line.sheet === "TAD" && line.side === "sales") {
    const { data, error } = await supabase
      .schema("to_bill")
      .from("invoices")
      .select("docno")
      .eq("status", "issued")
      .eq("tad_billno", line.bill_no)
      .limit(1);
    if (error) throw error;
    const docno = asString(
      (data as Record<string, unknown>[] | null)?.[0]?.docno
    )
      .trim()
      .toUpperCase();
    if (/^TO\d{4}-\d{3,}$/.test(docno)) {
      targets.push({
        line_key: fullInvoiceLineKey(docno, line.bill_date, line.branch),
        branch: line.branch,
        side: "sales",
        sheet: "TO",
        bill_no: docno,
        bill_date: line.bill_date,
        source: "to_bill",
        source_ref: null,
      });
    }
    return targets;
  }

  if (line.sheet === "TO" && line.side === "sales") {
    const { data, error } = await supabase
      .schema("to_bill")
      .from("invoices")
      .select("tad_billno")
      .eq("status", "issued")
      .eq("docno", line.bill_no)
      .limit(1);
    if (error) throw error;
    const tadNo = asString(
      (data as Record<string, unknown>[] | null)?.[0]?.tad_billno
    )
      .trim()
      .toUpperCase();
    if (!tadNo.startsWith("TAD")) return targets;

    const tadKey = vatLineKey({
      branch: line.branch,
      side: "sales",
      sheet: "TAD",
      billNo: tadNo,
      billDate: line.bill_date,
      sourceRef: null,
    });
    const tad =
      (await findVatRegisterLine(supabase, tadKey, monthStart)) ??
      ({
        line_key: tadKey,
        branch: line.branch,
        side: "sales",
        sheet: "TAD",
        bill_no: tadNo,
        bill_date: line.bill_date,
        source: "parts9",
        source_ref: null,
      } satisfies VatEvidenceLine);
    // Prefer writing TAD first so DOC membership follows TAD.
    return [tad, line];
  }

  return targets;
}

/** YYYY-MM or YYYY-MM-01 → YYYY-MM-01; empty → null. */
export function normalizeVatDocMonth(
  value: string | null | undefined
): string | null {
  if (!value) return null;
  const text = value.trim().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(text)) return null;
  return monthStartIso(text);
}

/** YYYY-MM-DD receipt tracking date; empty → null. */
export function normalizeVatReceiptDate(
  value: string | null | undefined
): string | null {
  if (!value) return null;
  const text = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  return text;
}

export async function findVatRegisterLine(
  supabase: SupabaseClient,
  lineKey: string,
  monthStart: string
): Promise<{
  line_key: string;
  branch: string;
  side: string;
  sheet: string;
  bill_no: string;
  bill_date: string;
  source: string;
  source_ref: string | null;
} | null> {
  const { data, error } = await supabase.rpc("fn_vat_register_line", {
    p_from: monthStart,
    p_to: monthEndIso(monthStart),
    p_line_key: lineKey,
    p_expense: "created",
  });
  if (error) throw error;
  if (data && typeof data === "object" && !Array.isArray(data)) {
    const row = data as Record<string, unknown>;
    if (asString(row.line_key)) {
      return {
        line_key: asString(row.line_key),
        branch: asString(row.branch),
        side: asString(row.side),
        sheet: asString(row.sheet),
        bill_no: asString(row.bill_no),
        bill_date: asString(row.bill_date).slice(0, 10),
        source: asString(row.source),
        source_ref: asNullable(row.source_ref),
      };
    }
  }
  return findIssuedFullInvoiceLine(supabase, lineKey, monthStart);
}

/**
 * When bill_no/date/sheet change, evidence stays on the old line_key. If this
 * line has no files yet, try to move the unique orphan that shares bill_no.
 * Best-effort: failures are logged and ignored so the register still loads.
 */
export async function healVatLineEvidenceIfOrphaned(
  supabase: SupabaseClient,
  line: {
    line_key: string;
    branch: string;
    side: string;
    sheet: string;
    bill_no: string;
    bill_date: string;
  }
): Promise<boolean> {
  try {
    const { data, error } = await supabase.schema("ops").rpc("heal_vat_line_evidence", {
      p_to: line.line_key,
      p_branch: line.branch,
      p_side: line.side,
      p_bill_no: line.bill_no,
      p_doc_type: line.sheet,
      p_bill_date: line.bill_date.slice(0, 10),
    });
    if (error) {
      console.error("vat evidence heal", error);
      return false;
    }
    return data === true;
  } catch (error) {
    console.error("vat evidence heal", error);
    return false;
  }
}

/** Move evidence/files from an old line_key to the current one (amend path). */
export async function rekeyVatLineEvidence(
  supabase: SupabaseClient,
  input: {
    fromKey: string;
    toKey: string;
    sheet: string;
    billNo: string;
    billDate: string;
  }
): Promise<boolean> {
  if (!input.fromKey || !input.toKey || input.fromKey === input.toKey) return false;
  try {
    const { data, error } = await supabase.schema("ops").rpc("rekey_vat_line_evidence", {
      p_from: input.fromKey,
      p_to: input.toKey,
      p_doc_type: input.sheet,
      p_bill_no: input.billNo,
      p_bill_date: input.billDate.slice(0, 10),
    });
    if (error) {
      console.error("vat evidence rekey", error);
      return false;
    }
    return data === true;
  } catch (error) {
    console.error("vat evidence rekey", error);
    return false;
  }
}
