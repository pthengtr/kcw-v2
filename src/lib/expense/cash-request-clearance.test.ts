import { describe, expect, it } from "vitest";

import type { SupabaseClient } from "@supabase/supabase-js";

import {
  computeExpenseCashClearance,
  desiredAccountingFromClearance,
  expenseCashClearanceKindsLabel,
  expenseCashRelinkError,
  formatExpenseCashOverClearDetails,
  loadExpenseCashClearanceMap,
  projectExpenseCashAllocationExcess,
  roundExpenseCashMoney,
  syncExpenseCashAccountingForRequests,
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
    expect(c.excess).toBe(0);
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
    expect(c.excess).toBe(0);
    expect(c.over_cleared).toBe(false);
  });

  it("does not warn when batch-linking exact remaining (e.g. #29/#38 × 400)", () => {
    for (const id of ["29", "38"]) {
      const before = computeExpenseCashClearance({
        cash_request_id: id,
        amount: 400,
        links: [],
      });
      expect(projectExpenseCashAllocationExcess(before.remaining, 400)).toBe(0);
      const c = computeExpenseCashClearance({
        cash_request_id: id,
        amount: 400,
        links: [{ allocated_amount: 400, expense_kind: "company" }],
      });
      expect(c.remaining).toBe(0);
      expect(c.excess).toBe(0);
      expect(c.over_cleared).toBe(false);
      // Re-linking the same 400 after cleared must report excess 400 (not silent).
      expect(projectExpenseCashAllocationExcess(c.remaining, 400)).toBe(400);
    }
  });

  it("projectExpenseCashAllocationExcess treats exact remaining as not over", () => {
    expect(projectExpenseCashAllocationExcess(400, 400)).toBe(0);
    expect(projectExpenseCashAllocationExcess(186, 186)).toBe(0);
    expect(projectExpenseCashAllocationExcess(400, 400.0000001)).toBe(0);
    expect(projectExpenseCashAllocationExcess(0, 400)).toBe(400);
    expect(projectExpenseCashAllocationExcess(100, 150)).toBe(50);
  });

  it("ignores float noise at satang boundary", () => {
    const c = computeExpenseCashClearance({
      cash_request_id: "r1",
      amount: 10.1,
      links: [{ allocated_amount: 10.1 + 1e-12, expense_kind: "company" }],
    });
    expect(c.over_cleared).toBe(false);
    expect(c.excess).toBe(0);
    expect(c.remaining).toBe(0);
  });

  it("flags over-clear when links exceed net advance", () => {
    const c = computeExpenseCashClearance({
      cash_request_id: "r1",
      amount: 500,
      returned_sum: 100,
      links: [{ allocated_amount: 450, expense_kind: "company" }],
    });
    expect(c.remaining).toBe(0);
    expect(c.excess).toBe(50);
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

describe("formatExpenseCashOverClearDetails", () => {
  it("lists request numbers and excess amounts", () => {
    expect(
      formatExpenseCashOverClearDetails([
        { short_code: 29, excess: 50 },
        { short_code: 38, excess: 0 },
        { short_code: 58, excess: 10.5 },
      ])
    ).toBe("#29 เกิน 50 บาท, #58 เกิน 10.50 บาท");
  });

  it("rounds money to satang", () => {
    expect(roundExpenseCashMoney(10.1 + 1e-12)).toBe(10.1);
    expect(roundExpenseCashMoney("400.00")).toBe(400);
  });
});

describe("expenseCashRelinkError", () => {
  it("allows requests that still have remaining", () => {
    expect(
      expenseCashRelinkError([
        { short_code: 31, remaining: 176, linked_to_bill: false },
      ])
    ).toBeNull();
  });

  it("names requests already on the bill or already cleared", () => {
    const error = expenseCashRelinkError([
      { short_code: 31, remaining: 0, linked_to_bill: true },
      { short_code: 15, remaining: 0, linked_to_bill: false },
      { short_code: 90, remaining: 50, linked_to_bill: false },
    ]);
    expect(error).toContain("#31 เชื่อมกับบิลนี้อยู่แล้ว");
    expect(error).toContain("#15 เคลียร์ครบแล้ว");
    expect(error).not.toContain("#90");
  });
});

type FakeRow = Record<string, unknown>;

/** Minimal PostgREST stand-in: records reads and applies `.in()` filters. */
function fakeAdmin(tables: Record<string, FakeRow[]>) {
  const reads: Array<{ table: string; ids: number }> = [];
  const updates: Array<{ id: unknown; patch: FakeRow }> = [];
  const admin = {
    from: (table: string) => ({
      select: () => ({
        in: (column: string, ids: string[]) => {
          reads.push({ table, ids: ids.length });
          const result = {
            data: tables[table].filter((row) =>
              ids.includes(String(row[column]))
            ),
            error: null,
          };
          return Object.assign(Promise.resolve(result), {
            eq: () => Promise.resolve(result),
          });
        },
      }),
      update: (patch: FakeRow) => ({
        eq: (_column: string, id: unknown) => {
          updates.push({ id, patch });
          return Promise.resolve({ error: null });
        },
      }),
    }),
  };
  return { admin: admin as unknown as SupabaseClient, reads, updates };
}

describe("clearance loading", () => {
  const ids = Array.from({ length: 250 }, (_, i) => `r${i}`);
  const tables = {
    expense_cash_request: ids.map((id) => ({
      id,
      amount: 176,
      status: "paid",
      accounting_status: id === "r1" ? "recorded" : "pending",
    })),
    expense_cash_return: [],
    expense_cash_expense_link: ["r0", "r1", "r249"].map((id) => ({
      cash_request_id: id,
      allocated_amount: 176,
      expense_kind: "company",
    })),
  };

  it("splits long id lists so the list page cannot lose clearance", async () => {
    const { admin, reads } = fakeAdmin(tables);
    const map = await loadExpenseCashClearanceMap(admin, ids);
    expect(map.size).toBe(250);
    expect(map.get("r249")?.remaining).toBe(0);
    expect(map.get("r2")?.remaining).toBe(176);
    expect(Math.max(...reads.map((r) => r.ids))).toBeLessThanOrEqual(100);
  });

  it("syncs a batch with a fixed number of reads", async () => {
    const { admin, reads, updates } = fakeAdmin(tables);
    const synced = await syncExpenseCashAccountingForRequests(admin, [
      "r0",
      "r1",
      "r2",
      "r3",
    ]);
    expect(reads).toHaveLength(4);
    expect(synced.get("r0")).toMatchObject({
      accounting_status: "recorded",
      clearance: { remaining: 0, over_cleared: false },
    });
    expect(synced.get("r2")?.accounting_status).toBe("pending");
    // Only the row whose status is out of date is written.
    expect(updates.map((u) => u.id)).toEqual(["r0"]);
  });
});
