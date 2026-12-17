import type { SupabaseClient } from "@supabase/supabase-js";

import {
  getJobById,
  isSiteWorkerOnline,
  pickLiveHqWorkerName,
  type JobQueueRow,
} from "@/lib/po/worker-jobs";

export const VAT_SYNC_JOB_TYPE = "sync_vat";

function mapJob(row: Record<string, unknown>): JobQueueRow {
  return {
    id: Number(row.id),
    job_type: String(row.job_type ?? ""),
    payload: (row.payload as Record<string, unknown> | null) ?? null,
    status: String(row.status ?? ""),
    worker_name: (row.worker_name as string | null) ?? null,
    requested_by: (row.requested_by as string | null) ?? null,
    source: (row.source as string | null) ?? null,
    requested_at: String(row.requested_at ?? ""),
    started_at: (row.started_at as string | null) ?? null,
    finished_at: (row.finished_at as string | null) ?? null,
    result_message: (row.result_message as string | null) ?? null,
    error_message: (row.error_message as string | null) ?? null,
  };
}

export async function fetchVatLastIngestedAt(
  supabase: SupabaseClient
): Promise<string | null> {
  const { data, error } = await supabase.rpc("fn_vat_last_ingested_at");
  if (error) throw error;
  return (data as string | null) ?? null;
}

export async function findInFlightVatSync(
  supabase: SupabaseClient
): Promise<JobQueueRow | null> {
  const { data, error } = await supabase.rpc("fn_vat_find_inflight_sync");
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return mapJob(row as Record<string, unknown>);
}

export async function getVatSyncJob(
  supabase: SupabaseClient,
  jobId: number
): Promise<JobQueueRow | null> {
  const job = await getJobById(supabase, jobId);
  if (!job || job.job_type !== VAT_SYNC_JOB_TYPE) return null;
  return job;
}

export async function enqueueVatSync(params: {
  supabase: SupabaseClient;
  requestedBy: string;
}): Promise<
  | { alreadyRunning: true; job: JobQueueRow }
  | { alreadyRunning: false; job: JobQueueRow; workerOnline: true }
  | {
      alreadyRunning: false;
      workerOnline: false;
      workerName: string;
      lastSeen: string | null;
    }
> {
  const { supabase, requestedBy } = params;

  const inFlight = await findInFlightVatSync(supabase);
  if (inFlight) {
    return { alreadyRunning: true, job: inFlight };
  }

  const siteHb = await isSiteWorkerOnline(supabase, "HQ");
  if (!siteHb.online) {
    return {
      alreadyRunning: false,
      workerOnline: false,
      workerName: siteHb.workerName,
      lastSeen: siteHb.lastSeen,
    };
  }

  const workerName =
    (await pickLiveHqWorkerName(supabase)) ?? siteHb.workerName;

  const { data, error } = await supabase.rpc("fn_vat_enqueue_sync", {
    p_requested_by: requestedBy,
  });
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) throw new Error("VAT enqueue returned no row");
  const job = mapJob(row as Record<string, unknown>);
  if (!job.worker_name) {
    job.worker_name = workerName;
  }
  return {
    alreadyRunning: false,
    workerOnline: true,
    job,
  };
}
