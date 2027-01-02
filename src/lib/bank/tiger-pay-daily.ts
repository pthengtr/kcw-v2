import {
  asNumber,
  asString,
  externalTransferCategory,
  isExternalTransferFlagged,
  isRecord,
  paymentCashList,
  paymentChangeList,
  paymentObject,
} from "@/lib/bank/tiger-pay-format";
import type {
  TigerPayTransaction,
  TigerPayTrTransferQr,
} from "@/lib/bank/tiger-pay-types";

export const TIGER_PAY_DENOMS = [1000, 500, 100, 50, 20, 10, 5, 2, 1] as const;

export type TigerPayChangeLevel = "green" | "orange" | "red";

export type TigerPayDailyBill = {
  tigerPaymentId: number | null;
  paymentNo: string | null;
  paymentType: string;
  status: string;
  amount: number;
  posAmount: number | null;
  cashFloorRemainder: number;
  totalPay: number;
  changeAmount: number;
  posBillNumber: string | null;
  submittedByName: string | null;
  at: string | null;
  /** Set for paymentType "external_transfer" (โอนนอกระบบ) and "tr_qr". */
  externalTransfer?: {
    id: string;
    slipPath: string | null;
    flagged: boolean;
    slipAmount: number | null;
    trQrId?: string | null;
  };
  /** Cash return into Tiger from an expense-cash advance (EXR) — still in cashIn. */
  expenseCashReturn?: {
    id: string | null;
    returnShortCode: number | null;
    requestShortCode: number | null;
  };
  /** Successful cash whose net amount a manager withdrawal returned. */
  reversedByWithdraw?: boolean;
  /** Set for paymentType "withdraw" (manager cash out of the hopper). */
  withdraw?: {
    transactionNo: string;
    refNo: string | null;
    note: string | null;
  };
};

export type TigerPayDailyFloor = {
  posBillNumber: string | null;
  paymentNo: string;
  posAmount: number;
  tigerAmount: number;
  remainder: number;
};

type DailyAttempt = {
  tiger_payment_id: number | null;
  pos_bill_id?: string | null;
  pos_bill_number: string | null;
  submitted_by_name: string | null;
  created_at?: string | null;
  amount?: number | string | null;
};

