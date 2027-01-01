import type { SupabaseClient } from "@supabase/supabase-js";

import { fetchExpenseOverview } from "./expense-queries";
import {
  deriveIncomeStatement,
  INCOME_STATEMENT_BRANCH_UUID,
} from "./income-statement";
import type { BiIncomeStatementOverview } from "./income-statement-types";
import { inclusiveDayCount, isFullCalendarYearRange } from "./sales-periods";
import { fetchVatOverview } from "./vat-queries";

function expenseBranchUuid(
  branch: string | null | undefined
): string | null {
  if (branch === "HQ") return INCOME_STATEMENT_BRANCH_UUID.HQ;
  if (branch === "SYP") return INCOME_STATEMENT_BRANCH_UUID.SYP;
  return null;
}

/**
 * The RPCs compare against the equal-length span ending the day before `from`.
 * When a leap year makes that differ from the previous calendar year, return a
 * probe range whose previous span is exactly that calendar year.
 */
export function leapYearCompareProbe(
  from: string,
  to: string
): { from: string; to: string } | null {
  if (!isFullCalendarYearRange(from, to)) return null;
  const prevYear = Number(from.slice(0, 4)) - 1;
  const prevDays = inclusiveDayCount(`${prevYear}-01-01`, `${prevYear}-12-31`);
  if (prevDays === inclusiveDayCount(from, to)) return null;
  const probeTo = Date.parse(`${from}T00:00:00Z`) + (prevDays - 1) * 86_400_000;
  return { from, to: new Date(probeTo).toISOString().slice(0, 10) };
}

export async function fetchIncomeStatementOverview(
  supabase: SupabaseClient,
  params: { from: string; to: string; branch?: string | null }
): Promise<BiIncomeStatementOverview> {
  const branch = params.branch ?? null;
  const load = (range: { from: string; to: string }) =>
    Promise.all([
      fetchVatOverview(supabase, {
        from: range.from,
        to: range.to,
        branch,
      }),
      fetchExpenseOverview(supabase, {
        from: range.from,
        to: range.to,
        branch: expenseBranchUuid(branch),
        source: "ENTRIES",
        limit: 5,
      }),
    ]);

  const probe = leapYearCompareProbe(params.from, params.to);
  const [[vat, companyExpense], compare] = await Promise.all([
    load(params),
    probe ? load(probe) : null,
  ]);

  if (compare) {
    const [compareVat, compareExpense] = compare;
    return deriveIncomeStatement({
      vat: {
        ...vat,
        previous_from: compareVat.previous_from,
        previous_to: compareVat.previous_to,
        previous_summary: compareVat.previous_summary,
      },
      companyExpense: {
        ...companyExpense,
        previous_summary: compareExpense.previous_summary,
      },
    });
  }

  return deriveIncomeStatement({ vat, companyExpense });
}
