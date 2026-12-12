-- Product image KPI: storage overview + weekly coverage + operator range stats.
-- Counts images from storage.objects (pictures/product/<bcode>/...).
-- Progress = distinct stocked bcodes (HQ∪SYP, qty>0) that already have ≥1 image.
-- Unique product counts for operators use distinct bcode from events in range.

create or replace function public.fn_product_image_kpi(
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, ops, storage, raw_kcw, curated_kcw
set statement_timeout = '60s'
as $$
declare
  v_today date := (timezone('Asia/Bangkok', now()))::date;
  v_from date;
  v_to date;
  v_week_from date;
begin
  v_to := coalesce(p_to, v_today);
  v_from := coalesce(p_from, v_to - 6);

  if v_from > v_to then
    raise exception 'Invalid date range';
  end if;

  -- Monday-start week of the Monday 11 weeks before this week's Monday (12 weeks).
  v_week_from := (
    date_trunc('week', v_today::timestamp)::date - (11 * 7)
  );

  return (
    with daily as (
      select
        d.work_date,
        d.line_user_id,
        d.display_name,
        d.uploads::int as uploads,
        d.replaces::int as replaces,
        d.deletes::int as deletes,
        d.total_actions::int as total_actions,
        d.unique_products::int as unique_products
      from ops.product_image_kpi_daily d
      where d.work_date between v_from and v_to
    ),
    events_in_range as (
      select
        e.line_user_id,
        e.display_name,
        e.event_type,
        nullif(btrim(e.bcode), '') as bcode,
        (e.created_at at time zone 'Asia/Bangkok')::date as work_date
      from ops.product_image_event e
      where (e.created_at at time zone 'Asia/Bangkok')::date between v_from and v_to
        and nullif(btrim(e.bcode), '') is not null
    ),
    summary_today as (
      select
        coalesce((select sum(uploads)::int from daily where work_date = v_today), 0) as uploads,
        coalesce((select sum(replaces)::int from daily where work_date = v_today), 0) as replaces,
        coalesce((select sum(deletes)::int from daily where work_date = v_today), 0) as deletes,
        coalesce((select sum(total_actions)::int from daily where work_date = v_today), 0) as total_actions,
        (
          select count(distinct e.bcode)::int
          from events_in_range e
          where e.work_date = v_today
        ) as unique_products
    ),
    summary_range as (
      select
        coalesce((select sum(uploads)::int from daily), 0) as uploads,
        coalesce((select sum(replaces)::int from daily), 0) as replaces,
        coalesce((select sum(deletes)::int from daily), 0) as deletes,
        coalesce((select sum(total_actions)::int from daily), 0) as total_actions,
        (select count(distinct e.bcode)::int from events_in_range e) as unique_products
    ),
    operator_unique_today as (
      select
        e.line_user_id,
        count(distinct e.bcode)::int as unique_today
      from events_in_range e
      where e.work_date = v_today
      group by e.line_user_id
    ),
    operator_unique_range as (
      select
        e.line_user_id,
        count(distinct e.bcode)::int as unique_products
      from events_in_range e
      group by e.line_user_id
    ),
    operators as (
      select
        d.line_user_id,
        coalesce(nullif(max(d.display_name), ''), d.line_user_id) as display_name,
        coalesce(sum(d.uploads) filter (where d.work_date = v_today), 0)::int as uploads_today,
        coalesce(sum(d.replaces) filter (where d.work_date = v_today), 0)::int as replaces_today,
        coalesce(sum(d.deletes) filter (where d.work_date = v_today), 0)::int as deletes_today,
        coalesce(sum(d.total_actions) filter (where d.work_date = v_today), 0)::int as total_today,
        coalesce(max(ut.unique_today), 0)::int as unique_today,
        coalesce(sum(d.uploads), 0)::int as uploads,
        coalesce(sum(d.replaces), 0)::int as replaces,
        coalesce(sum(d.deletes), 0)::int as deletes,
        coalesce(sum(d.total_actions), 0)::int as total_actions,
        coalesce(max(ur.unique_products), 0)::int as unique_products
      from daily d
      left join operator_unique_today ut on ut.line_user_id = d.line_user_id
      left join operator_unique_range ur on ur.line_user_id = d.line_user_id
      group by d.line_user_id
    ),
    activity as (
      select
        e.created_at,
        e.display_name,
        e.line_user_id,
        e.event_type,
        e.bcode,
        e.storage_path
      from ops.product_image_event e
      where (e.created_at at time zone 'Asia/Bangkok')::date between v_from and v_to
      order by e.created_at desc
      limit 100
    ),
    storage_imgs as (
      select
        nullif(btrim(split_part(o.name, '/', 2)), '') as bcode,
        min((o.created_at at time zone 'Asia/Bangkok')::date) as first_image_date,
        count(*)::int as image_count
      from storage.objects o
      where o.bucket_id = 'pictures'
        and o.name like 'product/%/%'
        and right(o.name, 1) <> '/'
        and nullif(btrim(split_part(o.name, '/', 2)), '') is not null
      group by 1
    ),
    hq_stock as (
      select
        nullif(btrim(p."BCODE"), '') as bcode,
        coalesce(i.qty, public._stock_audit_parse_qty(p."QTYOH2"), 0) as qty
      from raw_kcw.raw_hq_icmas_products p
      left join curated_kcw.inventory_qty_latest i
        on i.branch = 'HQ'
       and i.bcode = nullif(btrim(p."BCODE"), '')
      where not public._stock_audit_is_canceled(p."CANCELED")
        and nullif(btrim(p."BCODE"), '') is not null
    ),
    syp_stock as (
      select
        nullif(btrim(p."BCODE"), '') as bcode,
        coalesce(i.qty, public._stock_audit_parse_qty(p."QTYOH2"), 0) as qty
      from raw_kcw.raw_syp_icmas_products p
      left join curated_kcw.inventory_qty_latest i
        on i.branch = 'SYP'
       and i.bcode = nullif(btrim(p."BCODE"), '')
      where not public._stock_audit_is_canceled(p."CANCELED")
        and nullif(btrim(p."BCODE"), '') is not null
    ),
    stocked as (
      select bcode from hq_stock where qty > 0
      union
      select bcode from syp_stock where qty > 0
    ),
    overview_counts as (
      select
        coalesce((select sum(image_count)::int from storage_imgs), 0) as total_images,
        coalesce((select count(*)::int from storage_imgs), 0) as products_with_images,
        coalesce((select count(*)::int from stocked), 0) as stocked_products,
        coalesce(
          (
            select count(*)::int
            from stocked s
            join storage_imgs i on i.bcode = s.bcode
          ),
          0
        ) as stocked_with_images
    ),
    overview as (
      select
        o.total_images,
        o.products_with_images,
        o.stocked_products,
        o.stocked_with_images,
        greatest(o.stocked_products - o.stocked_with_images, 0)::int as stocked_without_images,
        case
          when o.stocked_products <= 0 then 0::numeric
          else round(
            (o.stocked_with_images::numeric * 100.0) / o.stocked_products::numeric,
            1
          )
        end as progress_pct
      from overview_counts o
    ),
    weeks as (
      select generate_series(
        v_week_from::timestamp,
        date_trunc('week', v_today::timestamp),
        interval '1 week'
      )::date as week_start
    ),
    stocked_first as (
      select
        s.bcode,
        i.first_image_date
      from stocked s
      join storage_imgs i on i.bcode = s.bcode
    ),
    weekly_new as (
      select
        date_trunc('week', sf.first_image_date::timestamp)::date as week_start,
        count(*)::int as newly_covered
      from stocked_first sf
      where sf.first_image_date >= v_week_from
      group by 1
    ),
    weekly_base as (
      select
        w.week_start,
        (w.week_start + 6) as week_end,
        coalesce(n.newly_covered, 0)::int as newly_covered,
        (
          select count(*)::int
          from stocked_first sf
          where sf.first_image_date <= (w.week_start + 6)
        ) as cumulative_covered
      from weeks w
      left join weekly_new n on n.week_start = w.week_start
    ),
    weekly_progress as (
      select
        wb.week_start,
        wb.week_end,
        wb.newly_covered,
        wb.cumulative_covered,
        case
          when o.stocked_products <= 0 then 0::numeric
          else round(
            (wb.cumulative_covered::numeric * 100.0) / o.stocked_products::numeric,
            1
          )
        end as progress_pct
      from weekly_base wb
      cross join overview o
    )
    select jsonb_build_object(
      'from', v_from,
      'to', v_to,
      'today', v_today,
      'as_of', timezone('Asia/Bangkok', now()),
      'overview', coalesce(
        (select to_jsonb(o) from overview o),
        jsonb_build_object(
          'total_images', 0,
          'products_with_images', 0,
          'stocked_products', 0,
          'stocked_with_images', 0,
          'stocked_without_images', 0,
          'progress_pct', 0
        )
      ),
      'weekly_progress', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'week_start', wp.week_start,
              'week_end', wp.week_end,
              'newly_covered', wp.newly_covered,
              'cumulative_covered', wp.cumulative_covered,
              'progress_pct', wp.progress_pct
            )
            order by wp.week_start
          )
          from weekly_progress wp
        ),
        '[]'::jsonb
      ),
      'summary_today', coalesce(
        (select to_jsonb(s) from summary_today s),
        jsonb_build_object(
          'uploads', 0,
          'replaces', 0,
          'deletes', 0,
          'total_actions', 0,
          'unique_products', 0
        )
      ),
      'summary_range', coalesce(
        (select to_jsonb(s) from summary_range s),
        jsonb_build_object(
          'uploads', 0,
          'replaces', 0,
          'deletes', 0,
          'total_actions', 0,
          'unique_products', 0
        )
      ),
      'operators', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'line_user_id', o.line_user_id,
              'display_name', o.display_name,
              'uploads_today', o.uploads_today,
              'replaces_today', o.replaces_today,
              'deletes_today', o.deletes_today,
              'total_today', o.total_today,
              'unique_today', o.unique_today,
              'uploads', o.uploads,
              'replaces', o.replaces,
              'deletes', o.deletes,
              'total_actions', o.total_actions,
              'unique_products', o.unique_products
            )
            order by o.total_actions desc,
                     o.unique_products desc,
                     o.display_name
          )
          from operators o
        ),
        '[]'::jsonb
      ),
      'activity', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'created_at', a.created_at,
              'display_name', a.display_name,
              'line_user_id', a.line_user_id,
              'event_type', a.event_type,
              'bcode', a.bcode,
              'storage_path', a.storage_path
            )
            order by a.created_at desc
          )
          from activity a
        ),
        '[]'::jsonb
      )
    )
  );
end;
$$;

comment on function public.fn_product_image_kpi(date, date) is
  'Product image KPI: Storage overview + weekly stocked coverage + operator events for date range.';

revoke all on function public.fn_product_image_kpi(date, date) from public, anon, authenticated;
grant execute on function public.fn_product_image_kpi(date, date) to service_role;
