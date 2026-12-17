import { NextResponse } from "next/server";

import { requireVatSyncRead, requireVatSyncWrite } from "@/lib/vat/access";
import {
  enqueueVatSync,
  fetchVatLastIngestedAt,
  findInFlightVatSync,
} from "@/lib/vat/sync";
import { isSiteWorkerOnline } from "@/lib/po/worker-jobs";
import { createAdminClient } from "@/lib/supabase/admin";

export async function GET() {
  const permCheck = await requireVatSyncRead();
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  try {
    const supabase = createAdminClient();
    const [lastIngestedAt, inFlightJob, hq] = await Promise.all([
      fetchVatLastIngestedAt(supabase),
      findInFlightVatSync(supabase),
      isSiteWorkerOnline(supabase, "HQ"),
    ]);
    return NextResponse.json({
      lastIngestedAt,
      inFlightJob,
      workerName: hq.workerName,
      workerOnline: hq.online,
      workerLastSeen: hq.lastSeen,
    });
  } catch (error) {
    console.error("vat sync meta", error);
    return NextResponse.json(
      { error: "Unable to load VAT sync status" },
      { status: 500 }
    );
  }
}

export async function POST() {
  const permCheck = await requireVatSyncWrite();
  if (!permCheck.ok) {
    return NextResponse.json(
      { error: permCheck.message },
      { status: permCheck.status }
    );
  }

  try {
    const supabase = createAdminClient();
    const result = await enqueueVatSync({
      supabase,
      requestedBy: permCheck.userId,
    });

    if (result.alreadyRunning) {
      return NextResponse.json(
        {
          alreadyRunning: true,
          message: "VAT sync already running",
          job: result.job,
        },
        { status: 409 }
      );
    }

    if (!result.workerOnline) {
      return NextResponse.json(
        {
          error: "HQ worker is offline",
          workerName: result.workerName,
          lastSeen: result.lastSeen,
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      alreadyRunning: false,
      job: result.job,
    });
  } catch (error) {
    console.error("vat sync enqueue", error);
    return NextResponse.json(
      { error: "Unable to enqueue VAT sync" },
      { status: 500 }
    );
  }
}
