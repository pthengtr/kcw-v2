import type { SupabaseClient } from "@supabase/supabase-js";

import type {
  BiIncomeBlankCostLine,
  BiIncomeBlankCosts,
  BiIncomeBranchRow,
  BiIncomeOpexCategoryRow,
  BiIncomeOverview,
  BiIncomeTrendRow,
} from "./income-types";
import { isFullCalendarYearRange } from "./sales-periods";

function asNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function asNullableNumber(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return String(value);
}

function parseBranchRows(value: unknown): BiIncomeBranchRow[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>;
    return {
      key: asString(r.key),
      revenue_net: asNumber(r.revenue_net),
      cogs: asNumber(r.cogs),
      gross_profit: asNumber(r.gross_profit),
      opex: asNumber(r.opex),
      net_income: asNumber(r.net_income),
      bill_count: asNumber(r.bill_count),
    };
  });
}

function parseOpexCategoryRows(value: unknown): BiIncomeOpexCategoryRow[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>;
    return {
      key: asString(r.key),
      label: asString(r.label),
      amount: asNumber(r.amount),
    };
  });
}

function parseTrendRows(value: unknown): BiIncomeTrendRow[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>;
    return {
      period: asString(r.period),
      revenue_net: asNumber(r.revenue_net),
      cogs: asNumber(r.cogs),
      gross_profit: asNumber(r.gross_profit),
      opex: asNumber(r.opex),
      net_income: asNumber(r.net_income),
    };
  });
}

export function normalizeIncomeOverview(raw: unknown): BiIncomeOverview {
  const data = (raw ?? {}) as Record<string, unknown>;
  const summary = (data.summary ?? {}) as Record<string, unknown>;
  const previous = (data.previous_summary ?? {}) as Record<string, unknown>;

  return {
    from: asString(data.from),
    to: asString(data.to),
    branch: data.branch == null ? null : asString(data.branch),
    previous_from: asString(data.previous_from),
    previous_to: asString(data.previous_to),
    summary: {
      revenue_net: asNumber(summary.revenue_net),
      cogs: asNumber(summary.cogs),
      gross_profit: asNumber(summary.gross_profit),
      gross_margin_pct: asNullableNumber(summary.gross_margin_pct),
      opex: asNumber(summary.opex),
      net_income: asNumber(summary.net_income),
      net_margin_pct: asNullableNumber(summary.net_margin_pct),
      bill_count: asNumber(summary.bill_count),
      line_count: asNumber(summary.line_count),
      blank_cost_line_count: asNumber(summary.blank_cost_line_count),
    },
    previous_summary: {
      revenue_net: asNumber(previous.revenue_net),
      cogs: asNumber(previous.cogs),
      gross_profit: asNumber(previous.gross_profit),
      gross_margin_pct: asNullableNumber(previous.gross_margin_pct),
      opex: asNumber(previous.opex),
      net_income: asNumber(previous.net_income),
      net_margin_pct: asNullableNumber(previous.net_margin_pct),
    },
    by_branch: parseBranchRows(data.by_branch),
    opex_by_category: parseOpexCategoryRows(data.opex_by_category),
    trend_daily: parseTrendRows(data.trend_daily),
    trend_monthly: parseTrendRows(data.trend_monthly),
  };
}

function previousEqualSpan(from: string, to: string): {
  previous_from: string;
  previous_to: string;
} {
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  const spanDays = Math.round((toMs - fromMs) / 86_400_000);
  const prevToMs = fromMs - 86_400_000;
  const prevFromMs = prevToMs - spanDays * 86_400_000;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { previous_from: iso(prevFromMs), previous_to: iso(prevToMs) };
}

/** Full calendar years compare to the previous calendar year, including leap years. */
export function previousIncomeCompareRange(
  from: string,
  to: string
): {
  previous_from: string;
  previous_to: string;
} {
  if (isFullCalendarYearRange(from, to)) {
    const year = Number(from.slice(0, 4)) - 1;
    return {
      previous_from: `${year}-01-01`,
      previous_to: `${year}-12-31`,
    };
  }
  return previousEqualSpan(from, to);
}

function sameCalendarMonth(from: string, to: string): boolean {
  return from.slice(0, 7) === to.slice(0, 7);
}

