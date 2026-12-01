import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExpenseReceiptType, UUID } from "@/lib/types/models";

/**
 * No-op identity helper.
 * Auto-issue on voucher list load is retired; numbers are assigned only via
 * `issueExpensePvNumber`. Kept so search/table call sites stay stable.
 */
export async function ensureStoredPvNumbers(
  _supabase: SupabaseClient,
  receipts: ExpenseReceiptType[],
  ..._rest: unknown[]
): Promise<ExpenseReceiptType[]> {
  void _supabase;
  void _rest;
  return receipts;
}

/**
 * Manually issue a PV for any payment method, with an explicit voucher date.
 * The issue dialog defaults that date to the bill payment date.
 * Idempotent when a number already exists (including soft-cancelled).
 */
export async function issueExpensePvNumber(
  supabase: SupabaseClient,
  receiptUuid: UUID,
  voucherDate: string
): Promise<{ pv_number: string | null; error: string | null }> {
  const { data, error } = await supabase.rpc("fn_issue_expense_pv", {
    p_receipt_uuid: receiptUuid,
    p_voucher_date: voucherDate,
  });

  if (error) {
    return { pv_number: null, error: error.message };
  }

  const pv = typeof data === "string" && data ? data : null;
  return { pv_number: pv, error: pv ? null : "ไม่สามารถออกใบสำคัญจ่ายได้" };
}

/**
 * @deprecated Use `issueExpensePvNumber` with an explicit date.
 * Legacy force path still hits ensure RPC for older callers.
 */
export async function forceIssueExpensePvNumber(
  supabase: SupabaseClient,
  receiptUuid: UUID,
  voucherDate?: string
): Promise<{ pv_number: string | null; error: string | null }> {
  if (voucherDate) {
    return issueExpensePvNumber(supabase, receiptUuid, voucherDate);
  }

  const { data, error } = await supabase.rpc("fn_ensure_expense_pv_number", {
    p_receipt_uuid: receiptUuid,
    p_force: true,
  });

  if (error) {
    return { pv_number: null, error: error.message };
  }

  const pv = typeof data === "string" && data ? data : null;
  return { pv_number: pv, error: pv ? null : "ไม่สามารถออกใบสำคัญจ่ายได้" };
}
