/**
 * Monthly multi-account bank statement Excel report.
 * Pure presentation helpers for the monthly bank statement Excel report.
 * (No Deno/ExcelJS imports — safe for Vitest.)
 */
export const COMPANY_NAME =
  "บริษัท เกียรติชัยอะไหล่ยนต์ 2007 จำกัด (สำนักงานใหญ่)";
export const COMPANY_ADDRESS =
  "305 หมู่ 1 ต.ชุมแสง อ.วังจันทร์ จ.ระยอง 21210";
export const TAX_ID = "0215560000262";

export const COLUMN_ORDER = [
  "#",
  "วันที่",
  "รายการ / ชื่อบริษัท",
  "ประเภท",
  "เลขที่บิล",
  "ถอนเงิน",
  "ฝากเงิน",
  "ยอดคงเหลือ",
  "หมายเหตุ",
] as const;

/** Extra cheque-number column — only the KTB 248-6-00618-4 sheet. */
export const CHEQUE_ACCOUNT_COLUMN_ORDER = [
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
] as const;

export type ReportColumn =
  | (typeof COLUMN_ORDER)[number]
  | (typeof CHEQUE_ACCOUNT_COLUMN_ORDER)[number];

export const THAI_QR_PAYMENT_LABEL = "รับเงินจากการขายด้วย Thai QR Payment";

export const KTB_CHEQUE_ACCOUNT_NO = "248-6-00618-4";
export const KTB_CHEQUE_ACCOUNT_DIGITS = "2486006184";

type KcwBankCode = "KBANK" | "KTB";

export type KcwCompanyAccount = {
  account_no: string;
  digits: string;
  last4: string;
  bank: KcwBankCode;
};

/** The six KCW operating accounts used for internal-transfer labels. */
export const KCW_COMPANY_ACCOUNTS: readonly KcwCompanyAccount[] = [
  { account_no: "064-8-91723-6", digits: "0648917236", last4: "7236", bank: "KBANK" },
  { account_no: "141-1-72355-7", digits: "1411723557", last4: "3557", bank: "KBANK" },
  { account_no: "064-8-92039-3", digits: "0648920393", last4: "0393", bank: "KBANK" },
  { account_no: "233-1-18475-9", digits: "2331184759", last4: "4759", bank: "KBANK" },
  { account_no: "248-0-42113-9", digits: "2480421139", last4: "1139", bank: "KTB" },
  { account_no: "248-6-00618-4", digits: "2486006184", last4: "6184", bank: "KTB" },
];

const CHEQUE_NO_KEYS = [
  "CHEQUE NO.",
  "CHEQUE NO",
  "Cheque No.",
  "Cheque No",
  "เลขที่เช็ค",
  "หมายเลขเช็ค",
] as const;

const UNMATCHED_NOTE = "ยังไม่พบรายการจับคู่";

/** Short human-readable document / reconciliation type for ประเภท. */
const REMARK_BY_REF_TYPE: Record<string, string> = {
  rvmas: "ใบสำคัญรับเงิน",
  rvi: "ใบสำคัญรับเงิน",
  pvmas: "ใบสำคัญจ่าย",
  // expense_pv: resolved in formatReportRemark (PV → ใบสำคัญจ่าย, else ค่าใช้จ่ายบริษัท)
  tar_cntar_net: "รับชำระลูกหนี้",
  tar_cash_pool: "รับชำระลูกหนี้",
  pimas: "จ่ายเจ้าหนี้",
  pimas_possible_bundle: "จ่ายเจ้าหนี้",
  bank_cheque: "จ่ายเจ้าหนี้",
  tr_bill: "บิลโอน",
  tr_bundle: "บิลโอน",
  tr_remainder: "บิลโอน",
  "3tr_bill": "บิลโอน",
  internal_transfer: "โอนภายใน",
  interest_income: "ดอกเบี้ยรับ",
  withholding_tax: "หัก ณ ที่จ่าย",
  expense_payroll: "เงินเดือน",
  employee_advance: "เบิกล่วงหน้า",
  loan_given: "เงินให้กู้ยืม",
  loan_repayment: "รับคืนเงินให้กู้ยืม",
  vendor_rebate: "ส่วนลดผู้ขาย",
  bank_fee: "ค่าธรรมเนียมธนาคาร",
  sales_adjustment: "ปรับปรุงยอดขาย",
  possible_duplicate: "อาจเป็นแถวซ้ำ",
  marketplace_settlement_pool: "รับชำระตลาดออนไลน์",
};

const CHANNEL_KEYS = [
  "ช่องทาง",
  "channel",
  "Channel",
  "CHANNEL",
  "Teller Id",
  "Teller ID",
  "Init Br.",
] as const;

const TXN_TYPE_KEYS = ["รายการ", "Transaction Code", "TRANSACTION CODE"] as const;

const DETAIL_KEYS = [
  "รายละเอียด",
  "Description",
  "DESCRIPTION",
  "Particular",
  "PARTICULAR",
] as const;

const TIME_KEYS = [
  "เวลา/วันที่ ทำรายการ",
  "เวลา/ วันที่มีผล",
  "เวลา",
  "TIME",
  "Time",
] as const;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ACCOUNT_NO_RE = /^\d{3}-\d-\d{5}-\d$/;
const ACCOUNT_DIGITS_RE = /^\d{9,12}$/;