type DailyVoucher = {
  id?: string | null;
  pos_bill_id?: string | null;
  pos_bill_number?: string | null;
  voucher_num?: string | null;
  amount: number | string | null;
  status: string | null;
  raw_status?: string | null;
  raw_last_show?: unknown;
  submitted_by_name?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type DailyExpenseCashRequest = {
  id: string;
  short_code?: number | null;
  reason?: string | null;
  extra_reason?: string | null;
  requester_name?: string | null;
  amount?: number | string | null;
  status?: string | null;
  reviewed_by_name?: string | null;
  voucher_attempt_id?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
};

export type DailyExpenseCashReturn = {
  id: string;
  short_code?: number | null;
  amount?: number | string | null;
  status?: string | null;
  source_request_id?: string | null;
  request_short_code?: number | null;
  request_reason?: string | null;
  tiger_payment_id?: number | null;
  tiger_payment_no?: string | null;
  returned_at?: string | null;
  created_at?: string | null;
  returner_name?: string | null;
};

export type VoucherCashDirection = "out" | "none";
export type TigerPayVoucherKind = "cn" | "expense_cash";

export type TigerPayDailyVoucher = {
  id: string;
  kind: TigerPayVoucherKind;
  posBillNumber: string | null;
  voucherNum: string | null;
  status: string;
  amount: number;
  /** Baht the cashbox paid out (CN / expense redeem). Cancelled / unused codes are 0. */
  cashMoved: number;
  cashDirection: VoucherCashDirection;
  submittedByName: string | null;
  at: string | null;
  superseded: boolean;
};

export type TigerPayDailyExpenseCash = {
  id: string;
  requestId: string | null;
  shortCode: number | null;
  reason: string;
  requesterName: string | null;
  reviewedByName: string | null;
  posBillNumber: string | null;
  voucherNum: string | null;
  status: string;
  amount: number;
  cashMoved: number;
  cashDirection: VoucherCashDirection;
  at: string | null;
  superseded: boolean;
};

export type TigerPayDailyExpenseCashReturn = {
  id: string;
  returnShortCode: number | null;
  requestId: string | null;
  requestShortCode: number | null;
  reason: string;
  amount: number;
  tigerPaymentId: number | null;
  tigerPaymentNo: string | null;
  returnerName: string | null;
  at: string | null;
};

/** Chatbot เบิกเงิน vouchers use pos_bill_id expense-cash:{uuid} and EXC{n} bill numbers. */
export function isExpenseCashVoucher(row: {
  pos_bill_id?: string | null;
  pos_bill_number?: string | null;
}): boolean {
  const billId = (row.pos_bill_id ?? "").trim().toLowerCase();
  // Returns use expense-cash-return: — do not treat them as withdrawals.
  if (billId.startsWith("expense-cash-return:")) return false;
  if (billId.startsWith("expense-cash:")) return true;
  const billNo = (row.pos_bill_number ?? "").trim().toUpperCase();
  return billNo.startsWith("EXC");
}

/** Unused advance returned into Tiger: expense-cash-return:{uuid} / EXR{n}. */
export function isExpenseCashReturnAttempt(row: {
  pos_bill_id?: string | null;
  pos_bill_number?: string | null;
}): boolean {
  const billId = (row.pos_bill_id ?? "").trim().toLowerCase();
  if (billId.startsWith("expense-cash-return:")) return true;
  const billNo = (row.pos_bill_number ?? "").trim().toUpperCase();
  return billNo.startsWith("EXR");
}

export type TigerPayDailyException = {
  paymentNo: string;
  status: string;
  paymentType: string;
  totalPay: number;
  changeAmount: number;
  remark: string | null;
};

export type TigerPayDailyTrQrPending = {
  id: string;
  posBillNumber: string | null;
  amount: number;
  submittedByName: string | null;
  at: string | null;
};

export type TigerPayDailyRollup = {
  date: string;
  billed: number;
  billedNet: number;
  posBilled: number;
  cashFloorRemainder: number;
  flooredBills: TigerPayDailyFloor[];
  cashIn: number;
  changeOut: number;
  /** Manager withdrawals out of the hopper (not customer change). */
  withdrawOut: number;
  withdrawCount: number;
  reversedCashCount: number;
  /** cashIn − change − manager withdraw − paid CN (POS-comparable; excludes chatbot expense). */
  cashNet: number;
  qrPromptpayIn: number;
  /** cashIn + QR − change − paid CN (POS-comparable; excludes chatbot expense). */
  settledNet: number;
  /** cashNet − expense cash (actual cash left in the Tiger machine). */
  cashNetAfterExpense: number;
  /** settledNet − expense cash (machine truth after chatbot withdrawals). */
  settledNetAfterExpense: number;
  cashSuccessCount: number;
  qrSuccessCount: number;
  successCount: number;
  cancelCount: number;
  failCount: number;
  pendingCount: number;
  otherCount: number;
  changeBillCount: number;
  unspecifiedIn: number;
  denomIn: Record<string, number>;
  denomOut: Record<string, number>;
  methodMix: { key: string; count: number; baht: number }[];
  hourly: { hour: number; billed: number; count: number }[];
  bills: TigerPayDailyBill[];
  exceptions: TigerPayDailyException[];
  /** Customer refund (CN) vouchers only — expense-cash is in expenseCash. */
  vouchers: TigerPayDailyVoucher[];
  voucherUsedCount: number;
  voucherUsedAmount: number;
  /** โอนนอกระบบ: bank transfer outside Tiger. In billed, never in machine cash. */
  externalTransferIn: number;
  externalTransferCount: number;
  externalTransferFlaggedCount: number;
  /** QR โอนบิล TR (K SHOP): paid TR bill QR. Same treatment as โอนนอกระบบ. */
  trQrIn: number;
  trQrCount: number;
  trQrFlaggedCount: number;
  /** Pending QRs created this day. Listed only, excluded from every total. */
  trQrPending: TigerPayDailyTrQrPending[];
  voucherCancelledCount: number;
  voucherPendingCount: number;
  /** Chatbot เบิกเงิน / expense cash withdrawn from the Tiger cashbox. */
  expenseCash: TigerPayDailyExpenseCash[];
  expenseCashOutCount: number;
  expenseCashOutAmount: number;
  /**
   * Unused advance cash put back into Tiger (EXR). Still counted in cashIn /
   * settledNet (machine truth) but excluded from PARTS9-comparable net.
   */
  expenseCashReturns: TigerPayDailyExpenseCashReturn[];
  expenseCashReturnCount: number;
  expenseCashReturnIn: number;
  /**
   * Net adjustment to settledNet for PARTS9 sales compare:
   * + externalTransferIn + trQrIn − expenseCashReturnIn.
   * Expense withdrawals are already outside settledNet (not sales).
   */
  parts9AdjustmentNet: number;
  /** settledNet + parts9AdjustmentNet — compare to PARTS9 daily sales. */
  parts9ComparableNet: number;
  /**
   * parts9ComparableNet − settledNetAfterExpense
   * (= externalTransferIn + trQrIn − expenseCashReturnIn + expenseCashOutAmount).
   * Explains machine-after-expense vs PARTS9-comparable gap.
   */
  parts9MachineDiff: number;
};

export type TigerPayCashSnapshot = {
  id: string;
  captured_at: string;
  biz_day: string;
  trigger: string;
  change_ready: boolean | null;
  change_level: TigerPayChangeLevel;
  change_reasons: string[];
  /** Recycler / change inventory. Disabled cassettes are included from api/dispenser. */
  items: Array<{ type?: string; value: number; amount: number; enabled?: boolean }>;
  total_baht: number;
  /** Device drop-box inventory (api/cash_box via admin JWT). */
  cash_box_items: Array<{ type?: string; value: number; amount: number }>;
  cash_box_total_baht: number;
  shop_code: string;
};

export type TigerPayDailyClose = {
  biz_day: string;
  shop_code: string;
  closed_at: string;
  trigger: string;
  report: Record<string, unknown>;
  locked: boolean;
};

const bangkokDayFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const bangkokHourFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  hourCycle: "h23",
});

export function bangkokDayOf(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  return bangkokDayFmt.format(dt);
}

export function bizDayOf(row: {
  tiger_created_at?: string | null;
  last_received_at?: string | null;
  created_at?: string | null;
}): string | null {
  return (
    bangkokDayOf(row.tiger_created_at) ||
    bangkokDayOf(row.last_received_at) ||
    bangkokDayOf(row.created_at)
  );
}

export function addIsoDays(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  utc.setUTCDate(utc.getUTCDate() + days);
  return utc.toISOString().slice(0, 10);
}

/** Bangkok calendar month that contains `isoDate` (`YYYY-MM-DD`). */
export function bangkokMonthWindow(isoDate: string): {
  yearMonth: string;
  fromIso: string;
  toIso: string;
} {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(isoDate);
  if (!match) {
    throw new Error("Invalid date");
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const yearMonth = `${match[1]}-${match[2]}`;
  const next =
    month === 12
      ? `${year + 1}-01-01`
      : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  return {
    yearMonth,
    fromIso: `${yearMonth}-01T00:00:00+07:00`,
    toIso: `${next}T00:00:00+07:00`,
  };
}

const thaiMonthFmt = new Intl.DateTimeFormat("th-TH", {
  timeZone: "UTC",
  month: "long",
  year: "numeric",
});

export function formatThaiMonth(yearMonth: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) return yearMonth;
  return thaiMonthFmt.format(
    new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1))
  );
}

