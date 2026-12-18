-- ==============================================================================
-- Migration 00014: Release 5 Feature 10 — Kitchen Preparation Time Tracking
-- ==============================================================================
-- Records when an order moves to preparing / ready / served, and adds a
-- report RPC with average wait, cook and total times for a month.
-- ==============================================================================

-- 1. Status timestamps
alter table public.orders
  add column if not exists preparing_at timestamptz,
  add column if not exists ready_at timestamptz,
  add column if not exists served_at timestamptz;

create index if not exists idx_orders_ready_at on public.orders(ready_at);

-- 2. Stamp the time of each status change (first time only)
create or replace function public.stamp_order_status_times()
returns trigger
language plpgsql
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'preparing' and new.preparing_at is null then
      new.preparing_at := now();
    elsif new.status = 'ready' and new.ready_at is null then
      new.ready_at := now();
    elsif new.status = 'served' and new.served_at is null then
      new.served_at := now();
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_stamp_status_times on public.orders;
create trigger trg_orders_stamp_status_times
  before update of status on public.orders
  for each row execute function public.stamp_order_status_times();

-- 3. Kitchen performance report for a month (YYYY-MM, Asia/Kolkata)
--    wait  = order placed -> kitchen started
--    cook  = kitchen started -> ready
--    total = order placed -> ready
create or replace function public.get_kitchen_performance(
  p_month text default to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM'),
  p_target_minutes int default 15
)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_start date;
  v_end date;
  v_result json;
begin
  select role into v_role from profiles where id = auth.uid();
  if v_role is null or v_role not in ('owner', 'manager') then
    raise exception 'Access denied';
  end if;

  v_start := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_end := (v_start + interval '1 month')::date;

  with timed as (
    select
      o.id,
      o.order_type,
      o.token_number,
      t.label as table_label,
      o.created_at,
      (o.created_at at time zone 'Asia/Kolkata') as created_local,
      extract(epoch from (o.preparing_at - o.created_at)) / 60.0 as wait_min,
      extract(epoch from (o.ready_at - coalesce(o.preparing_at, o.created_at))) / 60.0 as cook_min,
      extract(epoch from (o.ready_at - o.created_at)) / 60.0 as total_min,
      extract(epoch from (o.served_at - o.ready_at)) / 60.0 as serve_min
    from orders o
    left join cafe_tables t on t.id = o.table_id
    where o.ready_at is not null
      and o.status <> 'cancelled'
      and (o.created_at at time zone 'Asia/Kolkata')::date >= v_start
      and (o.created_at at time zone 'Asia/Kolkata')::date < v_end
  )
  select json_build_object(
    'month', p_month,
    'target_minutes', p_target_minutes,
    'orders_timed', (select count(*) from timed),
    'avg_wait_min', (select round(avg(wait_min)::numeric, 1) from timed),
    'avg_cook_min', (select round(avg(cook_min)::numeric, 1) from timed),
    'avg_total_min', (select round(avg(total_min)::numeric, 1) from timed),
    'avg_serve_min', (select round(avg(serve_min)::numeric, 1) from timed),
    'p90_total_min', (
      select round((percentile_cont(0.9) within group (order by total_min))::numeric, 1) from timed
    ),
    'within_target_pct', (
      select round(100.0 * count(*) filter (where total_min <= p_target_minutes) / nullif(count(*), 0), 0)
      from timed
    ),
    'by_day', coalesce((
      select json_agg(d order by d.day)
      from (
        select created_local::date as day,
               count(*) as orders,
               round(avg(total_min)::numeric, 1) as avg_total_min
        from timed group by 1
      ) d
    ), '[]'::json),
    'by_hour', coalesce((
      select json_agg(h order by h.hour)
      from (
        select extract(hour from created_local)::int as hour,
               count(*) as orders,
               round(avg(total_min)::numeric, 1) as avg_total_min
        from timed group by 1
      ) h
    ), '[]'::json),
    'slowest', coalesce((
      select json_agg(s)
      from (
        select id, order_type, token_number, table_label, created_at,
               round(total_min::numeric, 1) as total_min,
               (select coalesce(string_agg(oi.quantity || 'x ' || mi.name, ', '), '')
                  from order_items oi join menu_items mi on mi.id = oi.menu_item_id
                  where oi.order_id = timed.id and oi.voided_at is null) as items
        from timed
        order by total_min desc
        limit 5
      ) s
    ), '[]'::json)
  ) into v_result;

  return v_result;
end;
$$;
