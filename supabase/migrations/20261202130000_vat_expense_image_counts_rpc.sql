-- Batch-count original expense receipt images in storage.objects in one query
-- instead of issuing N+1 Storage list() HTTP calls per expense row on the VAT register.
create or replace function public.fn_vat_expense_image_counts(p_receipt_uuids text[])
returns table (receipt_uuid text, image_count int)
language sql
stable
security definer
set search_path = storage, public, pg_temp
as $$
  with refs as (
    select distinct btrim(u) as ref
    from unnest(coalesce(p_receipt_uuids, array[]::text[])) as u
    where btrim(u) <> ''
  )
  select
    refs.ref as receipt_uuid,
    count(o.id)::int as image_count
  from refs
  join storage.objects o
    on o.bucket_id = 'pictures'
   and o.name collate "C" >= ('public/expense_receipts/' || refs.ref || '/') collate "C"
   and o.name collate "C" <  ('public/expense_receipts/' || refs.ref || '0') collate "C"
   and right(o.name, 1) <> '/'
   and position('/' in substr(o.name, length('public/expense_receipts/' || refs.ref || '/') + 1)) = 0
  group by refs.ref;
$$;

comment on function public.fn_vat_expense_image_counts(text[]) is
  'Batch-count direct image objects under pictures/public/expense_receipts/<uuid>/ for the VAT register.';

grant execute on function public.fn_vat_expense_image_counts(text[]) to service_role;
