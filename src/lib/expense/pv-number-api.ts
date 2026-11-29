import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExpenseReceiptType, UUID } from "@/lib/types/models";
import { shouldAutoIssueExpensePv } from "@/lib/expense/pv-issue";

type EnsureRow = { receipt_uuid: UUID; pv_number: string | null };

/**
 * Assign permanent PV numbers for receipts that are auto-eligible but still null.
 * Idempotent; skip-type, credit notes, and non-director methods stay null unless
 * already assigned. Does not force-issue special cases.
 */
export async function ensureStoredPvNumbers(
  supabase: SupabaseClient,
  receipts: ExpenseReceiptType[],
  skipPaymentUuids?: ReadonlySet<string> | UUID[]
): Promise<ExpenseReceiptType[]> {
  let skip: ReadonlySet<string>;
  if (skipPaymentUuids) {
    skip = skipPaymentUuids instanceof Set ? skipPaymentUuids : new Set(skipPaymentUuids);
  } else {
    const { data: methods } = await supabase
      .from("payment_method")
      .select("payment_uuid, voucher_type");
    skip = new Set(
      (methods ?? [])
        .filter((m) => m.voucher_type === "skip")
        .map((m) => String(m.payment_uuid))
    );
  }

  const missing = receipts
    .filter((r) => shouldAutoIssueExpensePv(r, skip))
    .map((r) => r.receipt_uuid);

  if (missing.length === 0) return receipts;

  const { data, error } = await supabase.rpc("fn_ensure_expense_pv_numbers", {
    p_receipt_uuids: missing,
  });

  if (error) {
    console.log(error);
    return receipts;
  }

  const byId = new Map<string, string>();
  for (const row of (data ?? []) as EnsureRow[]) {
    if (row?.receipt_uuid && row?.pv_number) {
      byId.set(row.receipt_uuid, row.pv_number);
    }
  }
  if (byId.size === 0) return receipts;

  return receipts.map((r) => {
    const pv = byId.get(r.receipt_uuid);
    return pv ? { ...r, pv_number: pv } : r;
  });
}

/**
 * Force-issue a PV for a special-case bill (admin). Idempotent when already set.
 */
export async function forceIssueExpensePvNumber(
  supabase: SupabaseClient,
  receiptUuid: UUID
): Promise<{ pv_number: string | null; error: string | null }> {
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
