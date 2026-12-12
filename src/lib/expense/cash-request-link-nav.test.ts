import { describe, expect, it } from "vitest";

import {
  buildCompanyExpensePrefillUrl,
  buildGeneralExpensePrefillUrl,
  expenseCashBranchUuid,
  expenseCashPrefillAmount,
} from "@/lib/expense/cash-request-link-nav";
import {
  EXPENSE_HQ_BRANCH_UUID,
  EXPENSE_SYP_BRANCH_UUID,
} from "@/lib/expense/pv-number";

describe("cash request link navigation", () => {
  it("maps HQ/SYP to expense branch UUIDs", () => {
    expect(expenseCashBranchUuid("HQ")).toBe(EXPENSE_HQ_BRANCH_UUID);
    expect(expenseCashBranchUuid("SYP")).toBe(EXPENSE_SYP_BRANCH_UUID);
    expect(expenseCashBranchUuid(null)).toBe(EXPENSE_HQ_BRANCH_UUID);
  });

  it("prefers remaining over original draw for auto-link amount", () => {
    expect(expenseCashPrefillAmount({ amount: 400 }, 186)).toBe(186);
    expect(expenseCashPrefillAmount({ amount: 400 }, 0)).toBe(0);
    expect(expenseCashPrefillAmount({ amount: 400 })).toBe(400);
  });

  it("builds general and company prefill URLs", () => {
    const request = {
      id: "11111111-1111-1111-1111-111111111111",
      amount: 250,
      reason: "ค่าขนส่ง",
      extra_reason: "PL",
      branch: "SYP" as const,
    };
    expect(buildGeneralExpensePrefillUrl(request)).toContain(
      "cashRequestId=11111111-1111-1111-1111-111111111111"
    );
    expect(buildGeneralExpensePrefillUrl(request)).toContain("branch=SYP");
    expect(buildGeneralExpensePrefillUrl(request, 100)).toContain("amount=100");
    expect(buildCompanyExpensePrefillUrl(request)).toContain(
      `/expense/company/${EXPENSE_SYP_BRANCH_UUID}/create?`
    );
    expect(buildCompanyExpensePrefillUrl(request, 0)).toContain("amount=0");
  });
});
