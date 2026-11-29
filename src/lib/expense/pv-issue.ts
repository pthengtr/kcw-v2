import { isDirectorAdvanceRefundPayment } from "@/lib/expense/payment-date";

/**
 * New PV auto-issue policy go-live (1 พ.ย. 2569).
 * Existing `pv_number` values before/through this date stay immutable.
 */
export const PV_AUTO_ISSUE_FROM = "2026-11-01";

export type PvIssueReceipt = {
  doc_type?: string | null;
  pv_number?: string | null;
  /** Soft-cancel timestamp; number kept for history / no-reuse. */
  pv_cancelled_at?: string | Date | null;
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

/**
 * PV series month from the real payment date (calendar month — no day-11 cycle).
 * Day-11 cycle applied only to legacy `created_at` keying.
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
 * Auto-issue PV only for director advance refunds with a real payment date.
 * Credit notes, skip methods, and bills that already have a PV never auto-issue.
 * Other payment methods need the manual "ออกใบสำคัญจ่าย" path.
 */
export function shouldAutoIssueExpensePv(
  receipt: PvIssueReceipt,
  skipPaymentUuids?: ReadonlySet<string>
): boolean {
  // Any stored number (active or cancelled) blocks a new assignment.
  if (receipt.pv_number) return false;
  if (receipt.doc_type === "CREDIT_NOTE") return false;

  const voucherType = receipt.payment_method?.voucher_type;
  if (voucherType === "skip") return false;

  const paymentUuid = receipt.payment_uuid ? String(receipt.payment_uuid) : "";
  if (paymentUuid && skipPaymentUuids?.has(paymentUuid)) return false;

  if (!hasExpensePaymentDate(receipt.payment_date)) return false;

  return isDirectorAdvanceRefundPayment({
    payment_description: receipt.payment_method?.payment_description ?? "",
  });
}

/**
 * Manual special-case PV on the bill detail page.
 * Requires a real payment date; blocks credit notes and existing PV numbers.
 */
export function canManuallyIssueExpensePv(receipt: PvIssueReceipt): boolean {
  // Block when a PV already exists — including soft-cancelled (no reuse / no dup).
  if (receipt.pv_number) return false;
  if (receipt.doc_type === "CREDIT_NOTE") return false;
  return hasExpensePaymentDate(receipt.payment_date);
}
