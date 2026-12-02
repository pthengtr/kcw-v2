import { NextResponse } from "next/server";
import { z } from "zod";

import { requireVatRegisterWrite } from "@/lib/vat/access";
import { monthStartIso } from "@/lib/vat/register";
import { findVatRegisterLine } from "@/lib/vat/register-queries";
import { createAdminClient } from "@/lib/supabase/admin";

const LINE_KEY = /^[a-f0-9]{32}$/;
const EXPENSE_BUCKET = "pictures";

const BodySchema = z.object({
  reportMonth: z.string().regex(/^\d{4}-\d{2}(-\d{2})?$/),
  names: z.array(z.string().min(1).max(200)).min(1).max(50),
  use: z.boolean(),
});

/**
 * Mark (or unmark) original expense images as the tax invoice for a general
 * expense line. Only references the source file; the image is never copied or removed.
 */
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
  const { reportMonth, use } = parsed.data;
  const names = [...new Set(parsed.data.names)];

  try {
    const supabase = createAdminClient();
    const line = await findVatRegisterLine(
      supabase,
      lineKey,
      reportMonth.length === 7 ? monthStartIso(reportMonth) : reportMonth
    );
    if (!line) {
      return NextResponse.json({ error: "Line not found" }, { status: 404 });
    }
    if (line.source !== "expense" || !line.source_ref) {
      return NextResponse.json(
        { error: "ใช้ได้เฉพาะรูปค่าใช้จ่ายเดิม" },
        { status: 400 }
      );
    }

    if (use) {
      const folder = `public/expense_receipts/${line.source_ref}`;
      const listed = await supabase.storage.from(EXPENSE_BUCKET).list(folder);
      if (listed.error) throw listed.error;
      const present = new Set((listed.data ?? []).map((item) => item.name));
      if (!names.every((name) => present.has(name))) {
        return NextResponse.json({ error: "ไม่พบรูปที่เลือก" }, { status: 400 });
      }

      const evidence = await supabase.schema("ops").from("vat_line_evidence").upsert(
        {
          line_key: line.line_key,
          branch: line.branch,
          side: line.side,
          doc_type: line.sheet,
          bill_no: line.bill_no,
          bill_date: line.bill_date,
          updated_by: permCheck.userId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "line_key", ignoreDuplicates: true }
      );
      if (evidence.error) throw evidence.error;

      const { error } = await supabase
        .schema("ops")
        .from("vat_line_expense_invoice_images")
        .upsert(
          names.map((name) => ({
            line_key: lineKey,
            image_name: name,
            selected_by: permCheck.userId,
          })),
          { onConflict: "line_key,image_name", ignoreDuplicates: true }
        );
      if (error) throw error;
    } else {
      const { error } = await supabase
        .schema("ops")
        .from("vat_line_expense_invoice_images")
        .delete()
        .eq("line_key", lineKey)
        .in("image_name", names);
      if (error) throw error;
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("vat register expense invoice", error);
    return NextResponse.json(
      { error: "Unable to save expense invoice images" },
      { status: 500 }
    );
  }
}
