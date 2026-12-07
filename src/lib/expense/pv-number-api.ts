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

/**
 * Mark a bill "ไม่ออกใบสำคัญจ่าย" (waived = true) or return it to รอออก (false).
 * Only touches `pv_waived_at`; never assigns a PV number.
 */
export async function setExpensePvWaived(
  supabase: SupabaseClient,
  receiptUuid: UUID,
  waived: boolean
): Promise<{ pv_waived_at: string | null; error: string | null }> {
  const { data, error } = await supabase.rpc("fn_set_expense_pv_waived", {
    p_receipt_uuid: receiptUuid,
    p_waived: waived,
  });

  if (error) return { pv_waived_at: null, error: error.message };
  if (waived && !data) {
    return { pv_waived_at: null, error: "บันทึกสถานะไม่สำเร็จ" };
  }
  return {
    pv_waived_at: waived && typeof data === "string" ? data : null,
    error: null,
  };
}

/**
 * Soft-cancel an active PV. Keeps `pv_number` for history / no-reuse.
 * Only touches `pv_cancelled_at` + `pv_cancel_reason` + `pv_cancelled_by`.
 * Blocked when the bill is linked to a bank-statement / payment match.
 */
export async function cancelExpensePvNumber(
  supabase: SupabaseClient,
  receiptUuid: UUID,
  reason: string
): Promise<{
  pv_cancelled_at: string | null;
  pv_cancel_reason: string | null;
  pv_cancelled_by?: string | null;
  error: string | null;
}> {
  const trimmed = reason.trim();
  if (!trimmed) {
    return {
      pv_cancelled_at: null,
      pv_cancel_reason: null,
      error: "ต้องระบุเหตุผลการยกเลิกใบสำคัญจ่าย",
    };
  }

  const { data, error } = await supabase.rpc("fn_cancel_expense_pv", {
    p_receipt_uuid: receiptUuid,
    p_reason: trimmed,
  });

  if (error) {
    return {
      pv_cancelled_at: null,
      pv_cancel_reason: null,
      error: error.message,
    };
  }
  if (!data || typeof data !== "string") {
    return {
      pv_cancelled_at: null,
      pv_cancel_reason: null,
      error: "ยกเลิกใบสำคัญจ่ายไม่สำเร็จ",
    };
  }
  const { data: auth } = await supabase.auth.getUser();
  return {
    pv_cancelled_at: data,
    pv_cancel_reason: trimmed,
    pv_cancelled_by: auth.user?.email ?? auth.user?.id ?? null,
    error: null,
  };
}
