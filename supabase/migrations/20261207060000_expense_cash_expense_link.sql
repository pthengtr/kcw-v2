-- Link paid cash advances to expense_general / expense_receipt for clearance tracking.
-- Does not create PV/VAT/bank transactions — bookkeeping metadata only.

create table if not exists public.expense_cash_expense_link (
  id uuid primary key default gen_random_uuid(),
  cash_request_id uuid not null
    references public.expense_cash_request (id) on delete cascade,
  expense_kind text not null
    check (expense_kind in ('general', 'company')),
  general_uuid uuid null
    references public.expense_general (general_uuid) on delete cascade,
  receipt_uuid uuid null
    references public.expense_receipt (receipt_uuid) on delete cascade,
  allocated_amount numeric(18, 2) not null
    check (allocated_amount > 0),
  linked_by text,
  linked_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_cash_expense_link_one_target check (
    (expense_kind = 'general' and general_uuid is not null and receipt_uuid is null)
    or
    (expense_kind = 'company' and receipt_uuid is not null and general_uuid is null)
  )
);

create unique index if not exists expense_cash_expense_link_general_uidx
  on public.expense_cash_expense_link (cash_request_id, general_uuid)
  where general_uuid is not null;

create unique index if not exists expense_cash_expense_link_receipt_uidx
  on public.expense_cash_expense_link (cash_request_id, receipt_uuid)
  where receipt_uuid is not null;

create index if not exists expense_cash_expense_link_cash_request_id_idx
  on public.expense_cash_expense_link (cash_request_id);

create index if not exists expense_cash_expense_link_general_uuid_idx
  on public.expense_cash_expense_link (general_uuid)
  where general_uuid is not null;

create index if not exists expense_cash_expense_link_receipt_uuid_idx
  on public.expense_cash_expense_link (receipt_uuid)
  where receipt_uuid is not null;

create or replace function public.expense_cash_expense_link_set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_expense_cash_expense_link_updated_at
  on public.expense_cash_expense_link;
create trigger trg_expense_cash_expense_link_updated_at
  before update on public.expense_cash_expense_link
  for each row
  execute function public.expense_cash_expense_link_set_updated_at();

comment on table public.expense_cash_expense_link is
  'Tracks allocated clearance of expense_cash_request against general/company expense bills';

-- Clearance helper: amount, returns, links, remaining, kinds.
create or replace function public.fn_expense_cash_clearance(p_cash_request_id uuid)
returns table (
  cash_request_id uuid,
  amount numeric,
  returned_sum numeric,
  linked_sum numeric,
  remaining numeric,
  expense_kinds text[]
)
language sql
stable
as $$
  with req as (
    select r.id, r.amount::numeric as amount
    from public.expense_cash_request r
    where r.id = p_cash_request_id
  ),
  ret as (
    select coalesce(sum(x.amount), 0)::numeric as returned_sum
    from public.expense_cash_return x
    where x.source_request_id = p_cash_request_id
      and x.status = 'returned'
  ),
  lnk as (
    select
      coalesce(sum(l.allocated_amount), 0)::numeric as linked_sum,
      coalesce(
        array_agg(distinct l.expense_kind order by l.expense_kind)
          filter (where l.expense_kind is not null),
        '{}'::text[]
      ) as expense_kinds
    from public.expense_cash_expense_link l
    where l.cash_request_id = p_cash_request_id
  )
  select
    req.id as cash_request_id,
    req.amount,
    ret.returned_sum,
    lnk.linked_sum,
    greatest(0, req.amount - ret.returned_sum - lnk.linked_sum) as remaining,
    lnk.expense_kinds
  from req
  cross join ret
  cross join lnk;
$$;

-- Auto-sync accounting_status from links + returned amounts (never overrides skipped).
create or replace function public.expense_cash_sync_accounting_from_clearance(
  p_cash_request_id uuid
)
returns void
language plpgsql
as $$
declare
  v_status text;
  v_accounting text;
  v_remaining numeric;
begin
  select status, accounting_status
    into v_status, v_accounting
  from public.expense_cash_request
  where id = p_cash_request_id;

  if not found then
    return;
  end if;

  -- Never override explicit skip, or non-paid rows.
  if v_accounting = 'skipped' or v_status is distinct from 'paid' then
    return;
  end if;

  select remaining into v_remaining
  from public.fn_expense_cash_clearance(p_cash_request_id);

  if v_remaining is null then
    return;
  end if;

  if v_remaining <= 0 then
    if v_accounting is distinct from 'recorded' then
      update public.expense_cash_request
      set accounting_status = 'recorded',
          accounting_skip_reason = null,
          accounting_skip_note = null,
          accounting_by = coalesce(accounting_by, 'system'),
          accounting_by_name = coalesce(accounting_by_name, 'auto-clearance'),
          accounting_at = now()
      where id = p_cash_request_id;
    end if;
  else
    if v_accounting is distinct from 'pending' then
      update public.expense_cash_request
      set accounting_status = 'pending',
          accounting_skip_reason = null,
          accounting_skip_note = null,
          accounting_by = coalesce(accounting_by, 'system'),
          accounting_by_name = coalesce(accounting_by_name, 'auto-clearance'),
          accounting_at = now()
      where id = p_cash_request_id;
    end if;
  end if;
end;
$$;

create or replace function public.trg_expense_cash_expense_link_sync_accounting()
returns trigger
language plpgsql
as $$
declare
  v_id uuid;
begin
  v_id := coalesce(new.cash_request_id, old.cash_request_id);
  if v_id is not null then
    perform public.expense_cash_sync_accounting_from_clearance(v_id);
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_expense_cash_expense_link_sync
  on public.expense_cash_expense_link;
create trigger trg_expense_cash_expense_link_sync
  after insert or update or delete on public.expense_cash_expense_link
  for each row
  execute function public.trg_expense_cash_expense_link_sync_accounting();

-- When a return is booked/cancelled, re-sync clearance on the source advance.
create or replace function public.trg_expense_cash_return_sync_accounting()
returns trigger
language plpgsql
as $$
declare
  v_id uuid;
begin
  v_id := coalesce(new.source_request_id, old.source_request_id);
  if v_id is not null then
    perform public.expense_cash_sync_accounting_from_clearance(v_id);
  end if;
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_expense_cash_return_sync_accounting
  on public.expense_cash_return;
create trigger trg_expense_cash_return_sync_accounting
  after insert or update of amount, status, source_request_id
    or delete on public.expense_cash_return
  for each row
  execute function public.trg_expense_cash_return_sync_accounting();

alter table public.expense_cash_expense_link enable row level security;

drop policy if exists expense_cash_expense_link_admin_select
  on public.expense_cash_expense_link;
create policy expense_cash_expense_link_admin_select
  on public.expense_cash_expense_link
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.kcw_user_roles ur
      where ur.user_id = auth.uid()
        and ur.role_key = 'admin'
    )
  );

drop policy if exists expense_cash_expense_link_admin_write
  on public.expense_cash_expense_link;
create policy expense_cash_expense_link_admin_write
  on public.expense_cash_expense_link
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.kcw_user_roles ur
      where ur.user_id = auth.uid()
        and ur.role_key = 'admin'
    )
  )
  with check (
    exists (
      select 1
      from public.kcw_user_roles ur
      where ur.user_id = auth.uid()
        and ur.role_key = 'admin'
    )
  );

grant select, insert, update, delete on public.expense_cash_expense_link
  to authenticated, service_role;
