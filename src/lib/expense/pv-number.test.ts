import { describe, expect, it } from "vitest";
import {
  EXPENSE_HQ_BRANCH_UUID,
  EXPENSE_SYP_BRANCH_UUID,
  assignDisplayOrderPvNumbers,
  formatPvNumber,
  mergePreferredPvNumbers,
  nextPvSequence,
  parsePvNumber,
  pvBranchPrefix,
  pvSeriesKey,
  voucherMonthFromCreatedAt,
} from "./pv-number";

describe("pvBranchPrefix", () => {
  it("prefixes SYP with 3", () => {
    expect(pvBranchPrefix(EXPENSE_SYP_BRANCH_UUID)).toBe("3");
    expect(pvBranchPrefix(EXPENSE_HQ_BRANCH_UUID)).toBe("");
  });
});

describe("voucherMonthFromCreatedAt", () => {
  it("uses the previous month before the bill-cycle day", () => {
    expect(voucherMonthFromCreatedAt(new Date(2026, 10, 10))).toEqual({
      year: 2026,
      month: 9,
    });
  });

  it("stays on the current month from the bill-cycle day", () => {
    expect(voucherMonthFromCreatedAt(new Date(2026, 10, 11))).toEqual({
      year: 2026,
      month: 10,
    });
  });
});

describe("formatPvNumber / parsePvNumber", () => {
  it("formats HQ and SYP document numbers", () => {
    expect(
      formatPvNumber({
        branchUuid: EXPENSE_HQ_BRANCH_UUID,
        year: 2026,
        month: 10,
        seq: 34,
      })
    ).toBe("PV6911034");
    expect(
      formatPvNumber({
        branchUuid: EXPENSE_SYP_BRANCH_UUID,
        year: 2026,
        month: 10,
        seq: 4,
      })
    ).toBe("3PV6911004");
  });

  it("parses document numbers", () => {
    expect(parsePvNumber("3PV6911004")).toEqual({
      branchPrefix: "3",
      buddhistYear2: "69",
      month2: "11",
      seq: 4,
    });
    expect(parsePvNumber("nope")).toBeNull();
  });
});

describe("assignDisplayOrderPvNumbers", () => {
  it("assigns sequential permanent-style numbers and skips skip-payment methods", () => {
    const skip = new Set(["skip-pay"]);
    const map = assignDisplayOrderPvNumbers(
      [
        {
          receipt_uuid: "a",
          branch_uuid: EXPENSE_HQ_BRANCH_UUID,
          payment_uuid: "pay",
          receipt_date: "2026-11-12",
          receipt_number: "B2",
          created_at: new Date(2026, 10, 12),
        },
        {
          receipt_uuid: "b",
          branch_uuid: EXPENSE_HQ_BRANCH_UUID,
          payment_uuid: "pay",
          receipt_date: "2026-11-12",
          receipt_number: "B1",
          created_at: new Date(2026, 10, 12),
        },
        {
          receipt_uuid: "c",
          branch_uuid: EXPENSE_HQ_BRANCH_UUID,
          payment_uuid: "skip-pay",
          receipt_date: "2026-11-12",
          receipt_number: "B0",
          created_at: new Date(2026, 10, 12),
        },
      ],
      skip
    );
    expect(map.get("b")).toBe("PV6911001");
    expect(map.get("a")).toBe("PV6911002");
    expect(map.has("c")).toBe(false);
  });
});

describe("mergePreferredPvNumbers", () => {
  it("keeps bank-anchored numbers and reassigns displaced receipts", () => {
    const baseline = new Map([
      ["r1", "PV6911001"],
      ["r2", "PV6911002"],
      ["r3", "PV6911003"],
    ]);
    const preferred = new Map([["r3", "PV6911001"]]);
    const merged = mergePreferredPvNumbers(baseline, preferred);
    expect(merged.get("r3")).toBe("PV6911001");
    expect(merged.get("r2")).toBe("PV6911002");
    expect(merged.get("r1")).toBe("PV6911003");
  });
});

describe("nextPvSequence", () => {
  it("continues after the highest sequence in the series", () => {
    expect(
      nextPvSequence(["PV6911001", "PV6911005", "3PV6911009"], "PV6911")
    ).toBe(6);
    expect(pvSeriesKey({ branchUuid: EXPENSE_SYP_BRANCH_UUID, year: 2026, month: 10 })).toBe(
      "3PV6911"
    );
  });
});
