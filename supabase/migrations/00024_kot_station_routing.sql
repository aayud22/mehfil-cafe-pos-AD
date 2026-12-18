-- ==============================================================================
-- Migration 00024: Auto KOT Routing (Barista and Kitchen)
-- ==============================================================================
-- Each menu category belongs to a station: 'kitchen' (food) or 'barista'
-- (coffee and drinks). Every order item remembers its station when it is
-- ordered, so the barista screen shows only drinks and the kitchen screen only
-- food. Each station marks its own items ready; when every item of an order is
-- ready, the order becomes ready for the waiter.
-- ==============================================================================

alter table public.menu_categories
  add column if not exists station text not null default 'kitchen'
  check (station in ('kitchen', 'barista'));

-- Best guess for existing drink categories. The manager can change it on the menu page.
update public.menu_categories
set station = 'barista'
where name ~* '(coffee|chai|tea|shake|drink|beverage|juice|mocktail|lassi|smoothie|frappe|latte)';

alter table public.order_items
  add column if not exists station text not null default 'kitchen'
  check (station in ('kitchen', 'barista')),
  add column if not exists ready_at timestamptz;

-- Remember the item's station when it is ordered
create or replace function public.set_order_item_station()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  select c.station into new.station
  from menu_items m join menu_categories c on c.id = m.category_id
  where m.id = new.menu_item_id;
  new.station := coalesce(new.station, 'kitchen');
  return new;
end;
$$;

drop trigger if exists trg_order_items_set_station on public.order_items;
create trigger trg_order_items_set_station
  before insert on public.order_items
  for each row execute function public.set_order_item_station();

-- Backfill items that are still open
update public.order_items oi
set station = c.station
from public.menu_items m
join public.menu_categories c on c.id = m.category_id
where m.id = oi.menu_item_id
  and oi.order_id in (select id from public.orders where status in ('new', 'preparing', 'ready'));

-- A station marks its items of one order ready
create or replace function public.mark_station_ready(p_order_id uuid, p_station text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_active boolean;
  v_status text;
begin
  select role, is_active into v_role, v_active from profiles where id = auth.uid();
  if v_role is null or not v_active or v_role not in ('kitchen', 'owner', 'manager') then
    raise exception 'Not allowed';
  end if;
  if p_station not in ('kitchen', 'barista') then raise exception 'Unknown station'; end if;

  select status into v_status from orders where id = p_order_id for update;
  if v_status is null then raise exception 'Order not found'; end if;
  if v_status not in ('new', 'preparing') then return v_status; end if;

  update order_items
  set ready_at = now()
  where order_id = p_order_id and station = p_station and voided_at is null and ready_at is null;

  if v_status = 'new' then
    update orders set status = 'preparing' where id = p_order_id;
    v_status := 'preparing';
  end if;

  if not exists (
    select 1 from order_items
    where order_id = p_order_id and voided_at is null and ready_at is null
  ) then
    update orders set status = 'ready' where id = p_order_id;
    v_status := 'ready';
  end if;

  return v_status;
end;
$$;

revoke execute on function public.mark_station_ready(uuid, text) from public, anon;
grant execute on function public.mark_station_ready(uuid, text) to authenticated;

-- When the whole order is marked ready, all its items are ready too
create or replace function public.stamp_items_ready_with_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'ready' and old.status is distinct from 'ready' then
    update order_items set ready_at = now()
    where order_id = new.id and voided_at is null and ready_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_items_ready on public.orders;
create trigger trg_orders_items_ready
  after update of status on public.orders
  for each row execute function public.stamp_items_ready_with_order();
