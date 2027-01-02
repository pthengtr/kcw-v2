import type { SupabaseClient } from "@supabase/supabase-js";

import type { VatRegisterRow, VatTaxIdStatus } from "./register";

/**
 * Purchase TAX ID for PARTS9 bills, following the HQ receive contract
 * (kcw-api docs/hq-receive-tax-identity.md). The snapshot is the 13 digits
 * after `##` in PIMAS.REMARKS. Only when it is absent do we read the creditor
 * registry (APMAS.MOBILE + party_tax_info) by the bill's own ACCTNO.
 * Read-only: nothing is written back.
 */

export type PimasTaxBill = {
  billNo: string;
  billDate: string;
  sheet: string | null;
  code: string;
  rawCode: string;
  name: string;
  before: number;
  vat: number;
  after: number;
  po: string;
  remarks: string;
  canceled: boolean;
};

export type CreditorRegistry = {
  apmasName: string;
  apmasTaxId: string;
  partyName: string;
  partyTaxIds: string[];
};

export type CreditorHistory = { taxId: string; billDate: string };

export type ResolvedTaxId = {
  taxId: string | null;
  status: VatTaxIdStatus | null;
  note: string | null;
};

const HISTORY_DAYS = 365;

const clean = (value: unknown) =>
  value == null ? "" : String(value).replace(/\s+/g, " ").trim();

