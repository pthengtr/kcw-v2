import { describe, expect, it } from "vitest";
import {
  EXPENSE_PV_STATUS_FILTER_OPTIONS,
  PV_SERIES_FROM,
  buddhistYyMmFromDate,
  canCancelExpensePv,
  canManuallyIssueExpensePv,
  canPrintExpensePv,
  hasActiveExpensePv,
  hasCancelledExpensePv,
  hasExpensePaymentDate,
  canToggleExpensePvWaived,
  getExpensePvStatus,
  isExpensePvWaived,
  matchesExpensePvStatusFilter,
  isPvSeriesAllowed,
  isOnlineFeeDeductionPayment,
  isShownOnExpenseVoucherList,
  shouldAutoIssueExpensePv,
  defaultExpenseVoucherDate,
  displayedExpensePaymentDay,
  todayIsoDate,
  voucherMonthFromPaymentDate,
} from "./pv-issue";

describe("PV_SERIES_FROM", () => {
  it("is Buddhist YYMM 6911 (Nov 2569)", () => {
    expect(PV_SERIES_FROM).toBe("6911");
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

describe("buddhistYyMmFromDate / isPvSeriesAllowed", () => {
  it("maps Gregorian Nov 2026 to 6911", () => {
    expect(buddhistYyMmFromDate("2026-11-01")).toBe("6911");
    expect(buddhistYyMmFromDate("2026-10-31")).toBe("6910");
  });

  it("allows 6911 onward only", () => {
    expect(isPvSeriesAllowed("2026-11-01")).toBe(true);
    expect(isPvSeriesAllowed("2026-12-15")).toBe(true);
    expect(isPvSeriesAllowed("2026-10-31")).toBe(false);
  });
});

describe("todayIsoDate", () => {
  it("formats local YYYY-MM-DD", () => {
    expect(todayIsoDate(new Date(2026, 10, 30))).toBe("2026-11-30");
  });
});

describe("defaultExpenseVoucherDate", () => {
  const today = new Date(2026, 11, 1);

  it("defaults the voucher date to the payment date", () => {
    expect(defaultExpenseVoucherDate("2026-11-05", today)).toBe("2026-11-05");
    expect(
      defaultExpenseVoucherDate("2026-11-05T00:00:00+07:00", today)
    ).toBe("2026-11-05");
    expect(defaultExpenseVoucherDate(new Date(2026, 10, 5), today)).toBe(
      "2026-11-05"
    );
  });

  it("uses the bill date shown in the table when payment_date is empty", () => {
    expect(
      defaultExpenseVoucherDate(null, today, "2026-11-22 08:24:00")
    ).toBe("2026-11-22");
    expect(
      defaultExpenseVoucherDate(null, today, "2026-11-21T08:24:00")
    ).toBe("2026-11-21");
    expect(
      defaultExpenseVoucherDate(undefined, today, new Date(2026, 10, 22, 8, 24))
    ).toBe("2026-11-22");
    expect(displayedExpensePaymentDay(null, "2026-11-22 08:24:00")).toBe(
      "2026-11-22"
    );
  });

  it("prefers an explicit payment date over the bill date", () => {
    expect(
      defaultExpenseVoucherDate("2026-11-05", today, "2026-11-22 08:24:00")
    ).toBe("2026-11-05");
  });

  it("falls back to today when both dates are empty", () => {
    expect(defaultExpenseVoucherDate(null, today)).toBe("2026-12-01");
    expect(defaultExpenseVoucherDate(undefined, today, null)).toBe("2026-12-01");
    expect(defaultExpenseVoucherDate("", today, "")).toBe("2026-12-01");
    expect(defaultExpenseVoucherDate("not-a-date", today)).toBe("2026-12-01");
    expect(displayedExpensePaymentDay(null, null)).toBeNull();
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
  it("never auto-issues (manual-only policy)", () => {
    expect(
      shouldAutoIssueExpensePv({
        payment_method: {
          payment_description: "คืนเงินสำรองจ่ายกรรมการ",
          voucher_type: "group",
        },
        payment_date: "2026-11-05",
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
  const director = {
    payment_description: "คืนเงินสำรองจ่ายกรรมการ",
    voucher_type: "group",
  };
  const cash = {
    payment_description: "เงินสด",
    voucher_type: "individual",
  };
  const salary = {
    payment_description: "กรุงไทย xxxxxx6184 - เงินเดือน",
    voucher_type: "skip",
  };

  it("allows any payment method without a PV, including when payment_date is empty", () => {
    expect(
      canManuallyIssueExpensePv({
        payment_method: director,
        payment_date: null,
      })
    ).toBe(true);
    expect(
      canManuallyIssueExpensePv({
        payment_method: cash,
        payment_date: "2026-11-05",
      })
    ).toBe(true);
    expect(
      canManuallyIssueExpensePv({
        payment_method: salary,
      })
    ).toBe(true);
    expect(
      canManuallyIssueExpensePv({
        payment_method: {
          payment_description: "กสิกร xxxxxx4759",
          voucher_type: "individual",
        },
      })
    ).toBe(true);
  });

  it("blocks a second issue and credit notes", () => {
    expect(
      canManuallyIssueExpensePv({
        payment_method: cash,
        pv_number: "PV6911001",
      })
    ).toBe(false);
    expect(
      canManuallyIssueExpensePv({
        payment_method: director,
        pv_number: "PV6911001",
        pv_cancelled_at: "2026-11-29T00:00:00Z",
      })
    ).toBe(false);
    expect(
      canManuallyIssueExpensePv({
        payment_method: director,
        doc_type: "CREDIT_NOTE",
      })
    ).toBe(false);
  });
});

describe("canPrintExpensePv", () => {
  const director = {
    payment_description: "คืนเงินสำรองจ่ายกรรมการ",
    voucher_type: "group",
  };

  it("allows print for any method with an active or cancelled PV", () => {
    expect(
      canPrintExpensePv({
        payment_method: director,
        pv_number: "PV6911001",
      })
    ).toBe(true);
    expect(
      canPrintExpensePv({
        payment_method: director,
        pv_number: null,
      })
    ).toBe(false);
    expect(
      canPrintExpensePv({
        payment_method: {
          payment_description: "เงินสด",
          voucher_type: "individual",
        },
        pv_number: "PV6911002",
      })
    ).toBe(true);
    expect(
      canPrintExpensePv({
        payment_method: director,
        pv_number: "PV6911001",
        pv_cancelled_at: "2026-11-29T00:00:00Z",
      })
    ).toBe(true);
  });
});

describe("isOnlineFeeDeductionPayment", () => {
  it("matches the stored online-fee deduction description (trimmed)", () => {
    expect(
      isOnlineFeeDeductionPayment({
        payment_description: "หักจากรายได้ - ค่าธรรมเนียมออนไลน์",
      })
    ).toBe(true);
    expect(
      isOnlineFeeDeductionPayment({
        payment_description: "หักจากรายได้ - ค่าธรรมเนียมออนไลน์ ",
      })
    ).toBe(true);
    expect(
      isOnlineFeeDeductionPayment({
        payment_description: "กรุงไทย xxxxxx6184 - เงินเดือน",
      })
    ).toBe(false);
    expect(isOnlineFeeDeductionPayment(null)).toBe(false);
  });
});

describe("isShownOnExpenseVoucherList", () => {
  it("shows other methods, including skip salary and soft-cancelled PVs", () => {
    expect(
      isShownOnExpenseVoucherList({
        payment_method: { voucher_type: "skip" },
      })
    ).toBe(true);
    expect(
      isShownOnExpenseVoucherList({
        payment_method: {
          payment_description: "กรุงไทย xxxxxx6184 - เงินเดือน",
          voucher_type: "skip",
        },
      })
    ).toBe(true);
    expect(
      isShownOnExpenseVoucherList({
        payment_method: { voucher_type: "individual" },
        pv_number: null,
      })
    ).toBe(true);
    expect(
      isShownOnExpenseVoucherList({
        payment_method: {
          payment_description: "เงินสด",
          voucher_type: "individual",
        },
      })
    ).toBe(true);
    expect(
      isShownOnExpenseVoucherList({
        payment_method: { voucher_type: "skip" },
        pv_number: "PV6911003",
      })
    ).toBe(true);
    expect(
      isShownOnExpenseVoucherList({
        pv_number: "PV6911001",
        pv_cancelled_at: "2026-11-29T00:00:00Z",
      })
    ).toBe(true);
  });

  it("hides online fee deductions from the voucher list", () => {
    expect(
      isShownOnExpenseVoucherList({
        payment_method: {
          payment_description: "หักจากรายได้ - ค่าธรรมเนียมออนไลน์ ",
          voucher_type: "skip",
        },
      })
    ).toBe(false);
    expect(
      isShownOnExpenseVoucherList({
        payment_method: {
          payment_description: "หักจากรายได้ - ค่าธรรมเนียมออนไลน์",
          voucher_type: "skip",
        },
        pv_number: "PV6911999",
      })
    ).toBe(false);
  });
});

describe("PV waived status (ไม่ออกใบสำคัญจ่าย)", () => {
  const waived = { pv_waived_at: "2026-12-02T00:00:00Z" };

  it("classifies pending / issued / waived; legacy rows are pending", () => {
    expect(getExpensePvStatus({})).toBe("pending");
    expect(getExpensePvStatus({ pv_waived_at: null })).toBe("pending");
    expect(getExpensePvStatus({ pv_number: "PV6911001" })).toBe("issued");
    expect(getExpensePvStatus(waived)).toBe("waived");
    expect(isExpensePvWaived(waived)).toBe(true);
  });

  it("an issued PV wins over a stale waived flag", () => {
    expect(getExpensePvStatus({ ...waived, pv_number: "PV6911001" })).toBe(
      "issued"
    );
  });

  it("filters: waived rows leave รอออก", () => {
    expect(matchesExpensePvStatusFilter(waived, "pending")).toBe(false);
    expect(matchesExpensePvStatusFilter(waived, "waived")).toBe(true);
    expect(matchesExpensePvStatusFilter({}, "pending")).toBe(true);
    expect(matchesExpensePvStatusFilter({}, "waived")).toBe(false);
    expect(matchesExpensePvStatusFilter(waived, "all")).toBe(true);
    expect(
      matchesExpensePvStatusFilter({ pv_number: "PV6911001" }, "issued")
    ).toBe(true);
  });

  it("blocks issuing while waived but allows toggling", () => {
    expect(canManuallyIssueExpensePv(waived)).toBe(false);
    expect(canToggleExpensePvWaived(waived)).toBe(true);
    expect(canToggleExpensePvWaived({})).toBe(true);
    expect(canToggleExpensePvWaived({ pv_number: "PV6911001" })).toBe(false);
    expect(canToggleExpensePvWaived({ doc_type: "CREDIT_NOTE" })).toBe(false);
    expect(canManuallyIssueExpensePv({})).toBe(true);
  });
});

describe("PV cancel status (ยกเลิกใบสำคัญจ่าย)", () => {
  const cancelled = {
    pv_number: "PV6911056",
    pv_cancelled_at: "2026-12-06T00:00:00Z",
    pv_cancel_reason: "มีใบลดหนี้เต็มจำนวน",
  };

  it("classifies cancelled separately from pending / issued", () => {
    expect(getExpensePvStatus(cancelled)).toBe("cancelled");
    expect(
      getExpensePvStatus({ pv_number: "PV6911056" })
    ).toBe("issued");
    expect(matchesExpensePvStatusFilter(cancelled, "cancelled")).toBe(true);
    expect(matchesExpensePvStatusFilter(cancelled, "issued")).toBe(false);
    expect(matchesExpensePvStatusFilter(cancelled, "pending")).toBe(false);
    expect(
      EXPENSE_PV_STATUS_FILTER_OPTIONS.some((o) => o.value === "cancelled")
    ).toBe(true);
  });

  it("allows cancel only for an active PV", () => {
    expect(canCancelExpensePv({ pv_number: "PV6911056" })).toBe(true);
    expect(canCancelExpensePv(cancelled)).toBe(false);
    expect(canCancelExpensePv({})).toBe(false);
    expect(
      canCancelExpensePv({
        pv_number: "PV6911056",
        doc_type: "CREDIT_NOTE",
      })
    ).toBe(false);
  });

  it("keeps cancelled numbers on the voucher list, blocks re-issue, allows print", () => {
    expect(isShownOnExpenseVoucherList(cancelled)).toBe(true);
    expect(matchesExpensePvStatusFilter(cancelled, "all")).toBe(true);
    expect(canManuallyIssueExpensePv(cancelled)).toBe(false);
    expect(canPrintExpensePv(cancelled)).toBe(true);
  });
});
