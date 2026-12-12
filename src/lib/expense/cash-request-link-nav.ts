import {
  EXPENSE_HQ_BRANCH_UUID,
  EXPENSE_SYP_BRANCH_UUID,
} from "@/lib/expense/pv-number";
import type { ExpenseCashBranch, ExpenseCashRequest } from "@/lib/expense/cash-request";

export function expenseCashBranchUuid(
  branch: ExpenseCashBranch | null | undefined
): string {
  return branch === "SYP" ? EXPENSE_SYP_BRANCH_UUID : EXPENSE_HQ_BRANCH_UUID;
}

type PrefillRequest = Pick<
  ExpenseCashRequest,
  "id" | "amount" | "reason" | "extra_reason" | "branch"
>;

/** Prefill amount must be ค้างเคลียร์, not the original draw, or auto-link over-clears. */
export function expenseCashPrefillAmount(
  request: Pick<ExpenseCashRequest, "amount">,
  remaining?: number | null
): number {
  if (remaining != null && Number.isFinite(Number(remaining))) {
    return Math.max(0, Number(remaining) || 0);
  }
  return Math.max(0, Number(request.amount) || 0);
}

export function buildGeneralExpensePrefillUrl(
  request: PrefillRequest,
  remaining?: number | null
): string {
  const params = new URLSearchParams({
    cashRequestId: request.id,
    amount: String(expenseCashPrefillAmount(request, remaining)),
    desc: [request.reason, request.extra_reason].filter(Boolean).join(" · "),
  });
  if (request.branch) params.set("branch", request.branch);
  return `/expense/general?${params.toString()}`;
}

export function buildCompanyExpensePrefillUrl(
  request: PrefillRequest,
  remaining?: number | null
): string {
  const branchUuid = expenseCashBranchUuid(request.branch);
  const params = new URLSearchParams({
    cashRequestId: request.id,
    amount: String(expenseCashPrefillAmount(request, remaining)),
    desc: [request.reason, request.extra_reason].filter(Boolean).join(" · "),
  });
  return `/expense/company/${branchUuid}/create?${params.toString()}`;
}
