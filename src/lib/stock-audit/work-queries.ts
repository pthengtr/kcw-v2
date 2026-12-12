import type { SupabaseClient } from "@supabase/supabase-js";

import type { StockAuditBranch } from "./types";
import {
  parseStockWorkAsOf,
  type StockWorkCounts,
  type StockWorkDaily,
  type StockWorkKpi,
  type StockWorkOperator,
} from "./work-types";

export { parseStockWorkAsOf } from "./work-types";

export function stockWorkKpiRpcParams(
  opts: {
    branch?: StockAuditBranch;
    asOf?: string;
    from?: string;
    to?: string;
  } = {}
): {
  p_branch: StockAuditBranch;
  p_as_of?: string;
  p_from?: string;
  p_to?: string;
} {
  const params: {
    p_branch: StockAuditBranch;
    p_as_of?: string;
    p_from?: string;
    p_to?: string;
  } = {
    p_branch: opts.branch ?? "HQ",
  };
  const from = parseStockWorkAsOf(opts.from);
  const to = parseStockWorkAsOf(opts.to);
  if (from || to) {
    if (from) params.p_from = from;
    if (to) params.p_to = to;
    return params;
  }
  const asOf = parseStockWorkAsOf(opts.asOf);
  if (asOf) params.p_as_of = asOf;
  return params;
}

function asNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (value == null) return "";
  return String(value);
}

function asBranch(value: unknown): StockAuditBranch {
  return asString(value).toUpperCase() === "SYP" ? "SYP" : "HQ";
}

export function parseStockWorkCounts(value: unknown): StockWorkCounts {
  const r = (value ?? {}) as Record<string, unknown>;
  const count_correct = asNumber(r.count_correct);
  const count_variance = asNumber(r.count_variance);
  const completedFromParts = count_correct + count_variance;
  return {
    count_correct,
    count_variance,
    count_edit: asNumber(r.count_edit),
    audit_approve: asNumber(r.audit_approve),
    audit_reject: asNumber(r.audit_reject),
    total_actions: asNumber(r.total_actions),
    completed_counts:
      r.completed_counts == null
        ? completedFromParts
        : asNumber(r.completed_counts),
    unique_bcodes: asNumber(r.unique_bcodes),
  };
}

function parseDaily(value: unknown): StockWorkDaily[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>;
    return {
      date: asString(r.date),
      ...parseStockWorkCounts(r),
    };
  });
}

function parseOperators(value: unknown): StockWorkOperator[] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const r = (row ?? {}) as Record<string, unknown>;
    const today = parseStockWorkCounts(r.today);
    const week = parseStockWorkCounts(r.week);
    const flat = parseStockWorkCounts(r);
    // Prefer top-level range fields; fall back to nested today for older payloads.
    const hasFlat =
      r.completed_counts != null ||
      r.count_correct != null ||
      r.unique_bcodes != null;
    return {
      line_user_id: asString(r.line_user_id),
      display_name: asString(r.display_name) || asString(r.line_user_id),
      count_correct: hasFlat ? flat.count_correct : today.count_correct,
      count_variance: hasFlat ? flat.count_variance : today.count_variance,
      count_edit: hasFlat ? flat.count_edit : today.count_edit,
      audit_approve: hasFlat ? flat.audit_approve : today.audit_approve,
      audit_reject: hasFlat ? flat.audit_reject : today.audit_reject,
      total_actions: hasFlat ? flat.total_actions : today.total_actions,
      completed_counts: hasFlat ? flat.completed_counts : today.completed_counts,
      unique_bcodes: hasFlat ? flat.unique_bcodes : today.unique_bcodes,
      today,
      week,
    };
  });
}

export function parseStockWorkKpi(value: unknown): StockWorkKpi {
  const r = (value ?? {}) as Record<string, unknown>;
  const summary_today = parseStockWorkCounts(r.summary_today);
  const summary_week = parseStockWorkCounts(r.summary_week);
  const summary_range = r.summary_range
    ? parseStockWorkCounts(r.summary_range)
    : summary_today;
  const today = asString(r.today);
  return {
    branch: asBranch(r.branch),
    as_of: asString(r.as_of),
    today,
    from: asString(r.from) || today,
    to: asString(r.to) || today,
    pending_approvals: asNumber(r.pending_approvals),
    summary_today,
    summary_week,
    summary_range,
    daily: parseDaily(r.daily),
    operators: parseOperators(r.operators),
  };
}

export async function fetchStockWorkKpi(
  supabase: SupabaseClient,
  opts: {
    branch?: StockAuditBranch;
    asOf?: string;
    from?: string;
    to?: string;
  } = {}
): Promise<StockWorkKpi> {
  const { data, error } = await supabase.rpc(
    "fn_stock_work_kpi",
    stockWorkKpiRpcParams(opts)
  );
  if (error) throw new Error(error.message || "fn_stock_work_kpi failed");
  return parseStockWorkKpi(data);
}