export type TigerPayKbankQrMonth = {
  yearMonth: string;
  total: number;
  count: number;
};

/** Paid amount for successful KBANK QR rows (total_pay, else amount). */
export function sumKbankQrPaid(
  rows: Array<{
    total_pay?: string | number | null;
    amount?: string | number | null;
  }>
): Pick<TigerPayKbankQrMonth, "total" | "count"> {
  let total = 0;
  for (const row of rows) {
    total += asNumber(row.total_pay) ?? asNumber(row.amount) ?? 0;
  }
  return { total: roundMoney(total), count: rows.length };
}

type KbankQrTigerRow = {
  total_pay?: string | number | null;
  amount?: string | number | null;
  payment_no?: string | null;
  ref_no_1?: string | null;
  ref_no_2?: string | null;
};

type KbankQrCloudRow = {
  paid_amount?: string | number | null;
  amount?: string | number | null;
  ref1?: string | null;
  ref2?: string | null;
};

/**
 * Monthly KBANK QR total = Tiger box `qr` + BackOffice `cloud_qr_payment`.
 * Skip cloud rows whose ref1/ref2 already appear on a Tiger QR so the bank
 * API ceiling check does not double-count the same settlement.
 */
export function mergeKbankQrMonthPaid(input: {
  tigerRows: KbankQrTigerRow[];
  cloudRows: KbankQrCloudRow[];
}): Pick<TigerPayKbankQrMonth, "total" | "count"> {
  const tigerRefs = new Set<string>();
  for (const row of input.tigerRows) {
    for (const ref of [row.payment_no, row.ref_no_1, row.ref_no_2]) {
      const value = (ref ?? "").trim();
      if (value) tigerRefs.add(value);
    }
  }
  const cloudOnly = input.cloudRows.filter((row) => {
    for (const ref of [row.ref1, row.ref2]) {
      const value = (ref ?? "").trim();
      if (value && tigerRefs.has(value)) return false;
    }
    return true;
  });
  return sumKbankQrPaid([
    ...input.tigerRows,
    ...cloudOnly.map((row) => ({
      total_pay: row.paid_amount,
      amount: row.amount,
    })),
  ]);
}

function money(value: unknown): number {
  const n = asNumber(value);
  return n == null ? 0 : n;
}

const WITHDRAW_DENOMS: { value: number; dispense: string; requested: string }[] = [
  { value: 1000, dispense: "dispense1000", requested: "banknote1000" },
  { value: 500, dispense: "dispense500", requested: "banknote500" },
  { value: 100, dispense: "dispense100", requested: "banknote100" },
  { value: 50, dispense: "dispense50", requested: "banknote50" },
  { value: 20, dispense: "dispense20", requested: "banknote20" },
  { value: 10, dispense: "dispense10", requested: "coin10" },
  { value: 5, dispense: "dispense5", requested: "coin5" },
  { value: 2, dispense: "dispense2", requested: "coin2" },
  { value: 1, dispense: "dispense1", requested: "coin1" },
];

function withdrawDenomPieces(
  payload: Record<string, unknown> | null
): { value: number; amount: number }[] {
  if (!payload) return [];
  const dispensed: { value: number; amount: number }[] = [];
  const requested: { value: number; amount: number }[] = [];
  let dispensedTotal = 0;
  for (const denom of WITHDRAW_DENOMS) {
    const outCount = asNumber(payload[denom.dispense]) ?? 0;
    const reqCount = asNumber(payload[denom.requested]) ?? 0;
    if (outCount > 0) {
      dispensed.push({ value: denom.value, amount: outCount });
      dispensedTotal += denom.value * outCount;
    }
    if (reqCount > 0) requested.push({ value: denom.value, amount: reqCount });
  }
  const amount = money(payload.dispenseAmount ?? payload.amount);
  if (
    dispensed.length > 0 &&
    (amount <= 0 || Math.abs(dispensedTotal - amount) <= 0.01)
  ) {
    return dispensed;
  }
  return requested.length > 0 ? requested : dispensed;
}

function reversedCashPaymentNos(
  transactions: TigerPayTransaction[],
  withdrawals: TigerPayWithdrawRow[]
): Set<string> {
  const byNo = new Map(transactions.map((row) => [row.payment_no, row]));
  const reversed = new Set<string>();
  for (const withdraw of withdrawals) {
    const ref = (withdraw.ref_no ?? "").trim();
    const payment = byNo.get(ref);
    if (!payment) continue;
    if ((payment.status ?? "").trim().toLowerCase() !== "success") continue;
    if ((payment.payment_type ?? "").trim().toLowerCase() !== "cash") continue;
    if (Math.abs(money(withdraw.amount) - money(payment.amount)) > 0.009) continue;
    reversed.add(ref);
  }
  return reversed;
}

