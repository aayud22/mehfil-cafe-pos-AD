-- ==============================================================================
-- Migration 00021: Order Hold
-- ==============================================================================
-- A new order can be put on hold. The kitchen does not see it and cannot start
-- it until a waiter, cashier, manager or owner sends it to the kitchen.
-- ==============================================================================

alter table public.orders
  add column if not exists held_at timestamptz,
  add column if not exists held_by uuid references public.profiles(id) on delete set null;

-- Hold or release an order. Only orders that the kitchen has not started can be held.
create or replace function public.set_order_hold(p_order_id uuid, p_hold boolean)
returns void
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
  if v_role is null or not v_active or v_role not in ('waiter', 'cashier', 'manager', 'owner') then
    raise exception 'Not allowed';
  end if;

  select status into v_status from orders where id = p_order_id for update;
  if v_status is null then raise exception 'Order not found'; end if;

  if p_hold then
    if v_status <> 'new' then
      raise exception 'Only a new order can be put on hold';
    end if;
    update orders set held_at = now(), held_by = auth.uid() where id = p_order_id;
  else
    update orders set held_at = null, held_by = null where id = p_order_id;
  end if;
end;
$$;

revoke execute on function public.set_order_hold(uuid, boolean) from public, anon;
grant execute on function public.set_order_hold(uuid, boolean) to authenticated;

-- The kitchen cannot start a held order
create or replace function public.block_held_order_progress()
returns trigger
language plpgsql
as $$
begin
  if new.held_at is not null and new.status in ('preparing', 'ready', 'served') and old.status = 'new' then
    raise exception 'This order is on hold. Send it to the kitchen first.';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_block_held_order_progress on public.orders;
create trigger trg_block_held_order_progress
  before update of status on public.orders
  for each row execute function public.block_held_order_progress();
