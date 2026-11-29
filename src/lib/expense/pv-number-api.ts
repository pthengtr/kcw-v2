import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExpenseReceiptType, UUID } from "@/lib/types/models";

type EnsureRow = { receipt_uuid: UUID; pv_number: string | null };

/**
 * Assign permanent PV numbers for receipts that are eligible but still null.
 * Idempotent; skip-type and credit notes stay null.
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
    .filter(
      (r) =>
        !r.pv_number &&
        r.doc_type !== "CREDIT_NOTE" &&
        !skip.has(r.payment_uuid)
    )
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
