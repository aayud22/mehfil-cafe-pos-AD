-- ==============================================================================
-- Migration 00031: Slow-moving items report
-- ==============================================================================
-- For the last N days (from paid bills):
--   * menu items that never sold, did not sell in the period, or sold less
--     than a chosen number per week, with when they last sold
--   * stock items with stock on hand that were not used in the period, and
--     the money stuck in them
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


create or replace function public.get_slow_moving_report(
  p_days int default 30,
  p_min_per_week numeric default 3
)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_from date;
  v_days int;
  v_min_qty numeric;
begin
  if not public.has_active_role(array['owner', 'manager']) then
    raise exception 'Access denied';
  end if;
  v_days := coalesce(p_days, 30);
  if v_days < 1 or v_days > 365 then
    raise exception 'Days must be between 1 and 365';
  end if;
  if p_min_per_week is null or p_min_per_week < 0 then
    raise exception 'Minimum per week cannot be negative';
  end if;
  v_from := v_today - (v_days - 1);
  v_min_qty := round(p_min_per_week * v_days / 7.0, 1);

  return (
    with sales as (
      select oi.menu_item_id,
             oi.quantity,
             oi.quantity * oi.unit_price as revenue,
             (b.created_at at time zone 'Asia/Kolkata')::date as sold_on,
             b.created_at
      from order_items oi
      join bills b on b.id = oi.bill_id
      where oi.voided_at is null
    ),
    per_item as (
      select mi.id as menu_item_id,
             mi.name,
             coalesce(mc.name, 'Uncategorised') as category,
             mi.price,
             mi.is_available,
             (mi.created_at at time zone 'Asia/Kolkata')::date > v_from as is_new,
             coalesce(sum(s.quantity) filter (where s.sold_on >= v_from), 0)::bigint as quantity,
             round(coalesce(sum(s.revenue) filter (where s.sold_on >= v_from), 0)::numeric, 2) as revenue,
             max(s.created_at) as last_sold_at
      from menu_items mi
      left join menu_categories mc on mc.id = mi.category_id
      left join sales s on s.menu_item_id = mi.id
      group by mi.id, mi.name, mc.name, mi.price, mi.is_available, mi.created_at
    ),
    classified as (
      select p.*,
             case when p.last_sold_at is null then null
                  else v_today - (p.last_sold_at at time zone 'Asia/Kolkata')::date end as days_since_sale,
             case when p.last_sold_at is null then 'never'
                  when p.quantity = 0 then 'not_in_period'
                  when p.quantity < v_min_qty then 'slow'
                  else 'ok' end as status
      from per_item p
    ),
    stock as (
      select i.id as item_id, i.name, i.category, i.unit, i.current_stock, i.cost_per_unit,
             round(i.current_stock * i.cost_per_unit, 2) as value,
             (select max(l.created_at) from inventory_logs l where l.item_id = i.id and l.type = 'usage') as last_used_at
      from inventory_items i
      where i.current_stock > 0
    )
    select json_build_object(
      'from', v_from,
      'to', v_today,
      'days', v_days,
      'min_per_week', p_min_per_week,
      'min_qty', v_min_qty,
      'menu_items', coalesce((
        select json_agg(c order by
          case c.status when 'never' then 0 when 'not_in_period' then 1 else 2 end,
          c.quantity, c.days_since_sale desc nulls first, c.name)
        from classified c where c.status <> 'ok'
      ), '[]'::json),
      'ok_count', (select count(*) from classified where status = 'ok'),
      'stock_items', coalesce((
        select json_agg(x order by x.value desc, x.name)
        from (
          select s.*,
                 case when s.last_used_at is null then null
                      else v_today - (s.last_used_at at time zone 'Asia/Kolkata')::date end as days_since_use
          from stock s
          where s.last_used_at is null or (s.last_used_at at time zone 'Asia/Kolkata')::date < v_from
        ) x
      ), '[]'::json)
    )
  );
end;
$$;
revoke execute on function public.get_slow_moving_report(int, numeric) from public, anon;
grant execute on function public.get_slow_moving_report(int, numeric) to authenticated;