function uncountedCashIn(
  transactions: TigerPayTransaction[],
  withdrawals: TigerPayWithdrawRow[]
): number {
  const byNo = new Map(transactions.map((row) => [row.payment_no, row]));
  const seen = new Set<string>();
  let total = 0;
  for (const withdraw of withdrawals) {
    const ref = (withdraw.ref_no ?? "").trim();
    if (!ref || seen.has(ref)) continue;
    const payment = byNo.get(ref);
    if (!payment) continue;
    if ((payment.status ?? "").trim().toLowerCase() === "success") continue;
    if ((payment.payment_type ?? "").trim().toLowerCase() !== "cash") continue;
    const inserted = money(payment.total_pay);
    if (inserted <= 0) continue;
    if (Math.abs(money(withdraw.amount) - inserted) > 0.009) continue;
    seen.add(ref);
    total = roundMoney(total + inserted);
  }
  return total;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function attemptPosAmount(attempt: DailyAttempt | undefined): number | null {
  if (!attempt) return null;
  return asNumber(attempt.amount);
}

function isVoucherUsedStatus(status: string): boolean {
  return status === "used" || status === "success";
}

function isVoucherCancelledStatus(status: string): boolean {
  return status === "cancel" || status === "cancelled";
}

function voucherShowRecord(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  if (isRecord(raw.voucher)) return raw.voucher;
  return raw;
}

function isCancelledVoucher(row: {
  status: string;
  raw_status?: string | null;
  raw_last_show?: unknown;
}): boolean {
  const show = voucherShowRecord(row.raw_last_show);
  const note = (asString(show?.note) ?? "").trim().toLowerCase();
  const rawStatus = (row.raw_status ?? "").trim().toLowerCase();
  return (
    isVoucherCancelledStatus(row.status) ||
    isVoucherCancelledStatus(note) ||
    isVoucherCancelledStatus(rawStatus)
  );
}

/**
 * Cash the cashbox actually moved for a voucher QR.
 * Redeem: used=1 and balance=0, note is not cancelled → cash OUT.
 * A void before redeem stays at 0, even when Tiger later shows used=1
 * with note=cancelled and the balance unchanged.
 * If companion status was corrected to used, cash already left during that
 * cancel and the stale Tiger note does not zero the payout.
 */
export function classifyVoucherCash(row: {
  amount: number;
  status: string;
  raw_status?: string | null;
  raw_last_show?: unknown;
}): { direction: VoucherCashDirection; amount: number } {
  const amount = row.amount > 0 ? row.amount : 0;
  const status = (row.status ?? "").trim().toLowerCase();
  const show = voucherShowRecord(row.raw_last_show);
  const usedFlag = show ? asNumber(show.used) : null;
  const balance = show ? asNumber(show.balance) : null;
  if (
    isVoucherUsedStatus(status) &&
    amount > 0 &&
    isCancelledVoucher(row)
  ) {
    return { direction: "out", amount };
  }
  if (isCancelledVoucher(row)) {
    return { direction: "none", amount: 0 };
  }
  if (show) {
    return usedFlag === 1 && balance === 0 && amount > 0
      ? { direction: "out", amount }
      : { direction: "none", amount: 0 };
  }
  if (isVoucherUsedStatus(status) && amount > 0) {
    return { direction: "out", amount };
  }
  return { direction: "none", amount: 0 };
}

/** Cash the cashbox paid for this QR. Cancelled codes (used=1 but note=cancelled) are 0. */
export function voucherCashMoved(row: {
  amount: number;
  status: string;
  raw_status?: string | null;
  raw_last_show?: unknown;
}): number {
  const move = classifyVoucherCash(row);
  return move.direction === "out" ? move.amount : 0;
}

/** Cancelled codes on a bill that later paid out are history, not a second cash move. */
export function markSupersededVouchers(
  rows: TigerPayDailyVoucher[]
): TigerPayDailyVoucher[] {
  const paidBills = new Set(
    rows
      .filter((row) => row.cashMoved > 0 && row.posBillNumber)
      .map((row) => row.posBillNumber as string)
  );
  return rows.map((row) => ({
    ...row,
    superseded: Boolean(
      row.posBillNumber &&
        paidBills.has(row.posBillNumber) &&
        row.cashMoved === 0 &&
        isVoucherCancelledStatus(row.status)
    ),
  }));
}

function bump(map: Record<string, number>, key: string, by: number) {
  map[key] = (map[key] ?? 0) + by;
}

export function emptyDenomMap(): Record<string, number> {
  return Object.fromEntries(TIGER_PAY_DENOMS.map((d) => [String(d), 0]));
}

export type TigerPayCloudQrRow = {
  id: string | null;
  pos_bill_number: string | null;
  amount: number | string | null;
  paid_amount: number | string | null;
  status: string | null;
  ref1: string | null;
  ref2: string | null;
  submitted_by_name: string | null;
  created_at: string | null;
  paid_at: string | null;
};

export type TigerPayWithdrawRow = {
  tiger_transaction_id: number | null;
  transaction_no: string | null;
  amount: number | string | null;
  status: string | null;
  ref_no: string | null;
  note: string | null;
  submitted_by_name: string | null;
  tiger_created_at: string | null;
  payload?: unknown;
};

export type TigerPayExternalTransferRow = {
  id: string | null;
  pos_bill_number: string | null;
  bill_amount: number | string | null;
  slip_amount?: number | string | null;
  amount_match?: boolean | null;
  ai_status?: string | null;
  slip_path?: string | null;
  category?: string | null;
  tr_qr_id?: string | null;
  status: string | null;
  submitted_by_name: string | null;
  created_at: string | null;
};

export function rollupTigerPayDay(input: {
  date: string;
  shopCode: string;
  transactions: TigerPayTransaction[];
  attempts?: DailyAttempt[];
  vouchers?: DailyVoucher[];
  cloudQrRows?: TigerPayCloudQrRow[];
  externalTransferRows?: TigerPayExternalTransferRow[];
  trQrRows?: TigerPayTrTransferQr[];
  withdrawRows?: TigerPayWithdrawRow[];
  expenseCashRequests?: DailyExpenseCashRequest[];
  expenseCashReturns?: DailyExpenseCashReturn[];
}): TigerPayDailyRollup {
  const rows = input.transactions.filter((row) => {
    if (input.shopCode && row.shop_code && row.shop_code !== input.shopCode) {
      return false;
    }
    return bizDayOf(row) === input.date;
  });

  const attemptByPayment = new Map<number, DailyAttempt>();
  for (const attempt of input.attempts ?? []) {
    if (attempt.tiger_payment_id == null) continue;
    if (!attemptByPayment.has(attempt.tiger_payment_id)) {
      attemptByPayment.set(attempt.tiger_payment_id, attempt);
    }
  }

  const returnByPaymentId = new Map<number, DailyExpenseCashReturn>();
  for (const row of input.expenseCashReturns ?? []) {
    if ((row.status ?? "").trim().toLowerCase() !== "returned") continue;
    if (row.tiger_payment_id == null) continue;
    if (!returnByPaymentId.has(row.tiger_payment_id)) {
      returnByPaymentId.set(row.tiger_payment_id, row);
    }
  }

  const denomIn = emptyDenomMap();
  const denomOut = emptyDenomMap();
  const methodMap = new Map<string, { count: number; baht: number }>();
  const hourly = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    billed: 0,
    count: 0,
  }));
  const bills: TigerPayDailyBill[] = [];
  const exceptions: TigerPayDailyException[] = [];
  const flooredBills: TigerPayDailyFloor[] = [];

  let billed = 0;
  let posBilled = 0;
  let cashFloorRemainder = 0;
  let cashIn = 0;
  let changeOut = 0;
  let withdrawOut = 0;
  let withdrawCount = 0;
  const dayWithdrawals = (input.withdrawRows ?? []).filter((row) => {
    if ((row.status ?? "").trim().toLowerCase() !== "success") return false;
    return bizDayOf({ tiger_created_at: row.tiger_created_at ?? null }) === input.date;
  });
  const reversedPaymentNos = reversedCashPaymentNos(rows, dayWithdrawals);
  let qrPromptpayIn = 0;
  let cashSuccessCount = 0;
  let qrSuccessCount = 0;
  let successCount = 0;
  let cancelCount = 0;
  let failCount = 0;
  let pendingCount = 0;
  let otherCount = 0;
  let changeBillCount = 0;
  let unspecifiedIn = 0;
  const expenseCashReturns: TigerPayDailyExpenseCashReturn[] = [];
  let expenseCashReturnIn = 0;
  const seenReturnIds = new Set<string>();

  for (const row of rows) {
    const status = (row.status ?? "").trim().toLowerCase();
    const paymentType = (row.payment_type ?? "").trim().toLowerCase();
    const amount = money(row.amount);
    const totalPay = money(row.total_pay);
    const changeAmount = money(row.change_amount);
    const attempt = attemptByPayment.get(row.tiger_payment_id);
    const returnRow = returnByPaymentId.get(row.tiger_payment_id);
    const isCashReturn =
      status === "success" &&
      paymentType === "cash" &&
      (Boolean(returnRow) || isExpenseCashReturnAttempt(attempt ?? {}));
    const reversedByWithdraw =
      status === "success" &&
      paymentType === "cash" &&
      reversedPaymentNos.has(row.payment_no);
    const posAmount = attemptPosAmount(attempt);
    const payment = paymentObject(row.payload);
    const inserted = paymentCashList(payment);
    const changePieces = paymentChangeList(payment);
    const listedIn = inserted.reduce((sum, piece) => sum + piece.value * piece.amount, 0);
    let billFloorRemainder = 0;

    if (status === "success") successCount += 1;
    else if (status === "cancel" || status === "cancelled") cancelCount += 1;
    else if (status === "fail" || status === "failed") failCount += 1;
    else if (status === "pending" || status === "pendingapproval" || status === "change") {
      pendingCount += 1;
    } else otherCount += 1;

    if (status === "success" && !reversedByWithdraw) {
      billed += amount;
      posBilled += posAmount ?? amount;
      if (paymentType === "cash" && posAmount != null && !isCashReturn) {
        const remainder = roundMoney(posAmount - amount);
        if (remainder > 0.0001) {
          billFloorRemainder = remainder;
          cashFloorRemainder = roundMoney(cashFloorRemainder + remainder);
          flooredBills.push({
            posBillNumber: attempt?.pos_bill_number ?? null,
            paymentNo: row.payment_no,
            posAmount,
            tigerAmount: amount,
            remainder,
          });
        }
      }
      const mix = methodMap.get(paymentType) ?? { count: 0, baht: 0 };
      mix.count += 1;
      mix.baht += amount;
      methodMap.set(paymentType, mix);
      const at = row.tiger_created_at || row.last_received_at;
      if (at) {
        const hour = Number(bangkokHourFmt.format(new Date(at)));
        if (Number.isFinite(hour) && hourly[hour]) {
          hourly[hour].billed += amount;
          hourly[hour].count += 1;
        }
      }
      if (paymentType === "cash") {
        cashSuccessCount += 1;
        // Machine truth: returns still enter the cashbox (keep in cashIn).
        cashIn += totalPay;
        changeOut += changeAmount;
        if (changeAmount > 0) changeBillCount += 1;
        for (const piece of inserted) bump(denomIn, String(piece.value), piece.amount);
        const gap = totalPay - listedIn;
        if (gap > 0.009) unspecifiedIn += gap;
        for (const piece of changePieces) bump(denomOut, String(piece.value), piece.amount);
        if (isCashReturn) {
          const returnAmount = totalPay > 0 ? totalPay : amount;
          expenseCashReturnIn = roundMoney(expenseCashReturnIn + returnAmount);
          const returnId =
            returnRow?.id ??
            `exr-${row.tiger_payment_id ?? row.payment_no}`;
          if (!seenReturnIds.has(returnId)) {
            seenReturnIds.add(returnId);
            const reason = (returnRow?.request_reason ?? "").trim() || "คืนเงินเข้าตู้";
            expenseCashReturns.push({
              id: returnId,
              returnShortCode:
                returnRow?.short_code != null ? Number(returnRow.short_code) : null,
              requestId: returnRow?.source_request_id ?? null,
              requestShortCode:
                returnRow?.request_short_code != null
                  ? Number(returnRow.request_short_code)
                  : null,
              reason,
              amount: returnAmount,
              tigerPaymentId: row.tiger_payment_id,
              tigerPaymentNo: row.payment_no,
              returnerName: returnRow?.returner_name ?? attempt?.submitted_by_name ?? null,
              at: returnRow?.returned_at || at,
            });
          }
        }
      } else if (paymentType === "qr" || paymentType === "promptpay") {
        qrSuccessCount += 1;
        qrPromptpayIn += totalPay;
      }
    } else if (reversedByWithdraw) {
      // Cash entered and change left, then a manager withdrawal returned the net.
      // Keep the machine movement; the sale is excluded from billed totals.
      cashSuccessCount += 1;
      cashIn += totalPay;
      changeOut += changeAmount;
      if (changeAmount > 0) changeBillCount += 1;
      for (const piece of inserted) bump(denomIn, String(piece.value), piece.amount);
      const gap = totalPay - listedIn;
      if (gap > 0.009) unspecifiedIn += gap;
      for (const piece of changePieces) bump(denomOut, String(piece.value), piece.amount);
    } else if (inserted.length > 0 || changePieces.length > 0 || changeAmount > 0) {
      exceptions.push({
        paymentNo: row.payment_no,
        status,
        paymentType,
        totalPay,
        changeAmount,
        remark: row.remark,
      });
      for (const piece of inserted) bump(denomIn, String(piece.value), piece.amount);
      for (const piece of changePieces) bump(denomOut, String(piece.value), piece.amount);
    }

    if (status === "success" && paymentType === "cash" && inserted.length === 0 && totalPay > 0) {
      exceptions.push({
        paymentNo: row.payment_no,
        status,
        paymentType,
        totalPay,
        changeAmount,
        remark: "ไม่ระบุใบ (cashList ว่าง)",
      });
    }

    bills.push({
      tigerPaymentId: row.tiger_payment_id,
      paymentNo: row.payment_no,
      paymentType,
      status,
      amount,
      posAmount,
      cashFloorRemainder: billFloorRemainder,
      totalPay,
      changeAmount,
      posBillNumber: attempt?.pos_bill_number ?? null,
      submittedByName: attempt?.submitted_by_name ?? null,
      at: row.tiger_created_at || row.last_received_at,
      reversedByWithdraw: reversedByWithdraw || undefined,
      expenseCashReturn: isCashReturn
        ? {
            id: returnRow?.id ?? null,
            returnShortCode:
              returnRow?.short_code != null ? Number(returnRow.short_code) : null,
            requestShortCode:
              returnRow?.request_short_code != null
                ? Number(returnRow.request_short_code)
                : null,
          }
        : undefined,
    });
  }

  for (const cloud of input.cloudQrRows ?? []) {
    if ((cloud.status ?? "").trim() !== "C") continue;
    const at = cloud.paid_at || cloud.created_at;
    if (bizDayOf({ tiger_created_at: at ?? null }) !== input.date) continue;
    const paid = money(cloud.paid_amount ?? cloud.amount);
    const billedAmount = money(cloud.amount);
    successCount += 1;
    qrSuccessCount += 1;
    qrPromptpayIn += paid;
    billed += billedAmount;
    posBilled += billedAmount;
    const mix = methodMap.get("cloud_qr") ?? { count: 0, baht: 0 };
    mix.count += 1;
    mix.baht += billedAmount;
    methodMap.set("cloud_qr", mix);
    if (at) {
      const hour = Number(bangkokHourFmt.format(new Date(at)));
      if (Number.isFinite(hour) && hourly[hour]) {
        hourly[hour].billed += billedAmount;
        hourly[hour].count += 1;
      }
    }
    bills.push({
      tigerPaymentId: null,
      paymentNo: cloud.ref1 ?? cloud.id,
      paymentType: "cloud_qr",
      status: "success",
      amount: billedAmount,
      posAmount: billedAmount,
      cashFloorRemainder: 0,
      totalPay: paid,
      changeAmount: 0,
      posBillNumber: cloud.pos_bill_number ?? null,
      submittedByName: cloud.submitted_by_name ?? null,
      at,
    });
  }

  cashIn = roundMoney(cashIn + uncountedCashIn(rows, dayWithdrawals));
  for (const withdraw of dayWithdrawals) {
    const amount = money(withdraw.amount);
    withdrawCount += 1;
    withdrawOut = roundMoney(withdrawOut + amount);
    const payload = isRecord(withdraw.payload) ? withdraw.payload : null;
    for (const piece of withdrawDenomPieces(payload)) {
      bump(denomOut, String(piece.value), piece.amount);
    }
    const ref = (withdraw.ref_no ?? "").trim();
    const matched = ref
      ? rows.find((row) => row.payment_no === ref)
      : undefined;
    const attempt = matched ? attemptByPayment.get(matched.tiger_payment_id) : undefined;
    bills.push({
      tigerPaymentId: null,
      paymentNo: withdraw.transaction_no,
      paymentType: "withdraw",
      status: "success",
      amount,
      posAmount: null,
      cashFloorRemainder: 0,
      totalPay: 0,
      changeAmount: amount,
      posBillNumber: attempt?.pos_bill_number ?? null,
      submittedByName: withdraw.submitted_by_name ?? null,
      at: withdraw.tiger_created_at,
      withdraw: {
        transactionNo: withdraw.transaction_no ?? "",
        refNo: withdraw.ref_no,
        note: withdraw.note,
      },
    });
  }

  let externalTransferIn = 0;
  let externalTransferCount = 0;
  let externalTransferFlaggedCount = 0;
  let trQrIn = 0;
  let trQrCount = 0;
  let trQrFlaggedCount = 0;
  for (const transfer of input.externalTransferRows ?? []) {
    if ((transfer.status ?? "recorded").trim().toLowerCase() !== "recorded") {
      continue;
    }
    const at = transfer.created_at;
    if (bizDayOf({ tiger_created_at: at ?? null }) !== input.date) continue;
    const amount = money(transfer.bill_amount);
    const flagged = isExternalTransferFlagged(transfer);
    const isTrQr = externalTransferCategory(transfer.category) === "tr_qr";
    const method = isTrQr ? "tr_qr" : "external_transfer";
    if (isTrQr) {
      trQrCount += 1;
      trQrIn = roundMoney(trQrIn + amount);
      if (flagged) trQrFlaggedCount += 1;
    } else {
      externalTransferCount += 1;
      externalTransferIn = roundMoney(externalTransferIn + amount);
      if (flagged) externalTransferFlaggedCount += 1;
    }
    // Counts toward billed / POS totals, but never cashIn / qrPromptpayIn:
    // the money did not touch the Tiger machine.
    successCount += 1;
    billed += amount;
    posBilled += amount;
    const mix = methodMap.get(method) ?? { count: 0, baht: 0 };
    mix.count += 1;
    mix.baht += amount;
    methodMap.set(method, mix);
    if (at) {
      const hour = Number(bangkokHourFmt.format(new Date(at)));
      if (Number.isFinite(hour) && hourly[hour]) {
        hourly[hour].billed += amount;
        hourly[hour].count += 1;
      }
    }
    bills.push({
      tigerPaymentId: null,
      paymentNo: transfer.id,
      paymentType: method,
      status: "success",
      amount,
      posAmount: amount,
      cashFloorRemainder: 0,
      totalPay: amount,
      changeAmount: 0,
      posBillNumber: transfer.pos_bill_number ?? null,
      submittedByName: transfer.submitted_by_name ?? null,
      at,
      externalTransfer: {
        id: transfer.id ?? "",
        slipPath: transfer.slip_path ?? null,
        flagged,
        slipAmount:
          transfer.slip_amount == null ? null : money(transfer.slip_amount),
        ...(isTrQr ? { trQrId: transfer.tr_qr_id ?? null } : {}),
      },
    });
  }

  const trQrPending: TigerPayDailyTrQrPending[] = (input.trQrRows ?? [])
    .filter(
      (row) =>
        (row.status ?? "").trim().toLowerCase() === "pending" &&
        bangkokDayOf(row.created_at) === input.date
    )
    .map((row) => ({
      id: row.id,
      posBillNumber: row.pos_bill_number ?? null,
      amount: money(row.amount),
      submittedByName: row.submitted_by_name ?? row.submitted_by ?? null,
      at: row.created_at ?? null,
    }))
    .sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));

  const vouchersForDay = (input.vouchers ?? []).filter((row) => {
    return (
      bizDayOf({ created_at: row.created_at ?? null }) === input.date ||
      bizDayOf({ created_at: row.updated_at ?? null }) === input.date
    );
  });
  const requestByAttempt = new Map<string, DailyExpenseCashRequest>();
  for (const request of input.expenseCashRequests ?? []) {
    const attemptId = (request.voucher_attempt_id ?? "").trim();
    if (attemptId) requestByAttempt.set(attemptId, request);
  }
  const allVoucherRows: TigerPayDailyVoucher[] = markSupersededVouchers(
    vouchersForDay.map((row, index) => {
      const status = (row.status ?? "").trim().toLowerCase() || "unknown";
      const amount = money(row.amount);
      const move = classifyVoucherCash({
        amount,
        status,
        raw_status: row.raw_status,
        raw_last_show: row.raw_last_show,
      });
      const kind: TigerPayVoucherKind = isExpenseCashVoucher(row)
        ? "expense_cash"
        : "cn";
      return {
        id: row.id ?? `voucher-${index}`,
        kind,
        posBillNumber: row.pos_bill_number ?? null,
        voucherNum: row.voucher_num ?? null,
        status,
        amount,
        cashMoved: move.direction === "out" ? move.amount : 0,
        cashDirection: move.direction,
        submittedByName: row.submitted_by_name ?? null,
        at: row.updated_at || row.created_at || null,
        superseded: false,
      };
    })
  );
  const voucherRows = allVoucherRows.filter((row) => row.kind === "cn");
  const expenseVoucherRows = allVoucherRows.filter(
    (row) => row.kind === "expense_cash"
  );
  const expenseCash: TigerPayDailyExpenseCash[] = expenseVoucherRows.map(
    (row) => {
      const request = requestByAttempt.get(row.id);
      const reasonParts = [
        (request?.reason ?? "").trim(),
        (request?.extra_reason ?? "").trim(),
      ].filter(Boolean);
      return {
        id: row.id,
        requestId: request?.id ?? null,
        shortCode:
          request?.short_code != null ? Number(request.short_code) : null,
        reason: reasonParts.join(" · ") || "เบิกเงิน",
        requesterName: request?.requester_name ?? null,
        reviewedByName:
          request?.reviewed_by_name ?? row.submittedByName ?? null,
        posBillNumber: row.posBillNumber,
        voucherNum: row.voucherNum,
        status: row.status,
        amount: row.amount,
        cashMoved: row.cashMoved,
        cashDirection: row.cashDirection,
        at: row.at,
        superseded: row.superseded,
      };
    }
  );
  const voucherUsed = voucherRows.filter((row) => row.cashMoved > 0);
  const voucherPending = voucherRows.filter((row) => row.status === "pending");
  const voucherCancelled = voucherRows.filter(
    (row) => isVoucherCancelledStatus(row.status) && !row.superseded
  );
  const voucherUsedAmount = roundMoney(
    voucherUsed.reduce((sum, row) => sum + row.cashMoved, 0)
  );
  const expenseCashOut = expenseCash.filter((row) => row.cashMoved > 0);
  const expenseCashOutAmount = roundMoney(
    expenseCashOut.reduce((sum, row) => sum + row.cashMoved, 0)
  );
  // Cashbox confirmed in (success payments) minus cashbox confirmed CN out.
  // Cancelled CN is always pre-redeem — never cash in.
  // Expense cash is not a sales / POS credit note — keep cashNet/settledNet
  // POS-comparable for machine+CN, and expose after-expense for machine truth.
  // Cash returns (EXR) stay in cashIn/settledNet (money did enter the box) but
  // are stripped in parts9ComparableNet so PARTS9 sales are not inflated.
  const billedNet = roundMoney(billed - voucherUsedAmount);
  const cashNet = roundMoney(cashIn - changeOut - withdrawOut - voucherUsedAmount);
  const settledNet = roundMoney(cashNet + qrPromptpayIn);
  const cashNetAfterExpense = roundMoney(cashNet - expenseCashOutAmount);
  const settledNetAfterExpense = roundMoney(settledNet - expenseCashOutAmount);
  const parts9AdjustmentNet = roundMoney(
    externalTransferIn + trQrIn - expenseCashReturnIn
  );
  const parts9ComparableNet = roundMoney(settledNet + parts9AdjustmentNet);
  const parts9MachineDiff = roundMoney(
    parts9ComparableNet - settledNetAfterExpense
  );

  return {
    date: input.date,
    billed,
    billedNet,
    posBilled,
    cashFloorRemainder,
    flooredBills,
    cashIn,
    changeOut,
    withdrawOut,
    withdrawCount,
    reversedCashCount: reversedPaymentNos.size,
    cashNet,
    qrPromptpayIn,
    settledNet,
    cashNetAfterExpense,
    settledNetAfterExpense,
    cashSuccessCount,
    qrSuccessCount,
    successCount,
    cancelCount,
    failCount,
    pendingCount,
    otherCount,
    changeBillCount,
    unspecifiedIn,
    denomIn,
    denomOut,
    methodMix: [...methodMap.entries()].map(([key, value]) => ({
      key,
      ...value,
    })),
    hourly,
    bills: bills.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")),
    exceptions,
    vouchers: voucherRows.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")),
    voucherUsedCount: voucherUsed.length,
    voucherUsedAmount,
    externalTransferIn,
    externalTransferCount,
    externalTransferFlaggedCount,
    trQrIn,
    trQrCount,
    trQrFlaggedCount,
    trQrPending,
    voucherCancelledCount: voucherCancelled.length,
    voucherPendingCount: voucherPending.length,
    expenseCash: expenseCash.sort((a, b) =>
      (b.at ?? "").localeCompare(a.at ?? "")
    ),
    expenseCashOutCount: expenseCashOut.length,
    expenseCashOutAmount,
    expenseCashReturns: expenseCashReturns.sort((a, b) =>
      (b.at ?? "").localeCompare(a.at ?? "")
    ),
    expenseCashReturnCount: expenseCashReturns.length,
    expenseCashReturnIn,
    parts9AdjustmentNet,
    parts9ComparableNet,
    parts9MachineDiff,
  };
}

