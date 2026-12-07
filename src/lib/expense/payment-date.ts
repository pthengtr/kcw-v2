import type { PaymentMethodType } from "@/lib/types/models";

/** Default payment method when logging general expense from a cash advance. */
export const CASH_PAYMENT_DESCRIPTION = "เงินสด";

/** Payment method for director cash-advance refunds (HQ/SYP). */
export const DIRECTOR_ADVANCE_REFUND_PAYMENT_DESCRIPTION =
  "คืนเงินสำรองจ่ายกรรมการ";

export function findPaymentMethodByDescription(
  methods: PaymentMethodType[],
  description: string
): PaymentMethodType | undefined {
  const target = description.trim();
  return methods.find((m) => m.payment_description?.trim() === target);
}

export function isDirectorAdvanceRefundPayment(
  method: Pick<PaymentMethodType, "payment_description"> | null | undefined
): boolean {
  const description = method?.payment_description?.trim() ?? "";
  return description === DIRECTOR_ADVANCE_REFUND_PAYMENT_DESCRIPTION;
}

export function isSameCalendarDay(
  a: Date | undefined | null,
  b: Date | undefined | null
): boolean {
  if (!(a instanceof Date) || Number.isNaN(a.getTime())) return false;
  if (!(b instanceof Date) || Number.isNaN(b.getTime())) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Default payment_date for a newly chosen method.
 * Director refunds stay empty so the user enters the real refund date.
 * Other methods default to the bill date when payment_date is unset.
 */
export function resolvePaymentDateForMethodChange(args: {
  method: Pick<PaymentMethodType, "payment_description"> | null | undefined;
  receiptDate: Date | undefined;
  currentPaymentDate: Date | undefined;
}): Date | undefined {
  if (isDirectorAdvanceRefundPayment(args.method)) {
    return undefined;
  }

  const current = args.currentPaymentDate;
  if (current instanceof Date && !Number.isNaN(current.getTime())) {
    return current;
  }

  const bill = args.receiptDate;
  if (bill instanceof Date && !Number.isNaN(bill.getTime())) {
    return bill;
  }

  return new Date();
}
