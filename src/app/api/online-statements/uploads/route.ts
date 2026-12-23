import { NextResponse } from "next/server";

import { requirePermission } from "@/lib/auth/requirePermission";
import { ONLINE_STATEMENT_READ_PAGE_KEYS } from "@/lib/auth/rbac-pages";
import { uploadAlertsStillOpen } from "@/lib/online-statements/upload-status";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const permCheck = await requirePermission(ONLINE_STATEMENT_READ_PAGE_KEYS);
  if (!permCheck.ok) {
    return NextResponse.json({ error: permCheck.message }, { status: permCheck.status });
  }

  const supabase = createAdminClient();
  const { data, error } = await supabase
    .schema("curated_kcw")
    .from("online_statement_uploads")
    .select(
      "id, format, shop, original_filename, status, row_count, error_message, created_at, applied_at"
    )
    .order("created_at", { ascending: false })
    .limit(12);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const uploads = data ?? [];
  const open = uploads.filter((row) => row.status !== "applied");
  let replacements = uploads;
  if (open.length > 0) {
    const filenames = [...new Set(open.map((row) => row.original_filename))];
    const applied = await supabase
      .schema("curated_kcw")
      .from("online_statement_uploads")
      .select(
        "id, format, shop, original_filename, status, row_count, error_message, created_at, applied_at"
      )
      .eq("status", "applied")
      .in("original_filename", filenames);
    if (applied.error) {
      return NextResponse.json({ error: applied.error.message }, { status: 500 });
    }
    replacements = [...uploads, ...(applied.data ?? [])];
  }

  const stillOpen = new Set(
    uploadAlertsStillOpen(uploads, replacements).map((row) => row.id)
  );
  return NextResponse.json({
    uploads: uploads.filter((row) => row.status === "applied" || stillOpen.has(row.id)),
  });
}
