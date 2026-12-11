import { NextResponse } from "next/server";
import { z } from "zod";

import { requireVatRegisterWrite } from "@/lib/vat/access";
import { findVatRegisterLine } from "@/lib/vat/register-queries";
import { vatLineKey } from "@/lib/vat/register";
import { createAdminClient } from "@/lib/supabase/admin";

const LINE_KEY = /^[a-f0-9]{32}$/;

const BodySchema = z.object({
  branch: z.enum(["HQ", "SYP"]),
  side: z.enum(["sales", "purchase"]),
  sheet: z.string().min(1).max(80),
  billNo: z.string().min(1).max(80),
  billDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sourceRef: z.string().uuid().nullable().optional(),
  reportMonth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  watchInvoice: z.boolean().optional(),
  watchReceipt: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ lineKey: string }> }
) {
  const permCheck = await requireVatRegisterWrite();
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const { lineKey } = await context.params;
  if (!LINE_KEY.test(lineKey)) {
    return NextResponse.json({ error: "Invalid line" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  if (
    parsed.data.watchInvoice === undefined &&
    parsed.data.watchReceipt === undefined
  ) {
    return NextResponse.json({ error: "Nothing to update" }, { status: 400 });
  }

  const expected = vatLineKey({
    branch: parsed.data.branch,
    side: parsed.data.side,
    sheet: parsed.data.sheet,
    billNo: parsed.data.billNo,
    billDate: parsed.data.billDate,
    sourceRef: parsed.data.sourceRef ?? null,
  });
  if (expected !== lineKey) {
    return NextResponse.json({ error: "Line key mismatch" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const line = await findVatRegisterLine(
      supabase,
      lineKey,
      parsed.data.reportMonth
    );
    if (!line) {
      return NextResponse.json({ error: "Line not found" }, { status: 404 });
    }

    let currentInvoice = false;
    let currentReceipt = false;
    if (
      parsed.data.watchInvoice === undefined ||
      parsed.data.watchReceipt === undefined
    ) {
      const { data: evidence } = await supabase
        .schema("ops")
        .from("vat_line_evidence")
        .select("watch_invoice, watch_receipt")
        .eq("line_key", lineKey)
        .maybeSingle();
      currentInvoice = evidence?.watch_invoice === true;
      currentReceipt = evidence?.watch_receipt === true;
    }

    const watchInvoice = parsed.data.watchInvoice ?? currentInvoice;
    const watchReceipt = parsed.data.watchReceipt ?? currentReceipt;

    const { error } = await supabase.schema("ops").from("vat_line_evidence").upsert(
      {
        line_key: lineKey,
        branch: line.branch,
        side: line.side,
        doc_type: line.sheet,
        bill_no: line.bill_no,
        bill_date: line.bill_date,
        watch_invoice: watchInvoice,
        watch_receipt: watchReceipt,
        updated_by: permCheck.userId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "line_key" }
    );
    if (error) throw error;

    return NextResponse.json({
      ok: true,
      watchInvoice,
      watchReceipt,
    });
  } catch (error) {
    console.error("vat register watch", error);
    return NextResponse.json(
      { error: "Unable to save watch flags" },
      { status: 500 }
    );
  }
}