function num(value: unknown): number {
  const n = Number(clean(value).replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

export function normalizeTaxId(value: unknown): string {
  const raw = clean(value).replace(/[\s-]/g, "");
  return /^\d{13}$/.test(raw) && !raw.startsWith("000000000000") ? raw : "";
}

export function taxIdChecksumOk(taxId: string): boolean {
  if (!/^\d{13}$/.test(taxId)) return false;
  let total = 0;
  for (let i = 0; i < 12; i += 1) total += Number(taxId[i]) * (13 - i);
  return (11 - (total % 11)) % 10 === Number(taxId[12]);
}

/** Same tail curated_kcw.fn_vat_tax_id reads. */
function viewTaxId(remarks: string): string {
  const digits = (remarks.split("#").pop() ?? "").replace(/\D/g, "");
  return /^\d{13}$/.test(digits) ? digits : "";
}

/** TAX ID confirmed on the document itself. */
export function snapshotTaxId(remarks: string): string {
  if (!remarks.includes("#")) return "";
  const tail = (remarks.split("#").pop() ?? "").trim();
  // Some bills append a reference: ##0205559009731|CX183.76
  return normalizeTaxId(tail.split("|")[0]);
}

/** `KCCN6906-007 28/06/69` has 13 digits, which the view reads as a TAX ID. */
function isDocStamp(remarks: string): boolean {
  return !remarks.includes("#") && /^7?KC[A-Z]{2}\d{4}-\d+\s+\d{1,2}\/\d{1,2}\/\d{2}$/.test(remarks.trim());
}

function mayBeDocStamp(taxId: string): boolean {
  return /^[5-7]\d(0[1-9]|1[0-2])\d{3}(0[1-9]|[12]\d|3[01])(0[1-9]|1[0-2])[5-7]\d$/.test(taxId);
}

const BRANCH_MARK =
  /\(\s*HO\s*\)|\(?\s*(?:สำนักงานใหญ่|สํานักงานใหญ่|สนญ\.?|head\s*office|(?:สาขา|branch)\s*(?:ที่|no\.?)?\s*:?\s*([0-9]{1,5})(?![0-9]))\s*\)?/gi;

export function parseBranch(name: string): string {
  const found = new Set(
    [...clean(name).matchAll(BRANCH_MARK)].map((m) => (m[1] ?? "0").padStart(5, "0"))
  );
  return found.size === 1 ? [...found][0]! : "";
}

function legalForm(name: string): string {
  if (/ห้างหุ้นส่วน|หจก|ห\.จ\.ก/.test(name)) return "partnership";
  if (/บริษัท|บจก|บมจ|บ\.จ\.ก/.test(name)) return "company";
  return "";
}

const differ = (a: string, b: string) => Boolean(a && b && a !== b);

function sameName(a: string, b: string): boolean {
  const key = (v: string) =>
    clean(v.replace(BRANCH_MARK, " "))
      .replace(/เเ/g, "แ")
      .replace(/ห้างหุ้นส่วนจำกัด|หจก\.?|บริษัท|บจก\.?|บมจ\.?|จำกัด|\(มหาชน\)/g, "")
      .replace(/[\s.,()"'-]/g, "")
      .toLowerCase();
  return key(a) !== "" && key(a) === key(b);
}

function pimasSheet(bookNo: unknown): string | null {
  const book = clean(bookNo).replace(/\.0$/, "").replace(/_0$/, "");
  const sheets: Record<string, string> = {
    "": "Unknown",
    "1": "เครดิต",
    "2": "สด",
    "5": "ลดหนี้ซื้อ",
    "6": "เพิ่มหนี้ซื้อ",
  };
  return sheets[book] ?? null;
}

export function toPimasTaxBill(r: Record<string, unknown>): PimasTaxBill {
  return {
    billNo: clean(r.BILLNO).toUpperCase(),
    billDate: clean(r.BILLDATE).slice(0, 10),
    sheet: pimasSheet(r.BOOKNO),
    code: clean(r.ACCTNO).toUpperCase(),
    rawCode: r.ACCTNO == null ? "" : String(r.ACCTNO),
    name: clean(r.ACCTNAME),
    before: num(r.BEFORETAX),
    vat: num(r.TAX),
    after: num(r.AFTERTAX),
    po: clean(r.PO),
    remarks: r.REMARKS == null ? "" : String(r.REMARKS),
    canceled: clean(r.CANCELED).toUpperCase() === "Y",
  };
}

type MatchRow = Pick<
  VatRegisterRow,
  "bill_no" | "bill_date" | "sheet" | "party_name" | "tax_id" | "before_vat" | "vat" | "after_vat" | "remark"
> &
  Partial<Pick<VatRegisterRow, "book_before_vat" | "book_vat" | "book_after_vat">>;

const sameMoney = (a: number, b: number) => Math.abs(a - b) < 0.006;
const dayDiff = (a: string, b: string) => (Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * The register carries no ACCTNO, so identify the source PIMAS row by every
 * field the view copied from it. Returns "ambiguous" when more than one
 * creditor still fits.
 */
export function matchPimasBill(
  row: MatchRow,
  bills: PimasTaxBill[]
): PimasTaxBill | "ambiguous" | null {
  const billNo = clean(row.bill_no).toUpperCase();
  const fits = bills.filter(
    (b) =>
      b.billNo === billNo &&
      b.sheet === row.sheet &&
      b.name === clean(row.party_name) &&
      b.po === clean(row.remark) &&
      viewTaxId(b.remarks) === (row.tax_id ?? "") &&
      sameMoney(b.before, row.book_before_vat ?? row.before_vat) &&
      sameMoney(b.vat, row.book_vat ?? row.vat) &&
      sameMoney(b.after, row.book_after_vat ?? row.after_vat)
  );
  if (fits.length === 0) return null;
  if (new Set(fits.map((b) => b.code)).size > 1) return "ambiguous";
  const distance = (b: PimasTaxBill) => Math.abs(dayDiff(b.billDate, row.bill_date)) || 0;
  return [...fits].sort((a, b) => distance(a) - distance(b))[0]!;
}

const missing = (note: string): ResolvedTaxId => ({ taxId: null, status: "missing", note });
const conflict = (note: string): ResolvedTaxId => ({ taxId: null, status: "conflict", note });

/** Registry TAX ID for one creditor, before history is considered. */
export function resolveRegistryTaxId(
  billName: string,
  registry: CreditorRegistry | undefined
): ResolvedTaxId {
  if (!registry) return missing("ไม่พบเจ้าหนี้ในทะเบียน");
  const apmasId = normalizeTaxId(registry.apmasTaxId);
  const partyIds = [...new Set(registry.partyTaxIds.map(normalizeTaxId).filter(Boolean))];
  if (partyIds.length > 1) return conflict(`ทะเบียนเจ้าหนี้มีหลายเลข (${partyIds.join(", ")})`);
  const partyId = partyIds[0] ?? "";

  if (differ(apmasId, partyId)) {
    return conflict(`ทะเบียนเจ้าหนี้ ${partyId} ไม่ตรงกับ PARTS9 ${apmasId}`);
  }
  const taxId = partyId || apmasId;
  if (!taxId) {
    const raw = [registry.apmasTaxId, ...registry.partyTaxIds].map(clean).find(Boolean);
    return raw ? conflict(`เลขในทะเบียนไม่ถูกต้อง (${raw})`) : missing("ไม่มีเลขผู้เสียภาษีในทะเบียนเจ้าหนี้");
  }
  if (!taxIdChecksumOk(taxId)) return conflict(`เลขในทะเบียนไม่ผ่านการตรวจหลักสุดท้าย (${taxId})`);

  const names = [billName, registry.apmasName, partyId ? registry.partyName : ""].filter(Boolean);
  for (const a of names) {
    for (const b of names) {
      if (differ(parseBranch(a), parseBranch(b))) return conflict("สำนักงานใหญ่/สาขาในบิลกับทะเบียนไม่ตรงกัน");
    }
  }
  if (!apmasId && registry.partyName) {
    for (const other of [billName, registry.apmasName].filter(Boolean)) {
      if (!sameName(other, registry.partyName) || differ(legalForm(other), legalForm(registry.partyName))) {
        return conflict("ชื่อเจ้าหนี้ในบิลกับทะเบียนไม่ตรงกัน");
      }
    }
  }
  return { taxId, status: "registry", note: "บิลไม่มีเลขผู้เสียภาษี ใช้เลขจากทะเบียนเจ้าหนี้" };
}

export function resolvePurchaseTaxId(input: {
  bill: PimasTaxBill;
  registry?: CreditorRegistry;
  history?: CreditorHistory[];
  /** Snapshot on the original bill of a credit/debit note (same creditor). */
  sourceTaxId?: string;
  /** TAX ID read from the invoice image. */
  invoiceTaxId?: string;
}): ResolvedTaxId {
  const { bill } = input;
  const snapshot = snapshotTaxId(bill.remarks);
  if (snapshot) return { taxId: snapshot, status: null, note: null };
  if (!bill.code) return missing("บิลไม่มีรหัสเจ้าหนี้");
  if (input.sourceTaxId) return { taxId: input.sourceTaxId, status: null, note: null };

  const tail = bill.remarks.includes("#") ? (bill.remarks.split("#").pop() ?? "").trim() : "";
  if (/\d/.test(tail)) return conflict(`เลขผู้เสียภาษีในบิลไม่ถูกต้อง (${tail})`);

  const resolved = resolveRegistryTaxId(bill.name === bill.code ? "" : bill.name, input.registry);
  // Zero-VAT notes of non-VAT creditors have no TAX ID to chase.
  if (resolved.status === "missing" && bill.vat === 0) return { taxId: null, status: null, note: null };
  if (!resolved.taxId) return resolved;

  const invoice = normalizeTaxId(input.invoiceTaxId);
  if (invoice && taxIdChecksumOk(invoice) && invoice !== resolved.taxId) {
    return conflict(`เลขบนใบกำกับ ${invoice} ไม่ตรงกับทะเบียน ${resolved.taxId}`);
  }
  const others = new Set(
    (input.history ?? [])
      .filter((h) => h.taxId !== resolved.taxId && dayDiff(bill.billDate, h.billDate) <= HISTORY_DAYS)
      .map((h) => h.taxId)
  );
  if (others.size > 0) {
    return conflict(`ทะเบียน ${resolved.taxId} ไม่ตรงกับบิลก่อนหน้า ${[...others].join(", ")}`);
  }
  return resolved;
}

type Rec = Record<string, unknown>;
type Page = PromiseLike<{ data: unknown; error: unknown }>;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** PostgREST caps a response at 1000 rows. */
async function allRows(page: (from: number, to: number) => Page): Promise<Rec[]> {
  const out: Rec[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw error;
    const rows = (data ?? []) as Rec[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

async function batched(keys: string[], load: (group: string[]) => Promise<Rec[]>, size = 100) {
  const groups = await Promise.all(chunk([...new Set(keys.filter(Boolean))], size).map(load));
  return groups.flat();
}

const BILL_COLUMNS = "BILLNO, BILLDATE, BOOKNO, ACCTNO, ACCTNAME, BEFORETAX, TAX, AFTERTAX, PO, REMARKS, CANCELED";

function shift(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * 86_400_000).toISOString().slice(0, 10);
}

const quote = (v: string) => `"${v.replace(/["\\]/g, "\\$&")}"`;

function isParts9Purchase(row: VatRegisterRow) {
  return row.side === "purchase" && row.source === "parts9" && row.branch === "HQ";
}

function needsLookup(row: VatRegisterRow) {
  return isParts9Purchase(row) && (!row.tax_id || mayBeDocStamp(row.tax_id));
}

const isAdjustment = (bill: PimasTaxBill) =>
  (bill.sheet === "ลดหนี้ซื้อ" || bill.sheet === "เพิ่มหนี้ซื้อ") && bill.po !== "";

async function loadTaxIds(
  supabase: SupabaseClient,
  rows: VatRegisterRow[]
): Promise<Map<string, { bill: PimasTaxBill | null; result: ResolvedTaxId }>> {
  const pimas = (columns = BILL_COLUMNS) =>
    supabase.schema("raw_kcw").from("raw_hq_pimas_purchase_bills").select(columns);
  const byBillNo = async (nos: string[]) =>
    (
      await batched(nos, (g) =>
        allRows((a, b) => pimas().in("BILLNO", g).order("ID").range(a, b))
      )
    ).map(toPimasTaxBill);

  const index = new Map<string, PimasTaxBill[]>();
  const add = (bills: PimasTaxBill[]) => {
    for (const bill of bills) index.set(bill.billNo, [...(index.get(bill.billNo) ?? []), bill]);
  };
  const find = (row: VatRegisterRow) =>
    matchPimasBill(row, index.get(clean(row.bill_no).toUpperCase()) ?? []);

  add(await byBillNo(rows.map((r) => r.bill_no)));

  // The view upper-cases and trims BILLNO; scan the window for the rare rest.
  const lost = rows.filter((r) => !find(r)).map((r) => r.bill_date).sort();
  if (lost.length > 0) {
    const wanted = new Set(rows.filter((r) => !find(r)).map((r) => clean(r.bill_no).toUpperCase()));
    const scanned = await allRows((a, b) =>
      pimas()
        .gte("BILLDATE", shift(lost[0]!, -45))
        .lt("BILLDATE", shift(lost[lost.length - 1]!, 46))
        .order("ID")
        .range(a, b)
    );
    add(
      scanned
        .filter((r) => {
          const raw = String(r.BILLNO ?? "");
          const key = clean(raw).toUpperCase();
          return raw !== key && wanted.has(key);
        })
        .map(toPimasTaxBill)
    );
  }

  const matched = rows.map((row) => ({ row, bill: find(row) }));
  const open = matched.flatMap(({ row, bill }) =>
    bill && bill !== "ambiguous" && (!row.tax_id || isDocStamp(bill.remarks)) && !snapshotTaxId(bill.remarks) && bill.code
      ? [bill]
      : []
  );

  const codes = open.map((b) => b.code);
  const rawCodes = [...new Set(open.flatMap((b) => [b.code, b.rawCode]))];
  const [apmas, parties, sources, receipts] = await Promise.all([
    open.length === 0 ? [] : allRows((a, b) =>
      supabase
        .schema("raw_kcw")
        .from("raw_hq_apmas_payable")
        .select("ACCTNO, ACCTNAME, MOBILE")
        .order("ID")
        .range(a, b)
    ),
    batched(codes, (g) =>
      allRows((a, b) =>
        supabase
          .from("party")
          .select("party_code, party_name, tax_info:party_tax_info(legal_name, tax_payer_id)")
          .in("kind", ["SUPPLIER", "BOTH"])
          .eq("is_active", true)
          .in("party_code", g)
          .order("party_uuid")
          .range(a, b)
      )
    ),
    byBillNo(open.filter(isAdjustment).map((b) => b.po)),
    batched(
      open.map((b) => b.billNo),
      (g) =>
        allRows((a, b) =>
          supabase
            .schema("hq_receive")
            .from("receipts")
            .select("pimas_billno, vendor_acctno, extraction:invoice_extractions(tax_id:structured->>vendor_tax_id)")
            .eq("status", "confirmed")
            .not("extraction_id", "is", null)
            .in("pimas_billno", g)
            .order("receipt_id")
            .range(a, b)
        )
    ),
  ]);

  const registry = new Map<string, CreditorRegistry>();
  const entry = (code: unknown) => {
    const key = clean(code).toUpperCase();
    let found = registry.get(key);
    if (!found) {
      found = { apmasName: "", apmasTaxId: "", partyName: "", partyTaxIds: [] };
      registry.set(key, found);
    }
    return found;
  };
  for (const r of apmas) {
    const e = entry(r.ACCTNO);
    e.apmasName = clean(r.ACCTNAME);
    e.apmasTaxId = clean(r.MOBILE);
  }
  const list = (v: unknown) => (Array.isArray(v) ? (v as Rec[]) : v ? [v as Rec] : []);
  for (const r of parties) {
    const e = entry(r.party_code);
    for (const info of list(r.tax_info)) {
      e.partyTaxIds.push(clean(info.tax_payer_id));
      e.partyName = clean(info.legal_name) || clean(r.party_name);
    }
  }

  // Only history that disagrees with the registry matters, so exclude matches.
  const expected = new Map<string, string>();
  for (const bill of open) {
    const id = resolveRegistryTaxId("", registry.get(bill.code)).taxId;
    if (id) expected.set(bill.code, id);
  }
  const earliest = open.map((b) => b.billDate).sort()[0];
  const history = new Map<string, CreditorHistory[]>();
  if (earliest) {
    const past = await batched(
      rawCodes.filter((c) => expected.has(clean(c).toUpperCase())),
      (g) => {
        const filter = g
          .map((c) => `and(ACCTNO.eq.${quote(c)},REMARKS.not.like.*${expected.get(clean(c).toUpperCase())}*)`)
          .join(",");
        return allRows((a, b) =>
          pimas("ACCTNO, BILLDATE, REMARKS, CANCELED")
            .gte("BILLDATE", shift(earliest, -HISTORY_DAYS))
            .like("REMARKS", "%#%")
            .or(filter)
            .order("ID")
            .range(a, b)
        );
      },
      40
    );
    for (const bill of past.map(toPimasTaxBill)) {
      const taxId = snapshotTaxId(bill.remarks);
      if (!taxId || bill.canceled) continue;
      history.set(bill.code, [...(history.get(bill.code) ?? []), { taxId, billDate: bill.billDate }]);
    }
  }

  const invoiceIds = new Map<string, string>();
  for (const r of receipts) {
    const id = clean(list(r.extraction)[0]?.tax_id);
    if (id) invoiceIds.set(`${clean(r.vendor_acctno).toUpperCase()}|${clean(r.pimas_billno).toUpperCase()}`, id);
  }

  const out = new Map<string, { bill: PimasTaxBill | null; result: ResolvedTaxId }>();
  for (const { row, bill } of matched) {
    if (!bill || bill === "ambiguous") {
      if (row.tax_id) continue;
      out.set(row.line_key, {
        bill: null,
        result: bill ? conflict("เลขบิลซ้ำกับเจ้าหนี้อื่น") : missing("ไม่พบบิลต้นทางใน PARTS9"),
      });
      continue;
    }
    if (row.tax_id && !isDocStamp(bill.remarks)) continue;
    const sourceIds = isAdjustment(bill)
      ? new Set(
          sources
            .filter((s) => s.billNo === bill.po.toUpperCase() && s.code === bill.code && !s.canceled && !isAdjustment(s))
            .map((s) => snapshotTaxId(s.remarks))
            .filter(Boolean)
        )
      : new Set<string>();
    out.set(row.line_key, {
      bill,
      result: resolvePurchaseTaxId({
        bill,
        registry: registry.get(bill.code),
        history: history.get(bill.code),
        sourceTaxId: sourceIds.size === 1 ? [...sourceIds][0] : undefined,
        invoiceTaxId: invoiceIds.get(`${bill.code}|${bill.billNo}`),
      }),
    });
  }
  return out;
}

type TaxIdResult = { rows: VatRegisterRow[]; failed: boolean };

/**
 * Look up missing purchase TAX IDs from the rows as the RPC returned them.
 * Resolves to a function that applies them to the enriched rows. Expense and
 * sales rows pass through.
 */
export async function loadPurchaseTaxIds(
  supabase: SupabaseClient,
  originals: VatRegisterRow[]
): Promise<(rows: VatRegisterRow[]) => TaxIdResult> {
  const wanted = originals.filter(needsLookup);
  if (wanted.length === 0) return (rows) => ({ rows, failed: false });
  try {
    const resolved = await loadTaxIds(supabase, wanted);
    return (rows) => ({
      failed: false,
      rows: rows.map((row) => {
        const hit = resolved.get(row.line_key);
        if (!hit) return row;
        const { bill, result } = hit;
        return {
          ...row,
          party_code: bill?.code || row.party_code,
          party_name: row.party_name || bill?.name || null,
          tax_id: result.taxId,
          tax_id_status: result.status,
          tax_id_note: result.note,
        };
      }),
    });
  } catch (error) {
    console.error("vat register loadPurchaseTaxIds", error);
    return (rows) => ({
      failed: true,
      rows: rows.map((row) =>
        isParts9Purchase(row) && !row.tax_id
          ? { ...row, tax_id_status: "missing", tax_id_note: "อ่านทะเบียนเจ้าหนี้ไม่ได้" }
          : row
      ),
    });
  }
}