export type StatementLineRow = {
  account_no: string | null;
  bank_name: string | null;
  txn_date: string | null;
  value_date: string | null;
  description: string | null;
  bank_reference: string | null;
  amount: number | null;
  direction: string | null;
  debit: number | null;
  credit: number | null;
  balance_after: number | null;
  raw_json: unknown;
  source_row_number: number | null;
  source_file_id: string | null;
  match_status: string | null;
  match_reason: string | null;
  match_notes: string | null;
  report_remark: string | null;
  matched_ref_type: string | null;
  matched_ref_id: string | null;
  match_confidence: number | null;
  original_filename: string | null;
  /** Optional party/company name resolved at report time (not stored on the line). */
  matched_party_name?: string | null;
  /** Optional human bill numbers resolved at report time (e.g. expense receipt_number). */
  matched_bill_nos?: string | null;
  /** Optional ISO sales/bill date resolved at report time (TR / 3TR BILLDATE). */
  matched_bill_date?: string | null;
  /** Payment-method text from matched expense receipts (report time only). */
  matched_payment_description?: string | null;
  /**
   * Shop + expense item for a director reimbursement, e.g.
   * `สหกรณ์… จำกัด ค่าน้ำมัน`. Report time only.
   */
  matched_expense_label?: string | null;
  /**
   * Whether any linked expense_receipt has a stored `pv_number`.
   * Report time only — drives ประเภท `ใบสำคัญจ่าย` vs `ค่าใช้จ่ายบริษัท`.
   */
  matched_expense_has_pv?: boolean | null;
};

export type EnrichedRow = Record<ReportColumn, string | number | Date | null> & {
  account_no: string;
  bank_name: string;
  source_row_number: number | null;
  /** Internal — used for warning fill + match_status_counts; not a report column. */
  _match_status: string;
  /** Seconds since midnight from the bank time column. Not a report column. */
  _txn_time_seconds: number | null;
};

export type StatementLineSortable = {
  id?: string | null;
  txn_date?: string | null;
  raw_json?: unknown;
  source_row_number?: number | null;
};

/**
 * Clock time from the bank file (`เวลา/ วันที่มีผล`, `เวลา/วันที่ ทำรายการ`, …).
 * Excel stores this as `1899-12-30T13:55:00.000Z`; the clock is the face time,
 * so the hour is read from the text and not shifted into another timezone.
 */
export function statementTxnTimeSeconds(rawJson: unknown): number | null {
  const { timeStr } = extractRawFields(rawJson);
  if (!timeStr) return null;
  const iso = /T(\d{2}):(\d{2})(?::(\d{2}))?/.exec(timeStr);
  const clock = iso ?? /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr.trim());
  if (!clock) return null;
  const hours = Number(clock[1]);
  const minutes = Number(clock[2]);
  const seconds = Number(clock[3] ?? "0");
  if (hours > 23 || minutes > 59 || seconds > 59) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

/** Latest calendar day, then latest clock time, on top. */
export function compareStatementLinesLatestFirst(
  a: StatementLineSortable,
  b: StatementLineSortable,
): number {
  const dateA = String(a.txn_date ?? "");
  const dateB = String(b.txn_date ?? "");
  if (dateA !== dateB) return dateB.localeCompare(dateA);

  const timeA = statementTxnTimeSeconds(a.raw_json);
  const timeB = statementTxnTimeSeconds(b.raw_json);
  if (timeA != null && timeB != null && timeA !== timeB) return timeB - timeA;

  const rowA = a.source_row_number ?? -1;
  const rowB = b.source_row_number ?? -1;
  if (rowA !== rowB) return rowB - rowA;

  return String(b.id ?? "").localeCompare(String(a.id ?? ""));
}

