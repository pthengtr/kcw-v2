import { describe, expect, it } from "vitest";
import {
  isDirectorAdvanceRefundPayment,
  isSameCalendarDay,
  resolvePaymentDateForMethodChange,
} from "./payment-date";

describe("isDirectorAdvanceRefundPayment", () => {
  it("matches the director advance refund payment method", () => {
    expect(
      isDirectorAdvanceRefundPayment({
        payment_description: "คืนเงินสำรองจ่ายกรรมการ",
      })
    ).toBe(true);
  });

  it("rejects other payment methods", () => {
    expect(
      isDirectorAdvanceRefundPayment({
        payment_description: "เงินสด",
      })
    ).toBe(false);
    expect(isDirectorAdvanceRefundPayment(undefined)).toBe(false);
  });
});

describe("isSameCalendarDay", () => {
  it("compares local calendar days", () => {
    expect(
      isSameCalendarDay(
        new Date(2026, 10, 29, 8, 0, 0),
        new Date(2026, 10, 29, 23, 59, 59)
      )
    ).toBe(true);
    expect(
      isSameCalendarDay(new Date(2026, 10, 29), new Date(2026, 10, 28))
    ).toBe(false);
  });
});

describe("resolvePaymentDateForMethodChange", () => {
  const bill = new Date(2026, 10, 29);
  const paid = new Date(2026, 10, 30);

  it("clears payment date for director advance refunds", () => {
    expect(
      resolvePaymentDateForMethodChange({
        method: { payment_description: "คืนเงินสำรองจ่ายกรรมการ" },
        receiptDate: bill,
        currentPaymentDate: paid,
      })
    ).toBeUndefined();
  });

  it("keeps an existing payment date for other methods", () => {
    expect(
      resolvePaymentDateForMethodChange({
        method: { payment_description: "เงินสด" },
        receiptDate: bill,
        currentPaymentDate: paid,
      })
    ).toEqual(paid);
  });

  it("defaults to bill date when payment date is empty", () => {
    expect(
      resolvePaymentDateForMethodChange({
        method: { payment_description: "เงินสด" },
        receiptDate: bill,
        currentPaymentDate: undefined,
      })
    ).toEqual(bill);
  });
});
