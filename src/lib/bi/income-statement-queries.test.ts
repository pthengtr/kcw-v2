import { readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { resolveIncomeStatementPeriodRange } from "./income-statement";
import {
  fetchIncomeStatementOverview,
  leapYearCompareProbe,
} from "./income-statement-queries";
import { resolvePeriodRange } from "./sales-periods";

const rpc = vi.fn();
const client = { rpc } as unknown as SupabaseClient;

vi.mock("@/lib/auth/requirePermission", () => ({
  requirePermission: async () => ({ ok: true }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({ rpc }),
}));

import { GET, maxDuration } from "@/app/api/bi/income-statement/overview/route";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const now = new Date("2027-01-02T03:00:00Z");

/** Mirrors the equal-span compare and forecast rules in the SQL functions. */
function fakeRpc(name: string, args: Record<string, string | null>) {
  const from = args.p_from!;
  const to = args.p_to!;
  const start = Date.parse(from);
  const end = Date.parse(to);
  const today = Date.parse("2027-01-02");
  const asOf = Math.min(today, end);
  const days = (end - start) / DAY + 1;
  const elapsed = (asOf - start) / DAY + 1;
  const enabled = asOf < end;
  const factor = enabled ? days / elapsed : 1;
  const base = {
    from,
    to,
    branch: args.p_branch,
    previous_from: iso(start - days * DAY),
    previous_to: iso(start - DAY),
  };
  if (name === "fn_bi_expense_overview") {
    return {
      error: null,
      data: {
        ...base,
        summary: { amount: 100, entries_amount: 100, line_count: 2 },
        previous_summary: { amount: days, line_count: 1 },
      },
    };
  }
  return {
    error: null,
    data: {
      ...base,
      as_of: iso(asOf),
      summary: { sales_before: 1000, purchase_before: 400 },
      previous_summary: { sales_before: days },
      forecast: {
        enabled,
        as_of: iso(asOf),
        days_elapsed: elapsed,
        days_in_range: days,
        factor,
        sales_before: 1000 * factor,
        purchase_before: 400 * factor,
      },
      trend_monthly: Array.from({ length: 12 }, (_, i) => ({
        period: `${from.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`,
      })),
    },
  };
}

beforeEach(() => {
  rpc.mockReset();
  rpc.mockImplementation(async (name, args) => fakeRpc(name, args));
});

describe("resolveIncomeStatementPeriodRange", () => {
  const r = (
    ...args: Parameters<typeof resolveIncomeStatementPeriodRange>
  ) => resolveIncomeStatementPeriodRange(...args);
  const year = (y: number) => ({ from: `${y}-01-01`, to: `${y}-12-31` });

  it("keeps period-end semantics for current month and YTD", () => {
    expect(r("month", "", "", "single", "", 2027, now)).toEqual({
      from: "2027-01-01",
      to: "2027-01-31",
    });
    expect(r("ytd", "", "", "year", "", 2024, now)).toEqual(year(2027));
    expect(r("custom", "", "", "month", "2027-01", 2027, now).to).toBe(
      "2027-01-31"
    );
    expect(r("custom", "", "", "month", "2024-02", 2027, now).to).toBe(
      "2024-02-29"
    );
    expect(resolvePeriodRange("ytd", "", "", now).to).toBe("2027-01-02");
  });

  it("resolves last year and custom years to full calendar years", () => {
    expect(r("lastYear", "", "", "year", "", 2024, now)).toEqual(year(2026));
    for (const y of [2023, 2024, 2025, 2026, 2027]) {
      expect(r("custom", "", "", "year", "", y, now)).toEqual(year(y));
    }
  });

  it("keeps single-day and range selection", () => {
    expect(r("custom", "2026-05-01", "2026-06-01", "single", "", 2027, now)).toEqual({
      from: "2026-05-01",
      to: "2026-05-01",
    });
    expect(r("custom", "2026-06-01", "2026-05-01", "range", "", 2027, now)).toEqual({
      from: "2026-05-01",
      to: "2026-06-01",
    });
  });
});

describe("fetchIncomeStatementOverview", () => {
  it.each([null, "HQ", "SYP"])(
    "returns actuals for a completed year (branch %s)",
    async (branch) => {
      const o = await fetchIncomeStatementOverview(client, {
        from: "2026-01-01",
        to: "2026-12-31",
        branch,
      });
      expect(rpc).toHaveBeenCalledTimes(2);
      expect(o.branch).toBe(branch);
      expect(Boolean(rpc.mock.calls[1][1].p_branch)).toBe(branch !== null);
      expect(o.trend_monthly).toHaveLength(12);
      expect(o.forecast.enabled).toBe(false);
      expect(o.forecast.revenue).toBe(o.summary.revenue);
      expect(o.forecast.expense).toBe(o.summary.expense);
      expect([o.previous_from, o.previous_to]).toEqual([
        "2025-01-01",
        "2025-12-31",
      ]);
    }
  );

  it.each([
    ["2027-01-31", 31],
    ["2027-12-31", 365],
  ])("forecasts the current period through %s", async (to, days) => {
    const o = await fetchIncomeStatementOverview(client, {
      from: "2027-01-01",
      to,
    });
    expect(o.forecast.enabled).toBe(true);
    expect(o.forecast.days_in_range).toBe(days);
    expect(o.forecast.expense).toBeCloseTo(50 * days);
  });

  it.each([
    [2024, 365],
    [2025, 366],
    [2028, 365],
  ])("compares %i with the previous calendar year", async (y, prevDays) => {
    const o = await fetchIncomeStatementOverview(client, {
      from: `${y}-01-01`,
      to: `${y}-12-31`,
      branch: "HQ",
    });
    expect(o.to).toBe(`${y}-12-31`);
    expect([o.previous_from, o.previous_to]).toEqual([
      `${y - 1}-01-01`,
      `${y - 1}-12-31`,
    ]);
    expect(o.previous_summary.revenue).toBe(prevDays);
    expect(o.previous_summary.expense).toBe(prevDays);
    expect(o.summary.revenue).toBe(1000);
    expect(rpc.mock.calls.every(([, a]) => a.p_branch)).toBe(true);
  });

  it("leaves other ranges on the existing comparison", () => {
    expect(leapYearCompareProbe("2026-01-01", "2026-12-31")).toBeNull();
    expect(leapYearCompareProbe("2024-01-01", "2024-06-30")).toBeNull();
  });
});

describe("income-statement page and timeout handling", () => {
  const page = readFileSync(
    "src/components/bi/income-statement/IncomeStatementOverviewPage.tsx",
    "utf8"
  );
  const call = () =>
    GET(
      new Request(
        "http://localhost/api/bi/income-statement/overview?from=2026-01-01&to=2026-12-31"
      )
    );

  it("uses the shared filter with YTD default", () => {
    expect(page).toContain('useBiPeriodFilter("ytd")');
    expect(page).toContain("<BiPeriodFilter");
    expect(page).toContain("resolveIncomeStatementPeriodRange(");
  });

  it("keeps the PR #404 timeout handling", async () => {
    expect(maxDuration).toBe(60);
    expect(page).toContain("await res.text()");
    expect(page).toContain("res.status === 504 || res.status === 408");

    rpc.mockImplementationOnce(async () => ({
      data: null,
      error: { message: "canceling statement due to statement timeout" },
    }));
    expect((await call()).status).toBe(200);

    vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockImplementation(async () => ({
      data: null,
      error: { message: "statement timeout" },
    }));
    const res = await call();
    expect(res.status).toBe(504);
    expect((await res.json()).error).toContain("โหลดช้าเกินกำหนด");
  });
});