function parseRawJson(value: unknown): Record<string, unknown> {
  if (value == null) return {};
  if (typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return {};
    try {
      const parsed = JSON.parse(text);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function pickRawValue(
  raw: Record<string, unknown>,
  keys: readonly string[],
  exactOnly = false,
): string {
  if (!raw || Object.keys(raw).length === 0) return "";

  for (const key of keys) {
    if (key in raw && raw[key] != null) {
      const text = String(raw[key]).trim();
      if (text && !["nan", "none", "<na>"].includes(text.toLowerCase())) {
        return text;
      }
    }
  }

  const lowered = new Map<string, unknown>();
  for (const [k, v] of Object.entries(raw)) {
    lowered.set(String(k).trim().toLowerCase(), v);
  }
  for (const key of keys) {
    const v = lowered.get(key.toLowerCase());
    if (v != null) {
      const text = String(v).trim();
      if (text && !["nan", "none", "<na>"].includes(text.toLowerCase())) {
        return text;
      }
    }
  }

  if (exactOnly) return "";

  for (const [rk, rv] of Object.entries(raw)) {
    const rkL = String(rk).trim().toLowerCase();
    if (rkL.includes("เวลา") || rkL.includes("time")) continue;
    for (const key of keys) {
      if (rkL.includes(key.toLowerCase()) && rv != null) {
        const text = String(rv).trim();
        if (text && !["nan", "none", "<na>"].includes(text.toLowerCase())) {
          return text;
        }
      }
    }
  }
  return "";
}

export function extractRawFields(rawJson: unknown): {
  txnType: string;
  channel: string;
  detail: string;
  timeStr: string;
} {
  const raw = parseRawJson(rawJson);
  return {
    txnType: pickRawValue(raw, TXN_TYPE_KEYS, true),
    channel: pickRawValue(raw, CHANNEL_KEYS, true),
    detail: pickRawValue(raw, DETAIL_KEYS, true),
    timeStr: pickRawValue(raw, TIME_KEYS, true),
  };
}

function looksLikeTime(value: unknown): boolean {
  if (value == null) return false;
  const text = String(value).trim();
  return /^\d{1,2}:\d{2}(:\d{2})?$/.test(text);
}

function toNum(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Money cell: blank when null/undefined; keep 0 as 0.00. */
function moneyOrBlank(value: unknown): number | null {
  return toNum(value);
}

function parseDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  // Prefer date-only YYYY-MM-DD as UTC noon to avoid timezone day shifts in Excel.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (m) {
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function normalizeMatchStatus(status: string | null | undefined): string {
  let s = (status ?? "").trim();
  if (!s || s === "None" || s === "nan") s = "pending";
  return s;
}

const GENERIC_TXN_LABEL_RE =
  /^(โอนเงิน|รับโอนเงิน)$/u;
const BANK_TXN_CODE_RE = /^[A-Z]{3,8}\d{0,4}$/;

function isGenericTxnLabel(value: string): boolean {
  const text = value.trim();
  if (!text) return true;
  if (GENERIC_TXN_LABEL_RE.test(text)) return true;
  return BANK_TXN_CODE_RE.test(text);
}

export function cleanedBankDescription(row: StatementLineRow): string {
  const { txnType, detail } = extractRawFields(row.raw_json);
  // รายการ / TRANSACTION CODE is often just โอนเงิน or IORSDT.
  // Prefer the bank narrative in รายละเอียด / Description when present.
  if (detail && isGenericTxnLabel(txnType)) return detail;
  if (txnType) return txnType;
  if (!looksLikeTime(row.description) && row.description) {
    return String(row.description).trim();
  }
  if (detail) return detail;
  return "";
}

/** Strip HQ suffix often present on ACCTNAME for cleaner report labels. */
export function normalizePartyDisplayName(name: string): string {
  return name
    .replace(/\s*\(\s*สำนักงานใหญ่\s*\)\s*$/u, "")
    .replace(/\s*\(\s*สนญ\.?\s*\)\s*$/u, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

const COMPANY_PREFIX_RE =
  /(?:บริษัท|ห้างหุ้นส่วนจำกัด|ห้างหุ้นส่วน(?:จำกัด)?|หจก\.?|บจก\.?|บมจ\.?)/u;

function stripTrailingNoteMeta(name: string): string {
  return name
    .replace(/\s+(?:จำนวน|เลขที่บิล|วันที่บิล|ลงวันที่|ยอด\s+\d).*$/u, "")
    .replace(/\s+\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*บาท.*$/u, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/**
 * Best-effort company/customer/vendor extraction from Thai match_notes.
 * Agents often append `— บริษัท …`, put names in parentheses, or write
 * `จับคู่กับบิลซื้อ <id> <name> <amount> บาท`.
 */
export function extractCompanyFromNotes(notes: string | null | undefined): string {
  if (!notes) return "";
  const text = notes.trim();
  if (!text) return "";

  const emDash = text.match(
    /[—–\-]\s*((?:บริษัท|ห้างหุ้นส่วน(?:จำกัด)?|หจก\.?|บจก\.?|บมจ\.?)[^—–\n]+)$/u,
  );
  if (emDash?.[1]) {
    return normalizePartyDisplayName(emDash[1].replace(/\s*[)）]\s*$/u, ""));
  }

  const paren = text.match(
    /[（(]\s*((?:บริษัท|ห้างหุ้นส่วน(?:จำกัด)?|หจก\.?|บจก\.?|บมจ\.?)[^)）]+)[)）]/u,
  );
  if (paren?.[1]) {
    return normalizePartyDisplayName(paren[1]);
  }

  const prefixed = text.match(
    new RegExp(`(${COMPANY_PREFIX_RE.source}\\s*[^\\n]+)`, "u"),
  );
  if (prefixed?.[1]) {
    const name = stripTrailingNoteMeta(prefixed[1]);
    if (name.length >= 4) return normalizePartyDisplayName(name);
  }

  const afterBill = text.match(
    /จับคู่กับบิลซื้อ\s+\S+\s+(.+?)(?:\s+จำนวน)?\s+\d{1,3}(?:,\d{3})*(?:\.\d+)?\s*บาท/u,
  );
  if (afterBill?.[1]) {
    const name = stripTrailingNoteMeta(afterBill[1]);
    if (name && !/^(จำนวน|ยอด)$/u.test(name)) {
      return normalizePartyDisplayName(name);
    }
  }

  return "";
}

export function splitRefIds(refId: string | null | undefined): string[] {
  if (!refId) return [];
  // Comma / semicolon / pipe separate multiple refs. Slash stays inside a
  // bill number (SCT0448/09-69, SO69/043224) so party lookup and เลขที่บิล
  // keep the real document id.
  return refId
    .split(/[,;|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** True when the token looks like a document/bill number suitable for เลขที่บิล. */
export function isDocumentBillToken(token: string): boolean {
  const t = token.trim();
  if (!t) return false;
  if (UUID_RE.test(t)) return false;
  if (ISO_DATE_RE.test(t)) return false;
  if (ACCOUNT_NO_RE.test(t)) return false;
  if (ACCOUNT_DIGITS_RE.test(t) && !/[A-Za-zก-๙-]/.test(t)) return false;
  // Marketplace pool keys like "2026-01:Lazada"
  if (/^\d{4}-\d{2}:/.test(t)) return false;
  if (/^TAR-CASH-POOL/i.test(t)) return false;
  return true;
}

/** Loan principal types. Operator-only; never linked to trade bills or PVs. */
export function loanRefType(
  value: string | null | undefined,
): "loan_given" | "loan_repayment" | null {
  const t = (value ?? "").trim().toLowerCase();
  return t === "loan_given" || t === "loan_repayment" ? t : null;
}

export type LoanRepaymentSplit = { principal: number; interest: number };

const LOAN_SPLIT_RE =
  /^\[แยกยอดรับคืน\] เงินต้น (\d+(?:\.\d{1,2})?) บาท \/ ดอกเบี้ยรับ (\d+(?:\.\d{1,2})?) บาท$/u;

const toSatang = (value: number) => Math.round(value * 100);

/** Stored as the first line of match_notes (no extra DB column). */
export function formatLoanSplitLine(split: LoanRepaymentSplit): string {
  return `[แยกยอดรับคืน] เงินต้น ${split.principal.toFixed(2)} บาท / ดอกเบี้ยรับ ${split.interest.toFixed(2)} บาท`;
}

export function stripLoanSplitLine(notes: string | null | undefined): string {
  return (notes ?? "")
    .split("\n")
    .filter((line) => !LOAN_SPLIT_RE.test(line.trim()))
    .join("\n")
    .trim();
}

export function isValidLoanSplit(
  split: LoanRepaymentSplit,
  amount: number | string | null | undefined,
): boolean {
  const total = Number(amount);
  if (![split.principal, split.interest, total].every(Number.isFinite)) return false;
  const p = toSatang(split.principal);
  const i = toSatang(split.interest);
  return p > 0 && i >= 0 && p + i === toSatang(total);
}

/** Explicit operator split; null when missing or inconsistent with the amount. */
export function parseLoanSplit(
  notes: string | null | undefined,
  amount: number | string | null | undefined,
): LoanRepaymentSplit | null {
  const hits = (notes ?? "")
    .split("\n")
    .map((line) => LOAN_SPLIT_RE.exec(line.trim()))
    .filter((m): m is RegExpExecArray => m !== null);
  if (hits.length !== 1) return null;
  const split = { principal: Number(hits[0][1]), interest: Number(hits[0][2]) };
  return isValidLoanSplit(split, amount) ? split : null;
}

function loanSplitRemark(row: StatementLineRow): string {
  if (loanRefType(row.matched_ref_type) !== "loan_repayment") return "";
  const split = parseLoanSplit(row.match_notes, row.amount ?? row.credit);
  if (!split || split.interest <= 0) return "";
  const fmt = (n: number) =>
    n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `เงินต้น ${fmt(split.principal)} + ดอกเบี้ยรับ ${fmt(split.interest)}`;
}

export function formatBillNumbers(row: StatementLineRow): string {
  if (loanRefType(row.matched_ref_type)) {
    return (row.matched_ref_id ?? "").trim();
  }
  const fromLookup = (row.matched_bill_nos ?? "").trim();
  if (fromLookup) {
    return splitRefIds(fromLookup)
      .filter(isDocumentBillToken)
      .join(", ");
  }

  const fromRef = splitRefIds(row.matched_ref_id)
    .filter(isDocumentBillToken)
    .join(", ");
  return fromRef;
}

/** Parse sales/bill date from tar_cntar_net matched_ref_id (ISO or DD/MM/YYYY). */
export function parseSalesDateFromRefId(
  refId: string | null | undefined,
): Date | null {
  const token = splitRefIds(refId)[0] ?? "";
  if (!token) return null;

  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(token);
  if (iso) {
    const d = new Date(Date.UTC(+iso[1], +iso[2] - 1, +iso[3], 12));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(token);
  if (dmy) {
    const d = new Date(Date.UTC(+dmy[3], +dmy[2] - 1, +dmy[1], 12));
    return Number.isNaN(d.getTime()) ? null : d;
  }

  return null;
}

export function formatDateDdMmYyyy(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = String(d.getUTCFullYear());
  return `${dd}/${mm}/${yyyy}`;
}

/** True when the match is SYP daily net (3TAR−3CNTAR), not HQ TAR−CNTAR. */
export function isDailyNet3Tar(
  row: Pick<StatementLineRow, "match_reason" | "match_notes" | "account_no">,
): boolean {
  const reason = row.match_reason ?? "";
  const notes = row.match_notes ?? "";
  if (/3TAR/i.test(reason) || /3TAR/i.test(notes) || /3CNTAR/i.test(notes)) {
    return true;
  }
  if (
    /ยอดขายสุทธิ\s*TAR\b/u.test(reason) ||
    /TAR\s*[−\-–]?\s*CNTAR/i.test(notes) ||
    /TAR\s*หัก\s*CNTAR/u.test(notes)
  ) {
    return false;
  }
  const digits = String(row.account_no ?? "").replace(/\D/g, "");
  if (digits.endsWith("0393")) return true;
  if (digits.endsWith("7236")) return false;
  return false;
}

/**
 * Operator label for matched daily net sales (TAR / 3TAR).
 * Uses sales date from matched_ref_id, not the bank txn date.
 */
export function formatDailyNetSalesDescription(
  row: StatementLineRow,
): string | null {
  const refType = (row.matched_ref_type ?? "").trim().toLowerCase();
  if (refType !== "tar_cntar_net") return null;

  const status = normalizeMatchStatus(row.match_status);
  if (status === "pending" || status === "unmatched" || status === "ignored") {
    return null;
  }

  const salesDate = parseSalesDateFromRefId(row.matched_ref_id);
  if (!salesDate) return null;

  const dateLabel = formatDateDdMmYyyy(salesDate);
  if (isDailyNet3Tar(row)) {
    return `ยอดขายสุทธิรายวัน (3TAR หัก 3CNTAR) ของวันที่ ${dateLabel}`;
  }
  return `ยอดขายสุทธิรายวัน (TAR หัก CNTAR) ของวันที่ ${dateLabel}`;
}

/** KTB marketplace settlement account (sheet `KTB_248-0-42113-9`). */
const KTB_MARKETPLACE_ACCOUNT_NO = "248-0-42113-9";

export function accountDigits(accountNo: string | null | undefined): string {
  return String(accountNo ?? "").replace(/\D/g, "");
}

export function isKtbChequeAccount(
  row: Pick<StatementLineRow, "account_no" | "bank_name">,
): boolean {
  const bankName = String(row.bank_name ?? "").trim().toUpperCase();
  if (bankName !== "KTB") return false;
  const accountNo = String(row.account_no ?? "").trim();
  const digits = accountDigits(accountNo);
  return accountNo === KTB_CHEQUE_ACCOUNT_NO || digits === KTB_CHEQUE_ACCOUNT_DIGITS;
}

export function isKtbMarketplaceAccount(row: StatementLineRow): boolean {
  const accountNo = String(row.account_no ?? "").trim();
  const bankName = String(row.bank_name ?? "").trim().toUpperCase();
  return accountNo === KTB_MARKETPLACE_ACCOUNT_NO && bankName === "KTB";
}

export function columnsForAccount(
  bankName: string,
  accountNo: string,
): readonly ReportColumn[] {
  if (isKtbChequeAccount({ account_no: accountNo, bank_name: bankName })) {
    return CHEQUE_ACCOUNT_COLUMN_ORDER;
  }
  return COLUMN_ORDER;
}

function looksLikeChequeNumber(value: string): boolean {
  return /^\d{6,12}$/.test(value.trim());
}

/**
 * Cheque number only — never the full ICAS / transfer narrative.
 * Used solely on the KTB 248-6-00618-4 sheet.
 */
export function extractChequeNumber(row: StatementLineRow): string {
  if (!isKtbChequeAccount(row)) return "";

  const raw = parseRawJson(row.raw_json);
  const fromRaw = pickRawValue(raw, CHEQUE_NO_KEYS, true).trim();
  if (looksLikeChequeNumber(fromRaw)) return fromRaw;

  const ref = String(row.bank_reference ?? "").trim();
  if (looksLikeChequeNumber(ref)) return ref;

  const { detail } = extractRawFields(row.raw_json);
  const haystack = `${detail}\n${row.description ?? ""}`;
  const labeled = haystack.match(
    /(?:เลขที่เช็ค|หมายเลขเช็ค|CHEQUE\s*NO\.?)\s*[:.]?\s*(\d{6,12})/i,
  );
  if (labeled?.[1] && looksLikeChequeNumber(labeled[1])) return labeled[1];

  return "";
}

function statementHaystack(row: StatementLineRow): string {
  const { txnType, detail } = extractRawFields(row.raw_json);
  return `${txnType}\n${detail}\n${row.description ?? ""}\n${row.bank_reference ?? ""}`;
}

/** True when the bank row is a Thai QR Payment credit (KBANK `รายการ` text). */
export function isThaiQrPayment(row: StatementLineRow): boolean {
  return statementHaystack(row).includes(THAI_QR_PAYMENT_LABEL);
}

export function formatThaiQrPaymentDescription(row: StatementLineRow): string | null {
  if (!isThaiQrPayment(row)) return null;
  return THAI_QR_PAYMENT_LABEL;
}

export function isNarumonCashDeposit(row: StatementLineRow): boolean {
  const direction = String(row.direction ?? "").trim().toLowerCase();
  if (direction && direction !== "in") return false;
  const hay = statementHaystack(row);
  if (/นฤมล|วิทยผโลทัย/u.test(hay)) return true;
  if (/narumon|withayapal/i.test(hay)) return true;
  return false;
}

const TR_REF_TYPES = new Set(["tr_bill", "tr_bundle", "tr_remainder", "3tr_bill"]);

export function inferMatchedTrKind(
  row: StatementLineRow,
): "TR" | "3TR" | null {
  const kinds = new Set<"TR" | "3TR">();
  for (const id of splitRefIds(row.matched_ref_id)) {
    if (/^3TR/i.test(id)) kinds.add("3TR");
    else if (/^TR/i.test(id)) kinds.add("TR");
  }
  if (kinds.size === 1) return [...kinds][0];
  if (kinds.has("3TR")) return "3TR";
  if (kinds.has("TR")) return "TR";

  const digits = accountDigits(row.account_no);
  if (digits.endsWith("0393")) return "3TR";
  if (digits.endsWith("7236")) return "TR";
  return null;
}

function parseBillDateFromNotes(notes: string | null | undefined): Date | null {
  if (!notes) return null;
  const patterns = [
    /วันที่บิล(?:ที่จับคู่ได้)?\s*(\d{1,2}\/\d{1,2}\/\d{4})/u,
    /บิลวันที่\s*(\d{1,2}\/\d{1,2}\/\d{4})/u,
    /(?:3?TR[A-Z0-9-]*)\s+วันที่\s*(\d{1,2}\/\d{1,2}\/\d{4})/u,
  ];
  for (const rx of patterns) {
    const labeled = notes.match(rx);
    if (!labeled?.[1]) continue;
    const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(labeled[1]);
    if (!dmy) continue;
    const d = new Date(Date.UTC(+dmy[3], +dmy[2] - 1, +dmy[1], 12));
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

export function resolveMatchedBillDate(row: StatementLineRow): Date | null {
  const fromLookup = parseSalesDateFromRefId(row.matched_bill_date);
  if (fromLookup) return fromLookup;
  const fromNotes = parseBillDateFromNotes(row.match_notes);
  if (fromNotes) return fromNotes;
  return null;
}

/**
 * Front-store cash deposited by Narumon and matched to a TR / 3TR bill.
 * Example: `ขายเงินสด TR 09/09/2026`
 */
export function formatNarumonCashSalesDescription(
  row: StatementLineRow,
): string | null {
  if (!isNarumonCashDeposit(row)) return null;

  const refType = (row.matched_ref_type ?? "").trim().toLowerCase();
  if (!TR_REF_TYPES.has(refType)) return null;

  const status = normalizeMatchStatus(row.match_status);
  if (status === "pending" || status === "unmatched" || status === "ignored") {
    return null;
  }

  const kind = inferMatchedTrKind(row);
  const billDate = resolveMatchedBillDate(row);
  if (!kind || !billDate) return null;
  return `ขายเงินสด ${kind} ${formatDateDdMmYyyy(billDate)}`;
}

function statementNamesNarumon(row: StatementLineRow): boolean {
  const hay = statementHaystack(row);
  if (/นฤมล|วิทยผโลทัย/u.test(hay)) return true;
  return /narumon|withayapal/i.test(hay);
}

function isDirectorReimbursementPayment(payment: string): boolean {
  const parts = payment
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 0 && parts.every((part) => /คืนเงินสำรอง/u.test(part));
}

/**
 * Account 4759 transfers to Narumon that settle director cash
 * (`คืนเงินสำรองจ่ายกรรมการ`).
 * Example: `คืนเงินสำรองจ่ายนฤมล / สหกรณ์นิคมชุมแสงจันทร์ จำกัด ค่าน้ำมัน`
 */
export function formatNarumonDirectorReimbursement(
  row: StatementLineRow,
): string | null {
  if (!accountDigits(row.account_no).endsWith("4759")) return null;
  const direction = String(row.direction ?? "").trim().toLowerCase();
  if (direction && direction !== "out") return null;
  if ((row.matched_ref_type ?? "").trim().toLowerCase() !== "expense_pv") {
    return null;
  }
  if (!statementNamesNarumon(row)) return null;

  const payment = (row.matched_payment_description ?? "").trim();
  if (payment && !isDirectorReimbursementPayment(payment)) return null;

  const label = (row.matched_expense_label ?? "").trim();
  const notesHit = /คืนเงินสำรอง/u.test(
    `${row.match_notes ?? ""}\n${row.match_reason ?? ""}`,
  );
  if (!label && !notesHit && !isDirectorReimbursementPayment(payment)) {
    return null;
  }

  const body =
    label || normalizePartyDisplayName((row.matched_party_name ?? "").trim());
  if (!body) return null;
  return `คืนเงินสำรองจ่ายนฤมล / ${body}`;
}

export function findKcwCompanyAccount(
  value: string | null | undefined,
): KcwCompanyAccount | null {
  const text = String(value ?? "").trim();
  if (!text) return null;
  const digits = accountDigits(text);
  const upper = text.toUpperCase();

  for (const acct of KCW_COMPANY_ACCOUNTS) {
    if (text.includes(acct.account_no)) return acct;
    if (digits && digits.includes(acct.digits)) return acct;
  }
  const last4 = upper.match(/\bX(\d{4})\b/);
  if (last4?.[1]) {
    return KCW_COMPANY_ACCOUNTS.find((acct) => acct.last4 === last4[1]) ?? null;
  }
  return null;
}

export function resolveInternalTransferCounterpart(
  row: StatementLineRow,
): KcwCompanyAccount | null {
  const fromRef = findKcwCompanyAccount(row.matched_ref_id);
  if (fromRef) return fromRef;
  return findKcwCompanyAccount(statementHaystack(row));
}

/**
 * Internal company-account sweep label.
 * Out: `โอนไป KBANK 0648917236` / In: `รับโอน KTB 2486006184`
 */
export function formatInternalTransferDescription(
  row: StatementLineRow,
): string | null {
  const refType = (row.matched_ref_type ?? "").trim().toLowerCase();
  if (refType !== "internal_transfer") return null;

  const counterpart = resolveInternalTransferCounterpart(row);
  if (!counterpart) return null;

  const direction = String(row.direction ?? "").trim().toLowerCase();
  const verb = direction === "out" ? "โอนไป" : "รับโอน";
  return `${verb} ${counterpart.bank} ${counterpart.digits}`;
}

/** Settlement account numbers from KTB marketplace inflows (see match prompt 1139). */
const MARKETPLACE_SHOPEE_RE = /shopee|004-?8471012131|9825080752/i;
const MARKETPLACE_LAZADA_RE = /lazada/i;
const MARKETPLACE_TIKTOK_RE = /tiktok|004-?1521670041|024-?6993647915/i;

function marketplaceChannelLabel(haystack: string): string | null {
  if (MARKETPLACE_SHOPEE_RE.test(haystack)) return "ลูกค้า Shopee";
  if (MARKETPLACE_LAZADA_RE.test(haystack)) return "ลูกค้า Lazada";
  if (MARKETPLACE_TIKTOK_RE.test(haystack)) return "ลูกค้า TikTok";
  return null;
}

/**
 * For KTB_248-0-42113-9, map marketplace keywords / settlement account numbers
 * in bank detail, and channel text in match_reason/notes, to customer labels.
 * Applies regardless of match status (including unmatched/manual).
 */
export function formatMarketplaceCustomerDescription(
  row: StatementLineRow,
): string | null {
  if (!isKtbMarketplaceAccount(row)) return null;

  const { detail } = extractRawFields(row.raw_json);
  const fromBank = marketplaceChannelLabel(
    `${detail}\n${row.description ?? ""}\n${row.bank_reference ?? ""}`,
  );
  if (fromBank) return fromBank;

  return marketplaceChannelLabel(
    `${row.match_reason ?? ""}\n${row.match_notes ?? ""}`,
  );
}

export function shortenMatchReason(reason: string | null | undefined): string {
  if (!reason) return "";
  let text = reason.trim();
  // Drop trailing parenthetical qualifiers: (วันเดียวกัน), (ใกล้วัน), …
  text = text.replace(/\s*[（(][^)）]*[)）]\s*$/u, "").trim();
  // Normalize "ใบสำคัญจ่าย PVMAS" / "ใบสำคัญจ่าย PV" → "ใบสำคัญจ่าย"
  text = text.replace(/^ใบสำคัญจ่าย(?:\s+PVMAS|\s+PV)?\b/u, "ใบสำคัญจ่าย");
  text = text.replace(/^ใบสำคัญรับเงิน(?:ออนไลน์\s+RVI|\s+RVI)?\b/u, "ใบสำคัญรับเงิน");
  return text.trim();
}

/** ประเภท label for expense_pv: PV voucher vs company expense without PV. */
export function expensePvReportRemark(row: StatementLineRow): string {
  if (row.matched_expense_has_pv === false) return "ค่าใช้จ่ายบริษัท";
  if (row.matched_expense_has_pv === true) return "ใบสำคัญจ่าย";
  const shortened = shortenMatchReason(row.match_reason);
  if (shortened.startsWith("ค่าใช้จ่ายบริษัท")) return "ค่าใช้จ่ายบริษัท";
  if (shortened.startsWith("ใบสำคัญจ่าย")) return "ใบสำคัญจ่าย";
  return "ใบสำคัญจ่าย";
}

export function formatReportRemark(row: StatementLineRow): string {
  const status = normalizeMatchStatus(row.match_status);
  if (status === "pending" || status === "unmatched") {
    return UNMATCHED_NOTE;
  }

  const refType = (row.matched_ref_type ?? "").trim().toLowerCase();
  if (refType === "expense_pv") {
    return expensePvReportRemark(row);
  }
  if (refType && REMARK_BY_REF_TYPE[refType]) {
    return REMARK_BY_REF_TYPE[refType];
  }

  const shortened = shortenMatchReason(row.match_reason);
  if (shortened) return shortened;

  if (status === "review") return "ต้องตรวจ";
  if (!refType && !row.matched_ref_id) return UNMATCHED_NOTE;
  return status;
}

export function resolveDescriptionColumn(row: StatementLineRow): string {
  const loan = loanRefType(row.matched_ref_type);
  if (loan) {
    const label = REMARK_BY_REF_TYPE[loan];
    const reason = (row.match_reason ?? "").trim();
    const detail = reason || (isThaiQrPayment(row) ? "" : cleanedBankDescription(row));
    const head = !detail
      ? label
      : detail.startsWith(label)
        ? detail
        : `${label} — ${detail}`;
    const split = loanSplitRemark(row);
    return split ? `${head} (${split})` : head;
  }

  const thaiQr = formatThaiQrPaymentDescription(row);
  if (thaiQr) return thaiQr;

  const internal = formatInternalTransferDescription(row);
  if (internal) return internal;

  const marketplace = formatMarketplaceCustomerDescription(row);
  if (marketplace) return marketplace;

  const narumonCash = formatNarumonCashSalesDescription(row);
  if (narumonCash) return narumonCash;

  const narumonReimburse = formatNarumonDirectorReimbursement(row);
  if (narumonReimburse) return narumonReimburse;

  const dailyNet = formatDailyNetSalesDescription(row);
  if (dailyNet) return dailyNet;

  const fromLookup = normalizePartyDisplayName(
    (row.matched_party_name ?? "").trim(),
  );
  if (fromLookup) return fromLookup;

  const fromNotes = extractCompanyFromNotes(row.match_notes);
  if (fromNotes) return fromNotes;

  return cleanedBankDescription(row);
}

/** @deprecated Kept for callers/tests that still import the old rich reason builder. */
export function formatMatchReason(row: StatementLineRow): string {
  const parts: string[] = [];
  const reason = row.match_reason?.trim();
  const notes = row.match_notes?.trim();
  const refType = row.matched_ref_type?.trim();
  const refId = row.matched_ref_id?.trim();
  const conf = row.match_confidence;

  if (reason) parts.push(reason);
  const refBits = [refType, refId].filter(Boolean);
  if (refBits.length) parts.push(refBits.join(" / "));
  if (notes) parts.push(notes);
  if (conf != null && String(conf).trim() !== "") {
    const n = Number(conf);
    parts.push(
      Number.isFinite(n) ? `confidence=${n.toFixed(2)}` : `confidence=${conf}`,
    );
  }
  return parts.join("\n");
}

export function enrichStatementRows(rows: StatementLineRow[]): EnrichedRow[] {
  return rows.map((row) => {
    const status = normalizeMatchStatus(row.match_status);
    const debit = moneyOrBlank(row.debit);
    const credit = moneyOrBlank(row.credit);

    return {
      account_no: String(row.account_no ?? "").trim() || "UNKNOWN",
      bank_name: String(row.bank_name ?? "").trim() || "BANK",
      source_row_number: row.source_row_number,
      _match_status: status,
      _txn_time_seconds: statementTxnTimeSeconds(row.raw_json),
      "#": 0,
      วันที่: parseDate(row.txn_date),
      "รายการ / ชื่อบริษัท": resolveDescriptionColumn(row),
      ประเภท: formatReportRemark(row),
      เลขที่บิล: formatBillNumbers(row),
      เลขที่เช็ค: extractChequeNumber(row),
      ถอนเงิน: debit,
      ฝากเงิน: credit,
      ยอดคงเหลือ: moneyOrBlank(row.balance_after),
      หมายเหตุ: [loanSplitRemark(row), (row.report_remark ?? "").trim()]
        .filter(Boolean)
        .join(" · "),

    };
  });
}

export function sheetNameForAccount(bankName: string, accountNo: string): string {
  const name = `${bankName}_${accountNo}`.replace(/[:\\/?*[\]]/g, "_");
  return name.slice(0, 31);
}

export function buildAccountSheets(
  rows: EnrichedRow[],
): Map<string, EnrichedRow[]> {
  const groups = new Map<string, EnrichedRow[]>();
  for (const row of rows) {
    const key = `${row.bank_name}\0${row.account_no}`;
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }

  const sheets = new Map<string, EnrichedRow[]>();
  const sortedKeys = [...groups.keys()].sort();
  for (const key of sortedKeys) {
    const group = groups.get(key)!;
    group.sort((a, b) => {
      const da = a.วันที่ instanceof Date ? a.วันที่.getTime() : 0;
      const db = b.วันที่ instanceof Date ? b.วันที่.getTime() : 0;
      if (da !== db) return db - da;
      const ta = a._txn_time_seconds;
      const tb = b._txn_time_seconds;
      if (ta != null && tb != null && ta !== tb) return tb - ta;
      const sa = a.source_row_number ?? -1;
      const sb = b.source_row_number ?? -1;
      if (sa !== sb) return sb - sa;
      return 0;
    });
    group.forEach((r, i) => {
      r["#"] = i + 1;
    });

    const [bank, acct] = key.split("\0");
    let name = sheetNameForAccount(bank, acct);
    const base = name;
    let i = 2;
    while (sheets.has(name)) {
      const suffix = `_${i}`;
      name = base.slice(0, 31 - suffix.length) + suffix;
      i += 1;
    }
    sheets.set(name, group);
  }
  return sheets;
}

export function matchStatusCounts(
  rows: EnrichedRow[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const s = String(row._match_status || "pending");
    counts[s] = (counts[s] ?? 0) + 1;
  }
  return counts;
}

export function reportingYearMonth(asOf = new Date()): { year: number; month: number } {
  // Asia/Bangkok today − 10 days (VAT-style), matching kcw-analytics.
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(asOf);
  const y = Number(parts.find((p) => p.type === "year")?.value);
  const m = Number(parts.find((p) => p.type === "month")?.value);
  const d = Number(parts.find((p) => p.type === "day")?.value);
  const bangkok = new Date(Date.UTC(y, m - 1, d));
  bangkok.setUTCDate(bangkok.getUTCDate() - 10);
  return { year: bangkok.getUTCFullYear(), month: bangkok.getUTCMonth() + 1 };
}

export function monthBounds(year: number, month: number): {
  start: string;
  end: string;
} {
  const start = `${year}-${String(month).padStart(2, "0")}-01`;
  const endMonth = month === 12 ? 1 : month + 1;
  const endYear = month === 12 ? year + 1 : year;
  const end = `${endYear}-${String(endMonth).padStart(2, "0")}-01`;
  return { start, end };
}

