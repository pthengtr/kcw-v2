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

export function buildGeneralExpensePrefillUrl(
  request: Pick<
    ExpenseCashRequest,
    "id" | "amount" | "reason" | "extra_reason" | "branch"
  >
): string {
  const params = new URLSearchParams({
    cashRequestId: request.id,
    amount: String(Number(request.amount) || 0),
    desc: [request.reason, request.extra_reason].filter(Boolean).join(" · "),
  });
  if (request.branch) params.set("branch", request.branch);
  return `/expense/general?${params.toString()}`;
}

export function buildCompanyExpensePrefillUrl(
  request: Pick<
    ExpenseCashRequest,
    "id" | "amount" | "reason" | "extra_reason" | "branch"
  >
): string {
  const branchUuid = expenseCashBranchUuid(request.branch);
  const params = new URLSearchParams({
    cashRequestId: request.id,
    amount: String(Number(request.amount) || 0),
    desc: [request.reason, request.extra_reason].filter(Boolean).join(" · "),
  });
  return `/expense/company/${branchUuid}/create?${params.toString()}`;
}
