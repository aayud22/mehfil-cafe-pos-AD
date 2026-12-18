-- ==============================================================================
-- Migration 00032: Sales peak hours report
-- ==============================================================================
-- Sales by hour of the day (India time) and by weekday x hour, from paid bills,
-- for a date range. Shows the busiest hours, so staff and stock can be planned.
-- Net sales = bill total minus refunds given on that bill.
-- ==============================================================================

-- True when the signed-in user is active and has one of the roles
create or replace function public.has_active_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_active and role = any(p_roles)
  )
$$;


create or replace function public.get_peak_hours_report(p_from date, p_to date)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.has_active_role(array['owner', 'manager']) then
    raise exception 'Access denied';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Invalid date range';
  end if;
  if p_to - p_from > 366 then
    raise exception 'Date range can be at most one year';
  end if;

  return (
    with b as (
      select bl.id,
             bl.total - coalesce(bl.refunded_amount, 0) as net,
             coalesce(bl.order_type, 'dine_in') as order_type,
             extract(hour from bl.created_at at time zone 'Asia/Kolkata')::int as hr,
             extract(isodow from bl.created_at at time zone 'Asia/Kolkata')::int as dow
      from bills bl
      where (bl.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    ),
    items as (
      select oi.bill_id, sum(oi.quantity) as qty
      from order_items oi
      join b on b.id = oi.bill_id
      where oi.voided_at is null
      group by oi.bill_id
    ),
    by_hour as (
      select b.hr,
             count(*)::int as bills,
             round(sum(b.net), 2) as sales,
             coalesce(sum(i.qty), 0)::int as items,
             round(avg(b.net), 2) as avg_bill,
             count(*) filter (where b.order_type = 'dine_in')::int as dine_in,
             count(*) filter (where b.order_type = 'takeaway')::int as takeaway,
             count(*) filter (where b.order_type = 'delivery')::int as delivery
      from b left join items i on i.bill_id = b.id
      group by b.hr
    ),
    by_dow_hour as (
      select dow, hr, count(*)::int as bills, round(sum(net), 2) as sales
      from b group by dow, hr
    ),
    by_dow as (
      select dow, count(*)::int as bills, round(sum(net), 2) as sales
      from b group by dow
    ),
    -- how many times each weekday occurs in the range (for per-day averages)
    dow_days as (
      select extract(isodow from d)::int as dow, count(*)::int as n
      from generate_series(p_from, p_to, interval '1 day') d
      group by 1
    )
    select json_build_object(
      'from', p_from,
      'to', p_to,
      'days', (p_to - p_from) + 1,
      'total_bills', (select count(*) from b),
      'total_sales', (select coalesce(round(sum(net), 2), 0) from b),
      'hours', coalesce((select json_agg(h order by h.hr) from by_hour h), '[]'::json),
      'heatmap', coalesce((select json_agg(x order by x.dow, x.hr) from by_dow_hour x), '[]'::json),
      'weekdays', coalesce((
        select json_agg(json_build_object(
          'dow', dd.dow,
          'days', dd.n,
          'bills', coalesce(w.bills, 0),
          'sales', coalesce(w.sales, 0),
          'avg_sales', round(coalesce(w.sales, 0) / dd.n, 2)
        ) order by dd.dow)
        from dow_days dd left join by_dow w on w.dow = dd.dow
      ), '[]'::json)
    )
  );
end;
$$;
revoke execute on function public.get_peak_hours_report(date, date) from public, anon;
grant execute on function public.get_peak_hours_report(date, date) to authenticated;
