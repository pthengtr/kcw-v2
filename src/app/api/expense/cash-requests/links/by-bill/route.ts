import { NextResponse } from "next/server";
import { z } from "zod";

import { requireExpenseCashViewer } from "@/lib/expense/cash-request-api";
import { syncExpenseCashAccountingFromLinks } from "@/lib/expense/cash-request-clearance";

const BodySchema = z
  .object({
    general_uuid: z.string().uuid().nullable().optional(),
    receipt_uuid: z.string().uuid().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    const hasGeneral = Boolean(data.general_uuid);
    const hasReceipt = Boolean(data.receipt_uuid);
    if (hasGeneral === hasReceipt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "ระบุ general_uuid หรือ receipt_uuid อย่างใดอย่างหนึ่ง",
      });
    }
  });

/** Best-effort cleanup when an expense bill is deleted from the UI. */
export async function DELETE(req: Request) {
  const auth = await requireExpenseCashViewer();
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    return NextResponse.json(
      { error: firstIssue?.message || "Invalid body" },
      { status: 400 }
    );
  }

  let query = auth.admin
    .from("expense_cash_expense_link")
    .select("id,cash_request_id");

  if (parsed.data.general_uuid) {
    query = query.eq("general_uuid", parsed.data.general_uuid);
  } else if (parsed.data.receipt_uuid) {
    query = query.eq("receipt_uuid", parsed.data.receipt_uuid);
  }

  const { data: links, error: loadError } = await query;
  if (loadError) {
    console.error("expense cash links by-bill load", loadError);
    return NextResponse.json({ error: "Unable to load links" }, { status: 500 });
  }

  const rows = links ?? [];
  if (rows.length === 0) {
    return NextResponse.json({ deleted: 0, request_ids: [] });
  }

  const ids = rows.map((r) => String(r.id));
  const requestIds = [...new Set(rows.map((r) => String(r.cash_request_id)))];

  const { error: deleteError } = await auth.admin
    .from("expense_cash_expense_link")
    .delete()
    .in("id", ids);

  if (deleteError) {
    // Cascade may already have removed them; still sync.
    console.error("expense cash links by-bill delete", deleteError);
  }

  for (const requestId of requestIds) {
    try {
      await syncExpenseCashAccountingFromLinks(auth.admin, requestId, {
        userId: auth.userId,
        userEmail: auth.userEmail,
      });
    } catch (err) {
      console.error("expense cash sync after bill delete", requestId, err);
    }
  }

  return NextResponse.json({
    deleted: ids.length,
    request_ids: requestIds,
  });
}
