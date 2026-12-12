-- Stock work KPI: date-range summary, unique bcodes, open pending variance drafts.
-- Keeps p_as_of for single-day / home callers; optional p_from/p_to for range filters.
-- Completed counts = count_correct + count_variance (daily target progress).
-- Unique bcodes = distinct bcode among completed count events in range.
-- Pending approvals = open drafts (has count_variance, no approve/reject yet).

drop function if exists public.fn_stock_work_kpi(text);
drop function if exists public.fn_stock_work_kpi(text, date);

create or replace function public.fn_stock_work_kpi(
  p_branch text default 'HQ',
  p_as_of date default null,
  p_from date default null,
  p_to date default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, stock
set statement_timeout = '30s'
as $$
declare
  v_branch text;
  v_bangkok_today date := public._stock_audit_bangkok_today();
  v_from date;
  v_to date;
  v_chart_end date;
  v_week_start date;
  v_swap date;
begin
  v_branch := upper(coalesce(nullif(btrim(p_branch), ''), 'HQ'));
  if v_branch not in ('HQ', 'SYP') then
    raise exception 'Invalid branch';
  end if;

  if p_from is not null or p_to is not null then
    v_to := coalesce(p_to, p_from, v_bangkok_today);
    v_from := coalesce(p_from, p_to, v_bangkok_today);
  elsif p_as_of is not null then
    v_from := p_as_of;
    v_to := p_as_of;
  else
    v_from := v_bangkok_today;
    v_to := v_bangkok_today;
  end if;

  if v_from > v_to then
    v_swap := v_from;
    v_from := v_to;
    v_to := v_swap;
  end if;

  if v_to > v_bangkok_today then
    v_to := v_bangkok_today;
  end if;
  if v_from > v_to then
    v_from := v_to;
  end if;

  v_chart_end := greatest(v_to, v_bangkok_today);
  v_week_start := v_chart_end - 6;

  return (
    with events as (
      select
        e.line_user_id,
        e.display_name,
        e.event_type,
        nullif(btrim(e.bcode), '') as bcode,
        e.draft_id,
        (e.created_at at time zone 'Asia/Bangkok')::date as work_date
      from stock.work_event e
      where e.branch = v_branch
        and (e.created_at at time zone 'Asia/Bangkok')::date
          between least(v_from, v_chart_end - 13) and v_chart_end
    ),
    type_counts as (
      select
        work_date,
        line_user_id,
        max(display_name) as display_name,
        count(*) filter (where event_type = 'count_correct')::int as count_correct,
        count(*) filter (where event_type = 'count_variance')::int as count_variance,
        count(*) filter (where event_type = 'count_edit')::int as count_edit,
        count(*) filter (where event_type = 'audit_approve')::int as audit_approve,
        count(*) filter (where event_type = 'audit_reject')::int as audit_reject,
        count(*)::int as total_actions
      from events
      group by work_date, line_user_id
    ),
    day_rollup as (
      select
        work_date,
        coalesce(sum(count_correct), 0)::int as count_correct,
        coalesce(sum(count_variance), 0)::int as count_variance,
        coalesce(sum(count_edit), 0)::int as count_edit,
        coalesce(sum(audit_approve), 0)::int as audit_approve,
        coalesce(sum(audit_reject), 0)::int as audit_reject,
        coalesce(sum(total_actions), 0)::int as total_actions,
        (
          coalesce(sum(count_correct), 0) + coalesce(sum(count_variance), 0)
        )::int as completed_counts
      from type_counts
      group by work_date
    ),
    calendar as (
      select (v_chart_end - g.i)::date as work_date
      from generate_series(0, 13) as g(i)
    ),
    daily as (
      select
        c.work_date as date,
        coalesce(d.completed_counts, 0)::int as completed_counts,
        coalesce(d.total_actions, 0)::int as total_actions,
        coalesce(d.count_correct, 0)::int as count_correct,
        coalesce(d.count_variance, 0)::int as count_variance,
        coalesce(d.count_edit, 0)::int as count_edit,
        coalesce(d.audit_approve, 0)::int as audit_approve,
        coalesce(d.audit_reject, 0)::int as audit_reject
      from calendar c
      left join day_rollup d on d.work_date = c.work_date
      order by c.work_date
    ),
    range_events as (
      select *
      from events
      where work_date between v_from and v_to
    ),
    summary_range as (
      select
        coalesce(count(*) filter (where event_type = 'count_correct'), 0)::int as count_correct,
        coalesce(count(*) filter (where event_type = 'count_variance'), 0)::int as count_variance,
        coalesce(count(*) filter (where event_type = 'count_edit'), 0)::int as count_edit,
        coalesce(count(*) filter (where event_type = 'audit_approve'), 0)::int as audit_approve,
        coalesce(count(*) filter (where event_type = 'audit_reject'), 0)::int as audit_reject,
        coalesce(count(*), 0)::int as total_actions,
        (
          coalesce(count(*) filter (where event_type = 'count_correct'), 0)
          + coalesce(count(*) filter (where event_type = 'count_variance'), 0)
        )::int as completed_counts,
        (
          select count(distinct r.bcode)::int
          from range_events r
          where r.bcode is not null
            and r.event_type in ('count_correct', 'count_variance')
        ) as unique_bcodes
      from range_events
    ),
    summary_today as (
      select
        coalesce(sum(count_correct), 0)::int as count_correct,
        coalesce(sum(count_variance), 0)::int as count_variance,
        coalesce(sum(count_edit), 0)::int as count_edit,
        coalesce(sum(audit_approve), 0)::int as audit_approve,
        coalesce(sum(audit_reject), 0)::int as audit_reject,
        coalesce(sum(total_actions), 0)::int as total_actions,
        (
          coalesce(sum(count_correct), 0) + coalesce(sum(count_variance), 0)
        )::int as completed_counts,
        (
          select count(distinct e.bcode)::int
          from events e
          where e.work_date = v_bangkok_today
            and e.bcode is not null
            and e.event_type in ('count_correct', 'count_variance')
        ) as unique_bcodes
      from day_rollup
      where work_date = v_bangkok_today
    ),
    summary_week as (
      select
        coalesce(sum(count_correct), 0)::int as count_correct,
        coalesce(sum(count_variance), 0)::int as count_variance,
        coalesce(sum(count_edit), 0)::int as count_edit,
        coalesce(sum(audit_approve), 0)::int as audit_approve,
        coalesce(sum(audit_reject), 0)::int as audit_reject,
        coalesce(sum(total_actions), 0)::int as total_actions,
        (
          coalesce(sum(count_correct), 0) + coalesce(sum(count_variance), 0)
        )::int as completed_counts,
        (
          select count(distinct e.bcode)::int
          from events e
          where e.work_date between v_week_start and v_chart_end
            and e.bcode is not null
            and e.event_type in ('count_correct', 'count_variance')
        ) as unique_bcodes
      from day_rollup
      where work_date between v_week_start and v_chart_end
    ),
    operator_unique as (
      select
        r.line_user_id,
        count(distinct r.bcode)::int as unique_bcodes
      from range_events r
      where r.bcode is not null
        and r.event_type in ('count_correct', 'count_variance')
      group by r.line_user_id
    ),
    operators as (
      select
        t.line_user_id,
        coalesce(nullif(max(t.display_name), ''), t.line_user_id) as display_name,
        coalesce(sum(t.count_correct), 0)::int as count_correct,
        coalesce(sum(t.count_variance), 0)::int as count_variance,
        coalesce(sum(t.count_edit), 0)::int as count_edit,
        coalesce(sum(t.audit_approve), 0)::int as audit_approve,
        coalesce(sum(t.audit_reject), 0)::int as audit_reject,
        coalesce(sum(t.total_actions), 0)::int as total_actions,
        (
          coalesce(sum(t.count_correct), 0) + coalesce(sum(t.count_variance), 0)
        )::int as completed_counts,
        coalesce(max(u.unique_bcodes), 0)::int as unique_bcodes,
        jsonb_build_object(
          'count_correct', coalesce(sum(t.count_correct) filter (
            where t.work_date = v_bangkok_today
          ), 0)::int,
          'count_variance', coalesce(sum(t.count_variance) filter (
            where t.work_date = v_bangkok_today
          ), 0)::int,
          'count_edit', coalesce(sum(t.count_edit) filter (
            where t.work_date = v_bangkok_today
          ), 0)::int,
          'audit_approve', coalesce(sum(t.audit_approve) filter (
            where t.work_date = v_bangkok_today
          ), 0)::int,
          'audit_reject', coalesce(sum(t.audit_reject) filter (
            where t.work_date = v_bangkok_today
          ), 0)::int,
          'total_actions', coalesce(sum(t.total_actions) filter (
            where t.work_date = v_bangkok_today
          ), 0)::int,
          'completed_counts', (
            coalesce(sum(t.count_correct) filter (where t.work_date = v_bangkok_today), 0)
            + coalesce(sum(t.count_variance) filter (where t.work_date = v_bangkok_today), 0)
          )::int,
          'unique_bcodes', coalesce((
            select count(distinct e.bcode)::int
            from events e
            where e.line_user_id = t.line_user_id
              and e.work_date = v_bangkok_today
              and e.bcode is not null
              and e.event_type in ('count_correct', 'count_variance')
          ), 0)
        ) as today,
        jsonb_build_object(
          'count_correct', coalesce(sum(t.count_correct) filter (
            where t.work_date between v_week_start and v_chart_end
          ), 0)::int,
          'count_variance', coalesce(sum(t.count_variance) filter (
            where t.work_date between v_week_start and v_chart_end
          ), 0)::int,
          'count_edit', coalesce(sum(t.count_edit) filter (
            where t.work_date between v_week_start and v_chart_end
          ), 0)::int,
          'audit_approve', coalesce(sum(t.audit_approve) filter (
            where t.work_date between v_week_start and v_chart_end
          ), 0)::int,
          'audit_reject', coalesce(sum(t.audit_reject) filter (
            where t.work_date between v_week_start and v_chart_end
          ), 0)::int,
          'total_actions', coalesce(sum(t.total_actions) filter (
            where t.work_date between v_week_start and v_chart_end
          ), 0)::int,
          'completed_counts', (
            coalesce(sum(t.count_correct) filter (
              where t.work_date between v_week_start and v_chart_end
            ), 0)
            + coalesce(sum(t.count_variance) filter (
              where t.work_date between v_week_start and v_chart_end
            ), 0)
          )::int,
          'unique_bcodes', coalesce((
            select count(distinct e.bcode)::int
            from events e
            where e.line_user_id = t.line_user_id
              and e.work_date between v_week_start and v_chart_end
              and e.bcode is not null
              and e.event_type in ('count_correct', 'count_variance')
          ), 0)
        ) as week
      from type_counts t
      left join operator_unique u on u.line_user_id = t.line_user_id
      where t.work_date between v_from and v_to
      group by t.line_user_id
    ),
    pending_approvals as (
      select count(*)::int as pending_count
      from (
        select draft_id
        from stock.work_event e
        where e.branch = v_branch
          and e.draft_id is not null
        group by e.draft_id
        having bool_or(e.event_type = 'count_variance')
           and not bool_or(e.event_type in ('audit_approve', 'audit_reject'))
      ) d
    ),
    empty_counts as (
      select jsonb_build_object(
        'count_correct', 0,
        'count_variance', 0,
        'count_edit', 0,
        'audit_approve', 0,
        'audit_reject', 0,
        'total_actions', 0,
        'completed_counts', 0,
        'unique_bcodes', 0
      ) as j
    )
    select jsonb_build_object(
      'branch', v_branch,
      'as_of', timezone('Asia/Bangkok', now()),
      'today', v_bangkok_today,
      'from', v_from,
      'to', v_to,
      'pending_approvals', coalesce((select pending_count from pending_approvals), 0),
      'summary_today', coalesce(
        (select to_jsonb(s) from summary_today s),
        (select j from empty_counts)
      ),
      'summary_week', coalesce(
        (select to_jsonb(s) from summary_week s),
        (select j from empty_counts)
      ),
      'summary_range', coalesce(
        (select to_jsonb(s) from summary_range s),
        (select j from empty_counts)
      ),
      'daily', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'date', d.date,
              'completed_counts', d.completed_counts,
              'total_actions', d.total_actions,
              'count_correct', d.count_correct,
              'count_variance', d.count_variance,
              'count_edit', d.count_edit,
              'audit_approve', d.audit_approve,
              'audit_reject', d.audit_reject
            )
            order by d.date
          )
          from daily d
        ),
        '[]'::jsonb
      ),
      'operators', coalesce(
        (
          select jsonb_agg(
            jsonb_build_object(
              'line_user_id', o.line_user_id,
              'display_name', o.display_name,
              'count_correct', o.count_correct,
              'count_variance', o.count_variance,
              'count_edit', o.count_edit,
              'audit_approve', o.audit_approve,
              'audit_reject', o.audit_reject,
              'total_actions', o.total_actions,
              'completed_counts', o.completed_counts,
              'unique_bcodes', o.unique_bcodes,
              'today', o.today,
              'week', o.week
            )
            order by o.completed_counts desc,
                     o.unique_bcodes desc,
                     o.display_name
          )
          from operators o
        ),
        '[]'::jsonb
      )
    )
  );
end;
$$;

revoke all on function public.fn_stock_work_kpi(text, date, date, date) from public, anon, authenticated;
grant execute on function public.fn_stock_work_kpi(text, date, date, date) to service_role;