export function hopperItemCounts(
  items: TigerPayCashSnapshot["items"] | null | undefined
): Record<string, number> {
  const counts = emptyDenomMap();
  for (const item of items ?? []) {
    const value = asNumber(item.value);
    const amount = asNumber(item.amount);
    if (value == null || amount == null) continue;
    bump(counts, String(value), amount);
  }
  return counts;
}

export function mapCashSnapshot(row: unknown): TigerPayCashSnapshot | null {
  if (!isRecord(row)) return null;
  const id = asString(row.id);
  const capturedAt = asString(row.captured_at);
  if (!id || !capturedAt) return null;
  const levelRaw = (asString(row.change_level) ?? "green").toLowerCase();
  const changeLevel: TigerPayChangeLevel =
    levelRaw === "red" || levelRaw === "orange" ? levelRaw : "green";
  const items = Array.isArray(row.items)
    ? row.items.flatMap((item) => {
        if (!isRecord(item)) return [];
        const value = asNumber(item.value);
        const amount = asNumber(item.amount);
        if (value == null || amount == null) return [];
        return [
          {
            type: asString(item.type) ?? undefined,
            value,
            amount,
            ...(item.enabled === false ? { enabled: false as const } : {}),
          },
        ];
      })
    : [];
  const reasons = Array.isArray(row.change_reasons)
    ? row.change_reasons.map((reason) => String(reason))
    : [];
  const cashBoxItems = Array.isArray(row.cash_box_items)
    ? row.cash_box_items.flatMap((item) => {
        if (!isRecord(item)) return [];
        const value = asNumber(item.value);
        const amount = asNumber(item.amount);
        if (value == null || amount == null) return [];
        return [
          {
            type: asString(item.type) ?? undefined,
            value,
            amount,
          },
        ];
      })
    : [];
  return {
    id,
    captured_at: capturedAt,
    biz_day: asString(row.biz_day) ?? "",
    trigger: asString(row.trigger) ?? "",
    change_ready: typeof row.change_ready === "boolean" ? row.change_ready : null,
    change_level: changeLevel,
    change_reasons: reasons,
    items,
    total_baht: asNumber(row.total_baht) ?? 0,
    cash_box_items: cashBoxItems,
    cash_box_total_baht: asNumber(row.cash_box_total_baht) ?? 0,
    shop_code: asString(row.shop_code) ?? "1",
  };
}

export function mapDailyClose(row: unknown): TigerPayDailyClose | null {
  if (!isRecord(row)) return null;
  const bizDay = asString(row.biz_day);
  const shopCode = asString(row.shop_code);
  const closedAt = asString(row.closed_at);
  if (!bizDay || !shopCode || !closedAt) return null;
  return {
    biz_day: bizDay,
    shop_code: shopCode,
    closed_at: closedAt,
    trigger: asString(row.trigger) ?? "",
    report: isRecord(row.report) ? row.report : {},
    locked: Boolean(row.locked),
  };
}

export function countMap(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    const n = asNumber(raw);
    if (n == null) continue;
    out[key] = n;
  }
  return out;
}
