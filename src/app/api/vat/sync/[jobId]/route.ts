import { NextResponse } from "next/server";

import { requireVatSyncRead } from "@/lib/vat/access";
import { getVatSyncJob } from "@/lib/vat/sync";
import { createAdminClient } from "@/lib/supabase/admin";

type Params = { params: Promise<{ jobId: string }> };

export async function GET(_req: Request, { params }: Params) {
  const permCheck = await requireVatSyncRead();
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  const { jobId: rawId } = await params;
  const jobId = Number(rawId);
  if (!Number.isFinite(jobId) || jobId <= 0) {
    return NextResponse.json({ error: "Invalid job id" }, { status: 400 });
  }

  try {
    const supabase = createAdminClient();
    const job = await getVatSyncJob(supabase, jobId);
    if (!job) {
      return NextResponse.json({ error: "Job not found" }, { status: 404 });
    }
    return NextResponse.json({ job });
  } catch (error) {
    console.error("vat sync poll", error);
    return NextResponse.json(
      { error: "Unable to load VAT sync job" },
      { status: 500 }
    );
  }
}
