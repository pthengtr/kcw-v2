/**
 * Persistent PV series starts at Buddhist YYMM 6911 (Nov 2569 / Gregorian 2026-11).
 * Existing numbers before this cutoff stay immutable; new issues are refused.
 */
export const PV_SERIES_FROM = "6911";

/** @deprecated Use PV_SERIES_FROM; kept for older imports during transition. */
export const PV_AUTO_ISSUE_FROM = "2026-11-01";

export type PvIssueReceipt = {
  doc_type?: string | null;
  pv_number?: string | null;
  /** Soft-cancel timestamp; number kept for history / no-reuse. */
  pv_cancelled_at?: string | Date | null;
  /** Staff reason when soft-cancelling; set with `pv_cancelled_at`. */
  pv_cancel_reason?: string | null;
  /** Staff chose "ไม่ออกใบสำคัญจ่าย"; no PV number is assigned. Null = pending/issued. */
  pv_waived_at?: string | Date | null;
  payment_date?: string | Date | null;
  payment_uuid?: string | null;
  payment_method?: {
    payment_description?: string | null;
    voucher_type?: string | null;
  } | null;
};

/** Active PV shown on the normal voucher list (not soft-cancelled). */
export function hasActiveExpensePv(
  receipt: Pick<PvIssueReceipt, "pv_number" | "pv_cancelled_at">
): boolean {
  if (!receipt.pv_number) return false;
  if (receipt.pv_cancelled_at == null || receipt.pv_cancelled_at === "") {
    return true;
  }
  return false;
}

/** Cancelled PV kept for audit / history on the bill detail page. */
export function hasCancelledExpensePv(
  receipt: Pick<PvIssueReceipt, "pv_number" | "pv_cancelled_at">
): boolean {
  return !!receipt.pv_number && !hasActiveExpensePv(receipt);
}

/** True when a calendar payment date is present (ISO day or Date). */
export function hasExpensePaymentDate(
  value: string | Date | null | undefined
): boolean {
  if (value instanceof Date) return !Number.isNaN(value.getTime());
  if (typeof value === "string") return /^\d{4}-\d{2}-\d{2}/.test(value.trim());
  return false;
}

