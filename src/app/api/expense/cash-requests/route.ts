import { NextResponse } from "next/server";

import { requireExpenseCashViewer } from "@/lib/expense/cash-request-api";
import { loadExpenseCashClearanceMap } from "@/lib/expense/cash-request-clearance";

export async function GET() {
  const auth = await requireExpenseCashViewer();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  // RLS only allows admin SELECT; use service role after auth for staff view.
  const { data, error } = await auth.admin
    .from("expense_cash_request")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    console.error("expense cash list", error);
    return NextResponse.json({ error: "Unable to list requests" }, { status: 500 });
  }

  const requests = data ?? [];
  let clearanceById: Record<
    string,
    {
      returned_sum: number;
      linked_sum: number;
      remaining: number;
      excess: number;
      expense_kinds: string[];
      over_cleared: boolean;
    }
  > = {};
  let clearanceFailed = false;

  try {
    const map = await loadExpenseCashClearanceMap(
      auth.admin,
      requests.map((r) => String(r.id))
    );
    clearanceById = Object.fromEntries(
      [...map.entries()].map(([id, c]) => [
        id,
        {
          returned_sum: c.returned_sum,
          linked_sum: c.linked_sum,
          remaining: c.remaining,
          excess: c.excess,
          expense_kinds: c.expense_kinds,
          over_cleared: c.over_cleared,
        },
      ])
    );
  } catch (err) {
    // List still works, but the page must not pass off full amounts as ค้างเคลียร์.
    clearanceFailed = true;
    console.error("expense cash clearance map", err);
  }

  return NextResponse.json({
    requests,
    clearanceById,
    clearanceFailed,
    canManage: auth.isAdmin,
  });
}
