import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExpenseCashAccountingStatus } from "@/lib/expense/cash-request";

export type ExpenseCashExpenseKind = "general" | "company";

export type ExpenseCashExpenseLink = {
  id: string;
  cash_request_id: string;
  expense_kind: ExpenseCashExpenseKind;
  general_uuid: string | null;
  receipt_uuid: string | null;
  allocated_amount: number;
  linked_by: string | null;
  linked_by_name: string | null;
  created_at: string;
  updated_at: string;
  /** Optional joined display fields from API enrichment. */
  bill_ref?: string | null;
  bill_total?: number | null;
};

export type ExpenseCashClearance = {
  cash_request_id: string;
  amount: number;
  returned_sum: number;
  linked_sum: number;
  remaining: number;
  /** How much linked_sum exceeds net advance (amount - returns); 0 when not over. */
  excess: number;
  expense_kinds: ExpenseCashExpenseKind[];
  over_cleared: boolean;
};

export type ClearanceInput = {
  cash_request_id: string;
  amount: number;
  returned_sum?: number;
  links?: Array<{ allocated_amount: number; expense_kind?: string | null }>;
};

/** Round to satang (2dp) so float noise cannot false-trigger over-clear. */
export function roundExpenseCashMoney(value: unknown): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/** Format baht for clearance warnings (keeps satang; does not Math.round to integer). */
export function formatExpenseCashMoney(value: unknown): string {
  const n = roundExpenseCashMoney(value);
  return n.toLocaleString("th-TH", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
}

/** Thai detail line: "#29 เกิน 50 บาท, #38 เกิน 10 บาท". */
export function formatExpenseCashOverClearDetails(
  items: Array<{ short_code: number; excess: number }>
): string {
  return items
    .filter((item) => roundExpenseCashMoney(item.excess) > 0)
    .map(
      (item) =>
        `#${item.short_code} เกิน ${formatExpenseCashMoney(item.excess)} บาท`
    )
    .join(", ");
}

export const EXPENSE_CASH_EXPENSE_KIND_LABEL: Record<
  ExpenseCashExpenseKind,
  string
> = {
  general: "ค่าใช้จ่ายทั่วไป",
  company: "ค่าใช้จ่ายบริษัท",
};

export function normalizeExpenseCashExpenseKind(
  value: unknown
): ExpenseCashExpenseKind | null {
  if (value === "general" || value === "company") return value;
  return null;
}

export function normalizeExpenseCashExpenseLink(
  row: Partial<ExpenseCashExpenseLink> & {
    id: string;
    cash_request_id: string;
    allocated_amount: number;
  }
): ExpenseCashExpenseLink {
  const kind =
    normalizeExpenseCashExpenseKind(row.expense_kind) ??
    (row.receipt_uuid ? "company" : "general");
  return {
    id: row.id,
    cash_request_id: row.cash_request_id,
    expense_kind: kind,
    general_uuid: row.general_uuid ?? null,
    receipt_uuid: row.receipt_uuid ?? null,
    allocated_amount: Number(row.allocated_amount) || 0,
    linked_by: row.linked_by ?? null,
    linked_by_name: row.linked_by_name ?? null,
    created_at: row.created_at ?? "",
    updated_at: row.updated_at ?? "",
    bill_ref: row.bill_ref ?? null,
    bill_total: row.bill_total != null ? Number(row.bill_total) : null,
  };
}

/** Pure clearance math used by APIs and tests. */
export function computeExpenseCashClearance(
  input: ClearanceInput
): ExpenseCashClearance {
  const amount = roundExpenseCashMoney(input.amount);
  const returned_sum = roundExpenseCashMoney(
    Math.max(0, Number(input.returned_sum) || 0)
  );
  const links = input.links ?? [];
  const linked_sum = roundExpenseCashMoney(
    links.reduce(
      (sum, link) => sum + (Number(link.allocated_amount) || 0),
      0
    )
  );
  const netAdvance = roundExpenseCashMoney(amount - returned_sum);
  const excess = roundExpenseCashMoney(Math.max(0, linked_sum - netAdvance));
  const remaining = roundExpenseCashMoney(Math.max(0, netAdvance - linked_sum));
  const kinds = new Set<ExpenseCashExpenseKind>();
  for (const link of links) {
    const kind = normalizeExpenseCashExpenseKind(link.expense_kind);
    if (kind) kinds.add(kind);
  }
  return {
    cash_request_id: input.cash_request_id,
    amount,
    returned_sum,
    linked_sum,
    remaining,
    excess,
    expense_kinds: [...kinds].sort(),
    // Exact match (alloc === remaining) must not warn; satang rounding above.
    over_cleared: excess > 0,
  };
}

/**
 * Excess if we add `allocatedAmount` on top of current clearance.
 * Prefer this over rebuilding link rows — avoids double-count drift.
 * Exact match (alloc === remaining) yields 0.
 */
export function projectExpenseCashAllocationExcess(
  remainingBefore: number,
  allocatedAmount: number
): number {
  return roundExpenseCashMoney(
    Math.max(
      0,
      roundExpenseCashMoney(allocatedAmount) -
        roundExpenseCashMoney(remainingBefore)
    )
  );
}

/**
 * Requests that must not be linked again, even with over-clear confirmed: already
 * on this bill, or nothing left to clear. Usually a retry from a stale screen.
 * Returns null when every request may be linked.
 */
export function expenseCashRelinkError(
  items: Array<{
    short_code: number;
    remaining: number;
    linked_to_bill: boolean;
  }>
): string | null {
  const blocked = items.flatMap((item) => {
    if (item.linked_to_bill) return [`#${item.short_code} เชื่อมกับบิลนี้อยู่แล้ว`];
    if (!(roundExpenseCashMoney(item.remaining) > 0)) {
      return [`#${item.short_code} เคลียร์ครบแล้ว`];
    }
    return [];
  });
  return blocked.length > 0
    ? `${blocked.join(", ")} — ไม่ได้เชื่อมซ้ำ กรุณาตรวจสอบยอดล่าสุด`
    : null;
}

export function expenseCashClearanceKindsLabel(
  kinds: ExpenseCashExpenseKind[]
): string | null {
  if (!kinds.length) return null;
  return kinds.map((k) => EXPENSE_CASH_EXPENSE_KIND_LABEL[k]).join(" + ");
}

/** Desired accounting status from clearance (never forces skipped). */
export function desiredAccountingFromClearance(args: {
  requestStatus: string;
  currentAccounting: ExpenseCashAccountingStatus;
  remaining: number;
}): ExpenseCashAccountingStatus {
  if (args.currentAccounting === "skipped") return "skipped";
  if (args.requestStatus !== "paid") return args.currentAccounting;
  return args.remaining <= 0 ? "recorded" : "pending";
}

/** Keeps `.in(...)` URLs short; ~400 UUIDs in one filter makes the fetch fail. */
const CLEARANCE_ID_CHUNK = 100;

export async function loadExpenseCashClearanceMap(
  admin: SupabaseClient,
  requestIds: string[]
): Promise<Map<string, ExpenseCashClearance>> {
  const unique = [...new Set(requestIds.filter(Boolean))];
  const chunks: string[][] = [];
  for (let i = 0; i < unique.length; i += CLEARANCE_ID_CHUNK) {
    chunks.push(unique.slice(i, i + CLEARANCE_ID_CHUNK));
  }
  const maps = await Promise.all(
    chunks.map((ids) => loadExpenseCashClearanceChunk(admin, ids))
  );
  return new Map(maps.flatMap((map) => [...map]));
}

async function loadExpenseCashClearanceChunk(
  admin: SupabaseClient,
  ids: string[]
): Promise<Map<string, ExpenseCashClearance>> {
  const map = new Map<string, ExpenseCashClearance>();

  const [requestsRes, returnsRes, linksRes] = await Promise.all([
    admin.from("expense_cash_request").select("id,amount").in("id", ids),
    admin
      .from("expense_cash_return")
      .select("source_request_id,amount,status")
      .in("source_request_id", ids)
      .eq("status", "returned"),
    admin
      .from("expense_cash_expense_link")
      .select("cash_request_id,allocated_amount,expense_kind")
      .in("cash_request_id", ids),
  ]);
  if (requestsRes.error) throw requestsRes.error;
  if (returnsRes.error) throw returnsRes.error;
  if (linksRes.error) throw linksRes.error;

  const returnedById = new Map<string, number>();
  for (const row of returnsRes.data ?? []) {
    const id = String(row.source_request_id);
    returnedById.set(
      id,
      (returnedById.get(id) ?? 0) + (Number(row.amount) || 0)
    );
  }

  const linksById = new Map<
    string,
    Array<{ allocated_amount: number; expense_kind?: string | null }>
  >();
  for (const row of linksRes.data ?? []) {
    const id = String(row.cash_request_id);
    const list = linksById.get(id) ?? [];
    list.push({
      allocated_amount: Number(row.allocated_amount) || 0,
      expense_kind: row.expense_kind,
    });
    linksById.set(id, list);
  }

  for (const row of requestsRes.data ?? []) {
    const id = String(row.id);
    map.set(
      id,
      computeExpenseCashClearance({
        cash_request_id: id,
        amount: Number(row.amount) || 0,
        returned_sum: returnedById.get(id) ?? 0,
        links: linksById.get(id) ?? [],
      })
    );
  }

  return map;
}

export type ExpenseCashAccountingSync = {
  accounting_status: ExpenseCashAccountingStatus;
  clearance: ExpenseCashClearance | null;
};

/**
 * Sync many requests with a fixed number of round trips. Looping one request at
 * a time ran batch-link past the function time limit after the links were saved.
 */
export async function syncExpenseCashAccountingForRequests(
  admin: SupabaseClient,
  requestIds: string[],
  actor?: { userId: string; userEmail: string }
): Promise<Map<string, ExpenseCashAccountingSync>> {
  const [{ data: requests, error }, clearanceMap] = await Promise.all([
    admin
      .from("expense_cash_request")
      .select("id,amount,status,accounting_status")
      .in("id", requestIds),
    loadExpenseCashClearanceMap(admin, requestIds),
  ]);
  if (error) throw error;

  const entries = await Promise.all(
    (requests ?? []).map(
      async (request): Promise<[string, ExpenseCashAccountingSync]> => {
        const id = String(request.id);
        const clearance =
          clearanceMap.get(id) ??
          computeExpenseCashClearance({
            cash_request_id: id,
            amount: Number(request.amount) || 0,
          });

        const current = (
          request.accounting_status === "recorded" ||
          request.accounting_status === "skipped"
            ? request.accounting_status
            : "pending"
        ) as ExpenseCashAccountingStatus;

        const desired = desiredAccountingFromClearance({
          requestStatus: String(request.status),
          currentAccounting: current,
          remaining: clearance.remaining,
        });

        if (desired !== current) {
          const patch: Record<string, unknown> = {
            accounting_status: desired,
            accounting_at: new Date().toISOString(),
            accounting_by: actor?.userId ?? "system",
            accounting_by_name: actor?.userEmail ?? "auto-clearance",
          };
          if (desired !== "skipped") {
            patch.accounting_skip_reason = null;
            patch.accounting_skip_note = null;
          }
          const { error: updateError } = await admin
            .from("expense_cash_request")
            .update(patch)
            .eq("id", id);
          if (updateError) throw updateError;
        }

        return [id, { accounting_status: desired, clearance }];
      }
    )
  );
  return new Map(entries);
}

export async function syncExpenseCashAccountingFromLinks(
  admin: SupabaseClient,
  requestId: string,
  actor?: { userId: string; userEmail: string }
): Promise<ExpenseCashAccountingSync> {
  const synced = await syncExpenseCashAccountingForRequests(
    admin,
    [requestId],
    actor
  );
  return (
    synced.get(requestId) ?? { accounting_status: "pending", clearance: null }
  );
}

/** Client helper: create a link after saving an expense bill. */
export async function postExpenseCashLink(args: {
  cashRequestId: string;
  kind: ExpenseCashExpenseKind;
  generalUuid?: string;
  receiptUuid?: string;
  allocatedAmount: number;
  allowOverClear?: boolean;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(
      `/api/expense/cash-requests/${args.cashRequestId}/links`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: args.kind,
          general_uuid: args.generalUuid ?? null,
          receipt_uuid: args.receiptUuid ?? null,
          allocated_amount: args.allocatedAmount,
          allow_over_clear: Boolean(args.allowOverClear),
        }),
      }
    );
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, error: json.error || "เชื่อมคำขอเบิกไม่สำเร็จ" };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "เชื่อมคำขอเบิกไม่สำเร็จ" };
  }
}

export async function notifyExpenseBillDeleted(args: {
  generalUuid?: string;
  receiptUuid?: string;
}): Promise<void> {
  try {
    await fetch("/api/expense/cash-requests/links/by-bill", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        general_uuid: args.generalUuid ?? null,
        receipt_uuid: args.receiptUuid ?? null,
      }),
    });
  } catch {
    // Best-effort; DB cascade + sync-on-read also covers this.
  }
}
