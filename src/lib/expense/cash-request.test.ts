import { describe, expect, it } from "vitest";

import {
  expenseCashAutoSkipAccountingPatch,
  expenseCashStatusForcesAccountingSkip,
  normalizeExpenseCashRequest,
} from "@/lib/expense/cash-request";

describe("expenseCashStatusForcesAccountingSkip", () => {
  it("is true for rejected and cancelled only", () => {
    expect(expenseCashStatusForcesAccountingSkip("rejected")).toBe(true);
    expect(expenseCashStatusForcesAccountingSkip("cancelled")).toBe(true);
    expect(expenseCashStatusForcesAccountingSkip("pending")).toBe(false);
    expect(expenseCashStatusForcesAccountingSkip("paid")).toBe(false);
    expect(expenseCashStatusForcesAccountingSkip("approved")).toBe(false);
  });
});

describe("expenseCashAutoSkipAccountingPatch", () => {
  it("marks accounting skipped without a skip reason", () => {
    expect(
      expenseCashAutoSkipAccountingPatch({
        userId: "u1",
        userEmail: "admin@kcw.local",
        at: "2026-11-29T00:00:00.000Z",
      })
    ).toEqual({
      accounting_status: "skipped",
      accounting_skip_reason: null,
      accounting_skip_note: null,
      accounting_by: "u1",
      accounting_by_name: "admin@kcw.local",
      accounting_at: "2026-11-29T00:00:00.000Z",
    });
  });
});

describe("normalizeExpenseCashRequest accounting auto-skip", () => {
  const base = {
    id: "11111111-1111-1111-1111-111111111111",
    short_code: 42,
    amount: 500,
    created_at: "2026-11-20T00:00:00.000Z",
    updated_at: "2026-11-21T00:00:00.000Z",
    accounting_status: "pending" as const,
  };

  it("forces skipped when withdrawal status is rejected or cancelled", () => {
    expect(
      normalizeExpenseCashRequest({ ...base, status: "rejected" })
        .accounting_status
    ).toBe("skipped");
    expect(
      normalizeExpenseCashRequest({ ...base, status: "cancelled" })
        .accounting_status
    ).toBe("skipped");
  });

  it("keeps stored accounting status for other withdrawal statuses", () => {
    expect(
      normalizeExpenseCashRequest({ ...base, status: "paid" }).accounting_status
    ).toBe("pending");
    expect(
      normalizeExpenseCashRequest({
        ...base,
        status: "paid",
        accounting_status: "recorded",
      }).accounting_status
    ).toBe("recorded");
  });
});
