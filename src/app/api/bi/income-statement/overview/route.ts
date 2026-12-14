import { NextResponse } from "next/server";
import { z } from "zod";

import { requirePermission } from "@/lib/auth/requirePermission";
import { BI_PAGE_KEYS } from "@/lib/auth/rbac-pages";
import { fetchIncomeStatementOverview } from "@/lib/bi/income-statement-queries";
import { createAdminClient } from "@/lib/supabase/admin";

/** YTD all-branches VAT+expense can take ~20s; default Vercel limit returns non-JSON. */
export const maxDuration = 60;

const QuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  branch: z.enum(["HQ", "SYP"]).optional(),
});

function publicErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (/timeout|canceling statement|57014/i.test(message)) {
    return "โหลดช้าเกินกำหนด ลองรีเฟรชอีกครั้ง หรือเลือกช่วงที่สั้นลง";
  }
  return "โหลดรายงานกำไรขาดทุน (เฉพาะส่งบัญชี) ไม่สำเร็จ กรุณาลองใหม่";
}

export async function GET(req: Request) {
  const permCheck = await requirePermission(BI_PAGE_KEYS.incomeStatement);
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const url = new URL(req.url);
  const parsed = QuerySchema.safeParse({
    from: url.searchParams.get("from") ?? undefined,
    to: url.searchParams.get("to") ?? undefined,
    branch: url.searchParams.get("branch") || undefined,
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid query" }, { status: 400 });
  }

  if (parsed.data.from > parsed.data.to) {
    return NextResponse.json(
      { error: "from must be on or before to" },
      { status: 400 }
    );
  }

  try {
    const supabase = createAdminClient();
    const overview = await fetchIncomeStatementOverview(supabase, {
      from: parsed.data.from,
      to: parsed.data.to,
      branch: parsed.data.branch ?? null,
    });
    return NextResponse.json({ overview });
  } catch (error) {
    console.error("bi income-statement overview", error);
    const message = publicErrorMessage(error);
    const status = /ช้า|timeout|canceling statement|57014/i.test(message)
      ? 504
      : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
