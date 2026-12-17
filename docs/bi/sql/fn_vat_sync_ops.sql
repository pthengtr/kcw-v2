-- On-demand VAT warehouse refresh via ops.job_queue (job_type sync_vat).
-- Reuses public.fn_po_worker_heartbeat / public.fn_po_get_job / public.fn_pick_hq_worker.

create or replace function public.fn_vat_last_ingested_at()
returns timestamptz
language sql
stable
security definer
set search_path = raw_kcw, curated_kcw, public
as $$
  select least(
    (select max(p."_ingested_at") from raw_kcw.raw_hq_pimas_purchase_bills p),
    (select max(s."_ingested_at") from curated_kcw.fact_sales_bills_all s)
  );
$$;

create or replace function public.fn_vat_find_inflight_sync()
returns table (
  id bigint,
  job_type text,
  payload jsonb,
  status text,
  worker_name text,
  requested_by text,
  source text,
  requested_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  result_message text,
  error_message text
)
language sql
security definer
set search_path = ops, public
as $$
  select
    j.id, j.job_type, j.payload, j.status, j.worker_name, j.requested_by, j.source,
    j.requested_at, j.started_at, j.finished_at, j.result_message, j.error_message
  from ops.job_queue j
  where j.job_type = 'sync_vat'
    and j.status in ('pending', 'running')
    and j.requested_at > now() - interval '60 minutes'
  order by j.requested_at desc;
$$;

create or replace function public.fn_vat_enqueue_sync(p_requested_by text)
returns table (
  id bigint,
  job_type text,
  payload jsonb,
  status text,
  worker_name text,
  requested_by text,
  source text,
  requested_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  result_message text,
  error_message text
)
language plpgsql
security definer
set search_path = ops, public
as $$
declare
  v_hq text := public.fn_pick_hq_worker();
  v_batch_id text := gen_random_uuid()::text;
begin
  return query
  insert into ops.job_queue (
    job_type, payload, status, worker_name, requested_by, source
  ) values (
    'sync_vat',
    jsonb_build_object('task', 'sync_vat', 'site', 'HQ', 'batch_id', v_batch_id),
    'pending',
    v_hq,
    p_requested_by,
    'web'
  )
  returning
    job_queue.id, job_queue.job_type, job_queue.payload, job_queue.status,
    job_queue.worker_name, job_queue.requested_by, job_queue.source,
    job_queue.requested_at, job_queue.started_at, job_queue.finished_at,
    job_queue.result_message, job_queue.error_message;
end;
$$;

revoke all on function public.fn_vat_last_ingested_at() from public, anon, authenticated;
revoke all on function public.fn_vat_find_inflight_sync() from public, anon, authenticated;
revoke all on function public.fn_vat_enqueue_sync(text) from public, anon, authenticated;

grant execute on function public.fn_vat_last_ingested_at() to service_role;
grant execute on function public.fn_vat_find_inflight_sync() to service_role;
grant execute on function public.fn_vat_enqueue_sync(text) to service_role;
