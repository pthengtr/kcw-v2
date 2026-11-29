import { describe, expect, it } from "vitest";
import {
  PV_AUTO_ISSUE_FROM,
  canManuallyIssueExpensePv,
  hasActiveExpensePv,
  hasCancelledExpensePv,
  hasExpensePaymentDate,
  shouldAutoIssueExpensePv,
  voucherMonthFromPaymentDate,
} from "./pv-issue";

describe("PV_AUTO_ISSUE_FROM", () => {
  it("is 1 พ.ย. 2569 (Gregorian 2026-11-01)", () => {
    expect(PV_AUTO_ISSUE_FROM).toBe("2026-11-01");
  });
});

describe("hasExpensePaymentDate", () => {
  it("accepts ISO days and Dates", () => {
    expect(hasExpensePaymentDate("2026-11-05")).toBe(true);
    expect(hasExpensePaymentDate(new Date(2026, 10, 5))).toBe(true);
    expect(hasExpensePaymentDate(null)).toBe(false);
    expect(hasExpensePaymentDate("")).toBe(false);
  });
});

describe("voucherMonthFromPaymentDate", () => {
  it("uses the calendar month of the payment date (no day-11 cycle)", () => {
    expect(voucherMonthFromPaymentDate("2026-11-05")).toEqual({
      year: 2026,
      month: 10,
    });
    expect(voucherMonthFromPaymentDate("2026-11-10")).toEqual({
      year: 2026,
      month: 10,
    });
  });
});

describe("shouldAutoIssueExpensePv", () => {
  const director = {
    payment_description: "คืนเงินสำรองจ่ายกรรมการ",
    voucher_type: "group",
  };
  const cash = {
    payment_description: "เงินสด",
    voucher_type: "individual",
  };
  const skip = {
    payment_description: "บัญชีบริษัท",
    voucher_type: "skip",
  };

  it("auto-issues only director refunds with a payment date", () => {
    expect(
      shouldAutoIssueExpensePv({
        payment_method: director,
        payment_date: "2026-11-05",
      })
    ).toBe(true);
  });

  it("does not auto-issue director refunds without a payment date", () => {
    expect(
      shouldAutoIssueExpensePv({
        payment_method: director,
        payment_date: null,
      })
    ).toBe(false);
  });

  it("does not auto-issue other payment methods", () => {
    expect(
      shouldAutoIssueExpensePv({
        payment_method: cash,
        payment_date: "2026-11-05",
      })
    ).toBe(false);
  });

  it("skips credit notes, skip methods, and existing PV numbers", () => {
    expect(
      shouldAutoIssueExpensePv({
        payment_method: director,
        payment_date: "2026-11-05",
        doc_type: "CREDIT_NOTE",
      })
    ).toBe(false);
    expect(
      shouldAutoIssueExpensePv({
        payment_method: skip,
        payment_date: "2026-11-05",
      })
    ).toBe(false);
    expect(
      shouldAutoIssueExpensePv({
        payment_method: director,
        payment_date: "2026-11-05",
        pv_number: "PV6911001",
      })
    ).toBe(false);
  });
});

describe("hasActiveExpensePv / hasCancelledExpensePv", () => {
  it("treats soft-cancelled numbers as inactive but retained", () => {
    expect(hasActiveExpensePv({ pv_number: "PV6911001" })).toBe(true);
    expect(
      hasActiveExpensePv({
        pv_number: "PV6911001",
        pv_cancelled_at: "2026-11-29T00:00:00Z",
      })
    ).toBe(false);
    expect(
      hasCancelledExpensePv({
        pv_number: "PV6911001",
        pv_cancelled_at: "2026-11-29T00:00:00Z",
      })
    ).toBe(true);
    expect(hasCancelledExpensePv({ pv_number: "PV6911001" })).toBe(false);
    expect(hasActiveExpensePv({ pv_number: null })).toBe(false);
  });
});

describe("canManuallyIssueExpensePv", () => {
  it("allows special-case issue when unpaid PV and payment date exist", () => {
    expect(
      canManuallyIssueExpensePv({
        payment_date: "2026-11-05",
        payment_method: { payment_description: "เงินสด", voucher_type: "individual" },
      })
    ).toBe(true);
  });

  it("blocks when PV already exists (incl. cancelled), credit note, or no payment date", () => {
    expect(
      canManuallyIssueExpensePv({
        payment_date: "2026-11-05",
        pv_number: "PV6911001",
      })
    ).toBe(false);
    expect(
      canManuallyIssueExpensePv({
        payment_date: "2026-11-05",
        pv_number: "PV6911001",
        pv_cancelled_at: "2026-11-29T00:00:00Z",
      })
    ).toBe(false);
    expect(
      canManuallyIssueExpensePv({
        payment_date: "2026-11-05",
        doc_type: "CREDIT_NOTE",
      })
    ).toBe(false);
    expect(canManuallyIssueExpensePv({ payment_date: null })).toBe(false);
  });
});
