import { NextResponse } from "next/server";
import { z } from "zod";

import { requireVatRegisterRead } from "@/lib/vat/access";
import { fetchVatDocTrackingOutstanding } from "@/lib/vat/register-queries";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 60;

const QuerySchema = z.object({
  branch: z.enum(["HQ", "SYP"]).optional(),
  side: z.enum(["sales", "purchase"]).optional(),
});

export async function GET(req: Request) {
  const permCheck = await requireVatRegisterRead();
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const url = new URL(req.url);
  const parsed = QuerySchema.safeParse({
    branch: url.searchParams.get("branch") || undefined,
    side: url.searchParams.get("side") || undefined,
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const rows = await fetchVatDocTrackingOutstanding(supabase, {
      branch: parsed.data.branch ?? null,
      side: parsed.data.side ?? null,
    });
    return NextResponse.json(
      { rows, incomplete: false },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("vat register outstanding", error);
    const detail =
      error && typeof error === "object" && "message" in error
        ? String((error as { message: unknown }).message)
        : error instanceof Error
          ? error.message
          : null;
    return NextResponse.json(
      {
        error: "Unable to load document tracking",
        ...(detail ? { detail } : {}),
      },
      { status: 500 }
    );
  }
}
