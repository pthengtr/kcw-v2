import { describe, expect, it } from "vitest";

import { parseStockWorkAsOf, stockWorkChartClickDate } from "./work-types";
import { stockWorkAccuracyPct } from "./work-types";
import {
  parseStockWorkCounts,
  parseStockWorkKpi,
  stockWorkKpiRpcParams,
} from "./work-queries";

describe("parseStockWorkAsOf", () => {
  it("accepts real YYYY-MM-DD dates", () => {
    expect(parseStockWorkAsOf("2026-09-16")).toBe("2026-09-16");
    expect(parseStockWorkAsOf(" 2026-09-16 ")).toBe("2026-09-16");
  });

  it("rejects missing, malformed, or impossible dates", () => {
    expect(parseStockWorkAsOf(undefined)).toBeUndefined();
    expect(parseStockWorkAsOf("")).toBeUndefined();
    expect(parseStockWorkAsOf("16/09/2026")).toBeUndefined();
    expect(parseStockWorkAsOf("2026-02-31")).toBeUndefined();
  });
});

describe("stockWorkChartClickDate", () => {
  const dates = ["2026-09-10", "2026-09-11", "2026-09-16"];

  it("resolves Recharts 3 activeIndex to a calendar date", () => {
    expect(stockWorkChartClickDate(dates, { activeIndex: 1 })).toBe(
      "2026-09-11"
    );
    expect(stockWorkChartClickDate(dates, { activeTooltipIndex: "2" })).toBe(
      "2026-09-16"
    );
  });

  it("ignores missing or out-of-range indexes", () => {
    expect(stockWorkChartClickDate(dates, {})).toBeUndefined();
    expect(stockWorkChartClickDate(dates, { activeIndex: -1 })).toBeUndefined();
    expect(stockWorkChartClickDate(dates, { activeIndex: 9 })).toBeUndefined();
  });
});

describe("stockWorkKpiRpcParams", () => {
  it("omits date params when none selected", () => {
    expect(stockWorkKpiRpcParams({ branch: "SYP" })).toEqual({
      p_branch: "SYP",
    });
  });

  it("passes a valid as-of date through to the RPC", () => {
    expect(
      stockWorkKpiRpcParams({ branch: "HQ", asOf: "2026-09-16" })
    ).toEqual({
      p_branch: "HQ",
      p_as_of: "2026-09-16",
    });
  });

  it("prefers from/to over as_of", () => {
    expect(
      stockWorkKpiRpcParams({
        branch: "HQ",
        asOf: "2026-09-16",
        from: "2026-09-01",
        to: "2026-09-16",
      })
    ).toEqual({
      p_branch: "HQ",
      p_from: "2026-09-01",
      p_to: "2026-09-16",
    });
  });
});

describe("parseStockWorkCounts", () => {
  it("parses counts and derives completed when missing", () => {
    expect(
      parseStockWorkCounts({
        count_correct: 3,
        count_variance: 2,
        count_edit: 1,
        audit_approve: 1,
        audit_reject: 0,
        total_actions: 7,
        unique_bcodes: 4,
      })
    ).toEqual({
      count_correct: 3,
      count_variance: 2,
      count_edit: 1,
      audit_approve: 1,
      audit_reject: 0,
      total_actions: 7,
      completed_counts: 5,
      unique_bcodes: 4,
    });
  });

  it("prefers explicit completed_counts", () => {
    expect(
      parseStockWorkCounts({
        count_correct: 1,
        count_variance: 1,
        completed_counts: 99,
      }).completed_counts
    ).toBe(99);
  });
});

describe("stockWorkAccuracyPct", () => {
  it("returns null when no completed counts", () => {
    expect(
      stockWorkAccuracyPct({ count_correct: 0, completed_counts: 0 })
    ).toBeNull();
  });

  it("rounds to one decimal", () => {
    expect(
      stockWorkAccuracyPct({ count_correct: 2, completed_counts: 3 })
    ).toBe(66.7);
  });
});

describe("parseStockWorkKpi", () => {
  it("parses branch operators range fields and daily series", () => {
    const kpi = parseStockWorkKpi({
      branch: "syp",
      as_of: "2026-08-13T10:00:00+07:00",
      today: "2026-08-13",
      from: "2026-08-07",
      to: "2026-08-13",
      pending_approvals: 5,
      summary_today: { count_correct: 1, count_variance: 0, total_actions: 1 },
      summary_week: { count_correct: 4, count_variance: 2, total_actions: 8 },
      summary_range: {
        count_correct: 4,
        count_variance: 2,
        completed_counts: 6,
        unique_bcodes: 5,
        total_actions: 8,
      },
      daily: [{ date: "2026-08-13", count_correct: 1, completed_counts: 1 }],
      operators: [
        {
          line_user_id: "U1",
          display_name: "Ann",
          count_correct: 4,
          count_variance: 2,
          completed_counts: 6,
          unique_bcodes: 5,
          today: { count_correct: 1, completed_counts: 1 },
          week: { count_correct: 4, count_variance: 2, completed_counts: 6 },
        },
      ],
    });

    expect(kpi.branch).toBe("SYP");
    expect(kpi.from).toBe("2026-08-07");
    expect(kpi.to).toBe("2026-08-13");
    expect(kpi.pending_approvals).toBe(5);
    expect(kpi.summary_today.completed_counts).toBe(1);
    expect(kpi.summary_week.completed_counts).toBe(6);
    expect(kpi.summary_range.unique_bcodes).toBe(5);
    expect(kpi.daily).toHaveLength(1);
    expect(kpi.operators[0]?.display_name).toBe("Ann");
    expect(kpi.operators[0]?.completed_counts).toBe(6);
    expect(kpi.operators[0]?.unique_bcodes).toBe(5);
  });

  it("falls back summary_range to summary_today when missing", () => {
    const kpi = parseStockWorkKpi({
      summary_today: { count_correct: 2, count_variance: 1 },
    });
    expect(kpi.summary_range.completed_counts).toBe(3);
  });

  it("tolerates empty payload", () => {
    const kpi = parseStockWorkKpi(null);
    expect(kpi.branch).toBe("HQ");
    expect(kpi.operators).toEqual([]);
    expect(kpi.daily).toEqual([]);
    expect(kpi.summary_today.total_actions).toBe(0);
    expect(kpi.pending_approvals).toBe(0);
  });
});