/** Long ranges (YTD) time out if current+previous run sequentially under PostgREST's 8s cap. */
function shouldParallelizeCompare(from: string, to: string): boolean {
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs < fromMs) {
    return false;
  }
  const days = Math.round((toMs - fromMs) / 86_400_000) + 1;
  return days > 45;
}

export async function fetchIncomeOverview(
  supabase: SupabaseClient,
  params: { from: string; to: string; branch?: string | null }
): Promise<BiIncomeOverview> {
  const branch = params.branch ?? null;
  const includeDaily = sameCalendarMonth(params.from, params.to);

  const useCalendarYearCompare = isFullCalendarYearRange(
    params.from,
    params.to
  );

  if (
    !useCalendarYearCompare &&
    !shouldParallelizeCompare(params.from, params.to)
  ) {
    const { data, error } = await supabase.rpc("fn_bi_income_overview", {
      p_from: params.from,
      p_to: params.to,
      p_branch: branch,
      p_include_previous: true,
      p_include_daily: includeDaily,
    });

    if (error) {
      throw new Error(error.message || "โหลดรายงานกำไรขาดทุนไม่สำเร็จ");
    }

    return normalizeIncomeOverview(data);
  }

  const prev = previousIncomeCompareRange(params.from, params.to);
  const [currentRes, previousRes] = await Promise.all([
    supabase.rpc("fn_bi_income_overview", {
      p_from: params.from,
      p_to: params.to,
      p_branch: branch,
      p_include_previous: false,
      p_include_daily: includeDaily,
    }),
    supabase.rpc("fn_bi_income_overview", {
      p_from: prev.previous_from,
      p_to: prev.previous_to,
      p_branch: branch,
      p_include_previous: false,
      p_include_daily: false,
    }),
  ]);

  if (currentRes.error) {
    throw new Error(
      currentRes.error.message || "โหลดรายงานกำไรขาดทุนไม่สำเร็จ"
    );
  }
  if (previousRes.error) {
    throw new Error(
      previousRes.error.message || "โหลดรายงานกำไรขาดทุนไม่สำเร็จ"
    );
  }

  const overview = normalizeIncomeOverview(currentRes.data);
  const previous = normalizeIncomeOverview(previousRes.data);

  return {
    ...overview,
    previous_from: prev.previous_from,
    previous_to: prev.previous_to,
    previous_summary: {
      revenue_net: previous.summary.revenue_net,
      cogs: previous.summary.cogs,
      gross_profit: previous.summary.gross_profit,
      gross_margin_pct: previous.summary.gross_margin_pct,
      opex: previous.summary.opex,
      net_income: previous.summary.net_income,
      net_margin_pct: previous.summary.net_margin_pct,
    },
  };
}

function parseBlankCostLines(value: unknown): BiIncomeBlankCostLine[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>;
    return {
      bill_date: asString(r.bill_date),
      store_branch: asString(r.store_branch),
      reporting_branch: asString(r.reporting_branch),
      bill_no: asString(r.bill_no),
      bcode: asString(r.bcode),
      detail: asString(r.detail),
      qty: asNumber(r.qty),
      mtp: asNumber(r.mtp),
      amount_gross: asNumber(r.amount_gross),
      cost_status: asString(r.cost_status),
    };
  });
}

export function normalizeIncomeBlankCosts(raw: unknown): BiIncomeBlankCosts {
  const data = (raw ?? {}) as Record<string, unknown>;
  return {
    from: asString(data.from),
    to: asString(data.to),
    branch: data.branch == null ? null : asString(data.branch),
    limit: asNumber(data.limit),
    total_count: asNumber(data.total_count),
    returned_count: asNumber(data.returned_count),
    truncated: Boolean(data.truncated),
    lines: parseBlankCostLines(data.lines),
  };
}

export async function fetchIncomeBlankCosts(
  supabase: SupabaseClient,
  params: {
    from: string;
    to: string;
    branch?: string | null;
    limit?: number;
  }
): Promise<BiIncomeBlankCosts> {
  const { data, error } = await supabase.rpc("fn_bi_income_blank_costs", {
    p_from: params.from,
    p_to: params.to,
    p_branch: params.branch ?? null,
    p_limit: params.limit ?? 500,
  });

  if (error) {
    throw new Error(error.message || "โหลดรายการต้นทุนว่างไม่สำเร็จ");
  }

  return normalizeIncomeBlankCosts(data);
}
