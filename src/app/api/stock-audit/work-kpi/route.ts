import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePermission } from "@/lib/auth/requirePermission";
import { STOCK_AUDIT_PAGE_KEY } from "@/lib/auth/rbac-pages";
import { fetchStockWorkKpi } from "@/lib/stock-audit/work-queries";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 30;

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const QuerySchema = z.object({
  branch: z.enum(["HQ", "SYP"]).optional(),
  as_of: IsoDate.optional(),
  from: IsoDate.optional(),
  to: IsoDate.optional(),
});

export async function GET(req: Request) {
  const permCheck = await requirePermission(STOCK_AUDIT_PAGE_KEY);
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const url = new URL(req.url);
  const parsed = QuerySchema.safeParse({
    branch: url.searchParams.get("branch") || undefined,
    as_of: url.searchParams.get("as_of") || undefined,
    from: url.searchParams.get("from") || undefined,
    to: url.searchParams.get("to") || undefined,
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const kpi = await fetchStockWorkKpi(supabase, {
      branch: parsed.data.branch ?? "HQ",
      asOf: parsed.data.as_of,
      from: parsed.data.from,
      to: parsed.data.to,
    });
    return NextResponse.json({ kpi });
  } catch (error) {
    console.error("stock work kpi", error);
    return NextResponse.json(
      { error: "โหลด KPI งานตรวจนับไม่สำเร็จ" },
      { status: 500 }
    );
  }
}
