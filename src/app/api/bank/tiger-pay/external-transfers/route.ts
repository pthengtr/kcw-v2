import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePermission } from "@/lib/auth/requirePermission";
import { BANK_PAGE_KEYS } from "@/lib/auth/rbac-pages";
import { createAdminClient } from "@/lib/supabase/admin";
import { tigerPaySlipUrl } from "@/lib/bank/tiger-pay-format";
import { searchTigerPayExternalTransfers } from "@/lib/bank/tiger-pay-queries";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const QuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  from: Day.optional(),
  to: Day.optional(),
  flagged: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  category: z.enum(["all", "external", "tr_qr"]).default("all"),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

export async function GET(req: Request) {
  const permCheck = await requirePermission(BANK_PAGE_KEYS.tigerPay);
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const url = new URL(req.url);
  const parsed = QuerySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }
  const { search, from, to, flagged, category, limit, offset } = parsed.data;

  try {
    const supabase = createAdminClient();
    const result = await searchTigerPayExternalTransfers(supabase, {
      page: Math.floor(offset / limit) + 1,
      pageSize: limit,
      search,
      fromDay: from,
      toDay: to,
      flaggedOnly: flagged,
      category,
    });
    return NextResponse.json({
      rows: result.rows.map((row) => ({
        ...row,
        slip_url: tigerPaySlipUrl(row.slip_path),
      })),
      count: result.count,
      limit,
      offset,
    });
  } catch (error) {
    console.error("tiger-pay external transfers", error);
    return NextResponse.json(
      { error: "Unable to load external transfers" },
      { status: 500 }
    );
  }
}
