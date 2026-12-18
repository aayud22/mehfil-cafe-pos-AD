-- ==============================================================================
-- Migration 00015: Release 5 Feature 11 — Best-Selling Items Report
-- ==============================================================================
-- Item-wise sales for any date range (Asia/Kolkata), counted from billed,
-- non-voided order items. Includes category totals and menu items that did
-- not sell at all in the range.
-- ==============================================================================

create or replace function public.get_item_sales_report(
  p_from date,
  p_to date
)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text;
  v_result json;
begin
  select role into v_role from profiles where id = auth.uid();
  if v_role is null or v_role not in ('owner', 'manager') then
    raise exception 'Access denied';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Invalid date range';
  end if;
  if p_to - p_from > 366 then
    raise exception 'Date range can be at most one year';
  end if;

  with sold as (
    select
      oi.menu_item_id,
      oi.quantity,
      oi.quantity * oi.unit_price as revenue,
      oi.order_id
    from order_items oi
    join bills b on b.id = oi.bill_id
    where oi.voided_at is null
      and (b.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
  ),
  per_item as (
    select
      mi.id as menu_item_id,
      mi.name,
      coalesce(mc.name, 'Uncategorised') as category,
      sum(s.quantity)::bigint as quantity,
      round(sum(s.revenue)::numeric, 2) as revenue,
      count(distinct s.order_id)::bigint as orders
    from sold s
    join menu_items mi on mi.id = s.menu_item_id
    left join menu_categories mc on mc.id = mi.category_id
    group by mi.id, mi.name, mc.name
  ),
  totals as (
    select coalesce(sum(quantity), 0) as qty, coalesce(sum(revenue), 0) as rev from per_item
  )
  select json_build_object(
    'from', p_from,
    'to', p_to,
    'days', (p_to - p_from) + 1,
    'total_quantity', (select qty from totals),
    'total_revenue', (select rev from totals),
    'items', coalesce((
      select json_agg(x order by x.quantity desc, x.revenue desc)
      from (
        select p.*,
               round(100.0 * p.revenue / nullif((select rev from totals), 0), 1) as revenue_share_pct
        from per_item p
      ) x
    ), '[]'::json),
    'categories', coalesce((
      select json_agg(c order by c.revenue desc)
      from (
        select category,
               sum(quantity)::bigint as quantity,
               round(sum(revenue)::numeric, 2) as revenue
        from per_item group by category
      ) c
    ), '[]'::json),
    'not_sold', coalesce((
      select json_agg(n order by n.name)
      from (
        select mi.id as menu_item_id, mi.name, coalesce(mc.name, 'Uncategorised') as category, mi.is_available
        from menu_items mi
        left join menu_categories mc on mc.id = mi.category_id
        where not exists (select 1 from per_item p where p.menu_item_id = mi.id)
      ) n
    ), '[]'::json)
  ) into v_result;

  return v_result;
end;
$$;

revoke execute on function public.get_item_sales_report(date, date) from public, anon;
grant execute on function public.get_item_sales_report(date, date) to authenticated;