/** Parse `YYYY-MM-DD` (or Date) as a local calendar day. */
export function parseExpensePaymentDay(
  value: string | Date
): Date | null {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value).trim());
  if (!m) {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Local today as `YYYY-MM-DD`. */
export function todayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Local calendar day as `YYYY-MM-DD`, or null when the value is not a date. */
export function expenseIsoDay(
  value: string | Date | null | undefined
): string | null {
  if (value == null || value === "") return null;
  const d = parseExpensePaymentDay(value);
  if (!d) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Calendar day the voucher list shows as วันที่ชำระ.
 * `payment_date` when set; otherwise the bill date (`receipt_date`), which is
 * what the table already displays in that column.
 */
export function displayedExpensePaymentDay(
  paymentDate: string | Date | null | undefined,
  receiptDate?: string | Date | null
): string | null {
  if (paymentDate) {
    const paid = expenseIsoDay(paymentDate);
    if (paid) return paid;
  }
  if (receiptDate) {
    const bill = expenseIsoDay(receiptDate);
    if (bill) return bill;
  }
  return null;
}

/**
 * Default วันที่ใบสำคัญจ่าย when issuing a PV.
 * Uses the date shown as วันที่ชำระ (payment date, else bill date).
 * Falls back to today only when both are empty.
 */
export function defaultExpenseVoucherDate(
  paymentDate: string | Date | null | undefined,
  now = new Date(),
  receiptDate?: string | Date | null
): string {
  return displayedExpensePaymentDay(paymentDate, receiptDate) ?? todayIsoDate(now);
}

/**
 * Buddhist YYMM used in PV / 3PV document numbers (calendar month of voucher date).
 */
export function buddhistYyMmFromDate(value: Date | string): string {
  const d = parseExpensePaymentDay(value);
  if (!d) throw new Error("Invalid date for PV series month");
  const yy = String((d.getFullYear() + 543) % 100).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${yy}${mm}`;
}

export function isPvSeriesAllowed(voucherDate: Date | string): boolean {
  return buddhistYyMmFromDate(voucherDate) >= PV_SERIES_FROM;
}

/**
 * PV series month from the real payment / voucher date (calendar month — no day-11 cycle).
 */
export function voucherMonthFromPaymentDate(paymentDate: Date | string): {
  year: number;
  month: number; // 0-based
} {
  const d = parseExpensePaymentDay(paymentDate);
  if (!d) throw new Error("Invalid payment_date for voucher month");
  return { year: d.getFullYear(), month: d.getMonth() };
}

/**
 * Auto-issue is retired — ops must click ออกใบสำคัญจ่าย.
 * Kept as a pure false helper so older call sites fail closed.
 */
export function shouldAutoIssueExpensePv(
  ..._args: unknown[]
): boolean {
  void _args;
  return false;
}

/**
 * Manual PV for any payment method.
 * Ops still choose to issue; nothing is assigned automatically.
 * Date is chosen at issue time and defaults to the bill payment date.
 * An existing number (including a soft-cancelled one) blocks a second issue.
 */
export function canManuallyIssueExpensePv(receipt: PvIssueReceipt): boolean {
  if (receipt.pv_number) return false;
  if (isExpensePvWaived(receipt)) return false;
  if (receipt.doc_type === "CREDIT_NOTE") return false;
  return true;
}

/** Staff marked this bill "ไม่ออกใบสำคัญจ่าย" (only meaningful without a PV number). */
export function isExpensePvWaived(
  receipt: Pick<PvIssueReceipt, "pv_number" | "pv_waived_at">
): boolean {
  if (receipt.pv_number) return false;
  return receipt.pv_waived_at != null && receipt.pv_waived_at !== "";
}

/** รอออก / ออกแล้ว / ไม่ออก / ยกเลิก — chosen by staff, never inferred from attached images. */
export type ExpensePvStatus = "pending" | "issued" | "waived" | "cancelled";

export type ExpensePvStatusFilter = "all" | ExpensePvStatus;

export const EXPENSE_PV_STATUS_LABEL: Record<ExpensePvStatus, string> = {
  pending: "รอออก",
  issued: "ออกแล้ว",
  waived: "ไม่ออก",
  cancelled: "ยกเลิก",
};

/** Voucher-list status filters — includes soft-cancelled PVs for audit. */
export const EXPENSE_PV_STATUS_FILTER_OPTIONS: {
  value: ExpensePvStatusFilter;
  label: string;
}[] = [
  { value: "all", label: "ทั้งหมด" },
  { value: "pending", label: EXPENSE_PV_STATUS_LABEL.pending },
  { value: "issued", label: EXPENSE_PV_STATUS_LABEL.issued },
  { value: "waived", label: EXPENSE_PV_STATUS_LABEL.waived },
  { value: "cancelled", label: EXPENSE_PV_STATUS_LABEL.cancelled },
];

export function getExpensePvStatus(receipt: PvIssueReceipt): ExpensePvStatus {
  if (hasActiveExpensePv(receipt)) return "issued";
  if (hasCancelledExpensePv(receipt)) return "cancelled";
  if (isExpensePvWaived(receipt)) return "waived";
  return "pending";
}

/** Soft-cancel an active PV from the expense UI (reason required at call site). */
export function canCancelExpensePv(receipt: PvIssueReceipt): boolean {
  if (receipt.doc_type === "CREDIT_NOTE") return false;
  return hasActiveExpensePv(receipt);
}

export function matchesExpensePvStatusFilter(
  receipt: PvIssueReceipt,
  filter: ExpensePvStatusFilter
): boolean {
  return filter === "all" || getExpensePvStatus(receipt) === filter;
}

/** Waive / restore is only allowed for bills that have no PV number yet. */
export function canToggleExpensePvWaived(receipt: PvIssueReceipt): boolean {
  if (receipt.pv_number) return false;
  if (receipt.doc_type === "CREDIT_NOTE") return false;
  return true;
}

/**
 * Print when a PV number is stored, whatever the payment method.
 * Soft-cancelled PVs stay printable (stamped ยกเลิก) for audit.
 */
export function canPrintExpensePv(receipt: PvIssueReceipt): boolean {
  return hasActiveExpensePv(receipt) || hasCancelledExpensePv(receipt);
}

/**
 * Online marketplace fee deducted from revenue — not a bank/cash payment.
 * Stored as `หักจากรายได้ - ค่าธรรมเนียมออนไลน์` (`voucher_type=skip`).
 */
export const ONLINE_FEE_DEDUCTION_PAYMENT_DESCRIPTION =
  "หักจากรายได้ - ค่าธรรมเนียมออนไลน์";

export function isOnlineFeeDeductionPayment(
  method: { payment_description?: string | null } | null | undefined
): boolean {
  const description = method?.payment_description?.trim() ?? "";
  return description === ONLINE_FEE_DEDUCTION_PAYMENT_DESCRIPTION;
}

/**
 * Voucher-list row.
 * Soft-cancelled PVs stay visible (status ยกเลิก) with the original number;
 * they are not reissued. Online fee deductions (หักจากรายได้ - ค่าธรรมเนียมออนไลน์)
 * stay off this list; other payment methods remain selectable so ops can
 * manually issue a PV.
 */
export function isShownOnExpenseVoucherList(receipt: PvIssueReceipt): boolean {
  if (isOnlineFeeDeductionPayment(receipt.payment_method)) return false;
  return true;
}
