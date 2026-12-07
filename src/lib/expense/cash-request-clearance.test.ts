import { describe, expect, it } from "vitest";

import {
  computeExpenseCashClearance,
  desiredAccountingFromClearance,
  expenseCashClearanceKindsLabel,
} from "@/lib/expense/cash-request-clearance";

describe("computeExpenseCashClearance", () => {
  it("computes remaining from amount - returns - links", () => {
    const c = computeExpenseCashClearance({
      cash_request_id: "r1",
      amount: 1000,
      returned_sum: 200,
      links: [
        { allocated_amount: 300, expense_kind: "general" },
        { allocated_amount: 150, expense_kind: "company" },
      ],
    });
    expect(c.linked_sum).toBe(450);
    expect(c.returned_sum).toBe(200);
    expect(c.remaining).toBe(350);
    expect(c.expense_kinds).toEqual(["company", "general"]);
    expect(c.over_cleared).toBe(false);
  });

  it("marks fully cleared when remaining hits zero", () => {
    const c = computeExpenseCashClearance({
      cash_request_id: "r1",
      amount: 500,
      returned_sum: 100,
      links: [{ allocated_amount: 400, expense_kind: "general" }],
    });
    expect(c.remaining).toBe(0);
    expect(c.over_cleared).toBe(false);
  });

  it("flags over-clear when links exceed net advance", () => {
    const c = computeExpenseCashClearance({
      cash_request_id: "r1",
      amount: 500,
      returned_sum: 100,
      links: [{ allocated_amount: 450, expense_kind: "company" }],
    });
    expect(c.remaining).toBe(0);
    expect(c.over_cleared).toBe(true);
  });

  it("supports multiple bills of the same kind", () => {
    const c = computeExpenseCashClearance({
      cash_request_id: "r1",
      amount: 800,
      links: [
        { allocated_amount: 200, expense_kind: "general" },
        { allocated_amount: 250, expense_kind: "general" },
      ],
    });
    expect(c.linked_sum).toBe(450);
    expect(c.remaining).toBe(350);
    expect(c.expense_kinds).toEqual(["general"]);
  });

  it("clears each advance independently when many share one month-end bill", () => {
    // e.g. ค่าแรงโกว: 3 cash draws → one company bill; each request gets its allocation
    const draws = [
      { id: "a", amount: 300, allocated: 300 },
      { id: "b", amount: 450, allocated: 450 },
      { id: "c", amount: 250, allocated: 250 },
    ];
    for (const draw of draws) {
      const c = computeExpenseCashClearance({
        cash_request_id: draw.id,
        amount: draw.amount,
        links: [{ allocated_amount: draw.allocated, expense_kind: "company" }],
      });
      expect(c.remaining).toBe(0);
      expect(
        desiredAccountingFromClearance({
          requestStatus: "paid",
          currentAccounting: "pending",
          remaining: c.remaining,
        })
      ).toBe("recorded");
    }
  });
});

describe("desiredAccountingFromClearance", () => {
  it("never overrides skipped", () => {
    expect(
      desiredAccountingFromClearance({
        requestStatus: "paid",
        currentAccounting: "skipped",
        remaining: 0,
      })
    ).toBe("skipped");
  });

  it("sets recorded when paid and remaining is zero", () => {
    expect(
      desiredAccountingFromClearance({
        requestStatus: "paid",
        currentAccounting: "pending",
        remaining: 0,
      })
    ).toBe("recorded");
  });

  it("reopens pending when remaining returns after unlink", () => {
    expect(
      desiredAccountingFromClearance({
        requestStatus: "paid",
        currentAccounting: "recorded",
        remaining: 50,
      })
    ).toBe("pending");
  });

  it("leaves non-paid requests unchanged", () => {
    expect(
      desiredAccountingFromClearance({
        requestStatus: "approved",
        currentAccounting: "pending",
        remaining: 0,
      })
    ).toBe("pending");
  });
});

describe("expenseCashClearanceKindsLabel", () => {
  it("joins Thai labels", () => {
    expect(expenseCashClearanceKindsLabel(["general"])).toBe(
      "ค่าใช้จ่ายทั่วไป"
    );
    expect(expenseCashClearanceKindsLabel(["company", "general"])).toBe(
      "ค่าใช้จ่ายบริษัท + ค่าใช้จ่ายทั่วไป"
    );
    expect(expenseCashClearanceKindsLabel([])).toBeNull();
  });
});
