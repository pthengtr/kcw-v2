import { NextResponse } from "next/server";
import { z } from "zod";

import { requireVatRegisterRead } from "@/lib/vat/access";
import { buildVatRegisterDownload } from "@/lib/vat/register-workbook";
import { fetchVatRegister } from "@/lib/vat/register-queries";
import {
  monthStartIso,
  vatRegisterInDateRange,
  vatRegisterInUploadDateRange,
} from "@/lib/vat/register";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const maxDuration = 60;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const QuerySchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  branch: z.enum(["HQ", "SYP"]).optional(),
  side: z.enum(["sales", "purchase"]).optional(),
  view: z.enum(["book", "doc"]).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
  uploadFrom: isoDate.optional(),
  uploadTo: isoDate.optional(),
  /** Comma-separated document types; omit for all. Empty string = none (no download). */
  sheets: z.string().optional(),
});

function parseSheetsParam(raw: string | undefined): string[] | null | "none" {
  if (raw == null) return null;
  const names = raw
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (names.length === 0) return "none";
  return names;
}

export async function GET(req: Request) {
  const permCheck = await requireVatRegisterRead();
  if (!permCheck.ok) {
    return NextResponse.json({ error: permCheck.message }, { status: permCheck.status });
  }

  const url = new URL(req.url);
  const parsed = QuerySchema.safeParse({
    month: url.searchParams.get("month") ?? undefined,
    branch: url.searchParams.get("branch") || undefined,
    side: url.searchParams.get("side") || undefined,
    view: url.searchParams.get("view") || undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
    uploadFrom: url.searchParams.get("uploadFrom") || undefined,
    uploadTo: url.searchParams.get("uploadTo") || undefined,
    sheets: url.searchParams.get("sheets") ?? undefined,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  const sheetFilter = parseSheetsParam(parsed.data.sheets);
  if (sheetFilter === "none") {
    return NextResponse.json({ error: "เลือกประเภทเอกสารก่อนดาวน์โหลด" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const basis = parsed.data.view === "doc" ? "accounting" : "bill";
    const { rows: loaded, incomplete } = await fetchVatRegister(supabase, {
      monthStart: monthStartIso(parsed.data.month),
      branch: parsed.data.branch ?? null,
      side: parsed.data.side ?? null,
      basis,
    });
    if (incomplete) {
      return NextResponse.json(
        {
          error:
            "ข้อมูลเอกสารประกอบโหลดไม่ครบ — รีเฟรชรายงานแล้วลองดาวน์โหลดอีกครั้ง",
        },
        { status: 503 }
      );
    }
    const rows = loaded.filter(
      (row) =>
        vatRegisterInDateRange(row, parsed.data.from, parsed.data.to) &&
        vatRegisterInUploadDateRange(
          row,
          parsed.data.uploadFrom,
          parsed.data.uploadTo
        )
    );
    const download = await buildVatRegisterDownload(rows, {
      month: parsed.data.month,
      branch: parsed.data.branch ?? "ALL",
      side: parsed.data.side ?? "ALL",
      sheets: sheetFilter,
    });
    if (!download) {
      return NextResponse.json({ error: "ไม่มีรายการในช่วงวันที่ที่เลือก" }, { status: 404 });
    }
    return new NextResponse(new Uint8Array(download.body), {
      headers: {
        "Content-Type": download.contentType,
        "Content-Disposition": `attachment; filename="${download.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("vat register export", error);
    return NextResponse.json({ error: "ดาวน์โหลดไม่สำเร็จ" }, { status: 500 });
  }
}
