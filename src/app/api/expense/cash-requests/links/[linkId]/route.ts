import { NextResponse } from "next/server";
import { z } from "zod";

import { requireExpenseCashViewer } from "@/lib/expense/cash-request-api";
import {
  computeExpenseCashClearance,
  formatExpenseCashMoney,
  normalizeExpenseCashExpenseLink,
  projectExpenseCashAllocationExcess,
  roundExpenseCashMoney,
  syncExpenseCashAccountingFromLinks,
} from "@/lib/expense/cash-request-clearance";

type RouteContext = { params: Promise<{ linkId: string }> };

const PatchSchema = z.object({
  allocated_amount: z.number().positive(),
  allow_over_clear: z.boolean().optional(),
});

export async function PATCH(req: Request, context: RouteContext) {
  const auth = await requireExpenseCashViewer();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { linkId } = await context.params;
  if (!z.string().uuid().safeParse(linkId).success) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      {
        error: firstIssue?.message || "Invalid body",
        details: parsed.error.flatten(),
      },
      { status: 400 }
    );
  }

  const { data: existing, error: loadError } = await auth.admin
    .from("expense_cash_expense_link")
    .select("*")
    .eq("id", linkId)
    .maybeSingle();

  if (loadError) {
    console.error("expense cash link patch load", loadError);
    return NextResponse.json({ error: "Unable to load link" }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "ไม่พบการเชื่อมบิล" }, { status: 404 });
  }

  const cashRequestId = String(existing.cash_request_id);
  const { data: request } = await auth.admin
    .from("expense_cash_request")
    .select("id,amount,accounting_status,short_code")
    .eq("id", cashRequestId)
    .maybeSingle();

  if (!request) {
    return NextResponse.json({ error: "ไม่พบคำขอ" }, { status: 404 });
  }
  if (request.accounting_status === "skipped") {
    return NextResponse.json(
      { error: "คำขอนี้ถูกทำเครื่องหมายว่าไม่ลงค่าใช้จ่ายแล้ว" },
      { status: 400 }
    );
  }

  const before = await syncExpenseCashAccountingFromLinks(
    auth.admin,
    cashRequestId
  );
  const { data: siblings } = await auth.admin
    .from("expense_cash_expense_link")
    .select("id,allocated_amount,expense_kind")
    .eq("cash_request_id", cashRequestId);

  const nextAllocated = roundExpenseCashMoney(parsed.data.allocated_amount);
  const otherLinked = roundExpenseCashMoney(
    (siblings ?? [])
      .filter((row) => String(row.id) !== linkId)
      .reduce((sum, row) => sum + (Number(row.allocated_amount) || 0), 0)
  );
  const remainingWithoutThis = roundExpenseCashMoney(
    Math.max(
      0,
      roundExpenseCashMoney(
        (Number(request.amount) || 0) - (before.clearance?.returned_sum ?? 0)
      ) - otherLinked
    )
  );
  const excess = projectExpenseCashAllocationExcess(
    remainingWithoutThis,
    nextAllocated
  );
  const overCheck = {
    ...computeExpenseCashClearance({
      cash_request_id: cashRequestId,
      amount: Number(request.amount) || 0,
      returned_sum: before.clearance?.returned_sum ?? 0,
      links: (siblings ?? []).map((row) =>
        String(row.id) === linkId
          ? {
              allocated_amount: nextAllocated,
              expense_kind: row.expense_kind,
            }
          : {
              allocated_amount: Number(row.allocated_amount) || 0,
              expense_kind: row.expense_kind,
            }
      ),
    }),
    excess,
    over_cleared: excess > 0,
  };

  if (overCheck.over_cleared && !parsed.data.allow_over_clear) {
    const shortCode = Number(request.short_code) || 0;
    return NextResponse.json(
      {
        error: `ยอดที่ลงเกินยอดค้างเคลียร์ (#${shortCode} เกิน ${formatExpenseCashMoney(overCheck.excess)} บาท) — ยืนยันอีกครั้งหากต้องการลงเกิน`,
        clearance: overCheck,
        short_code: shortCode,
        excess: overCheck.excess,
        requires_over_clear_confirm: true,
      },
      { status: 409 }
    );
  }

  const { data: updated, error: updateError } = await auth.admin
    .from("expense_cash_expense_link")
    .update({
      allocated_amount: nextAllocated,
      linked_by: auth.userId,
      linked_by_name: auth.userEmail,
    })
    .eq("id", linkId)
    .select("*")
    .single();

  if (updateError) {
    console.error("expense cash link patch", updateError);
    return NextResponse.json(
      { error: "อัปเดตยอดเชื่อมไม่สำเร็จ" },
      { status: 500 }
    );
  }

  const synced = await syncExpenseCashAccountingFromLinks(
    auth.admin,
    cashRequestId,
    { userId: auth.userId, userEmail: auth.userEmail }
  );

  return NextResponse.json({
    link: normalizeExpenseCashExpenseLink({
      ...updated,
      id: String(updated.id),
      cash_request_id: String(updated.cash_request_id),
      allocated_amount: Number(updated.allocated_amount) || 0,
    }),
    clearance: synced.clearance ?? overCheck,
    accounting_status: synced.accounting_status,
  });
}

export async function DELETE(_req: Request, context: RouteContext) {
  const auth = await requireExpenseCashViewer();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  const { linkId } = await context.params;
  if (!z.string().uuid().safeParse(linkId).success) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const { data: existing, error: loadError } = await auth.admin
    .from("expense_cash_expense_link")
    .select("id,cash_request_id")
    .eq("id", linkId)
    .maybeSingle();

  if (loadError) {
    console.error("expense cash link delete load", loadError);
    return NextResponse.json({ error: "Unable to load link" }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: "ไม่พบการเชื่อมบิล" }, { status: 404 });
  }

  const cashRequestId = String(existing.cash_request_id);
  const { error: deleteError } = await auth.admin
    .from("expense_cash_expense_link")
    .delete()
    .eq("id", linkId);

  if (deleteError) {
    console.error("expense cash link delete", deleteError);
    return NextResponse.json({ error: "ยกเลิกการเชื่อมไม่สำเร็จ" }, { status: 500 });
  }

  const synced = await syncExpenseCashAccountingFromLinks(
    auth.admin,
    cashRequestId,
    { userId: auth.userId, userEmail: auth.userEmail }
  );

  return NextResponse.json({
    deleted: true,
    clearance: synced.clearance,
    accounting_status: synced.accounting_status,
  });
}
