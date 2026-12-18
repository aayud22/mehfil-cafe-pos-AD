-- ==============================================================================
-- Migration 00022: Merge Two Tables' Bills
-- ==============================================================================
-- Moves every open order of one table onto another table that already has open
-- orders, so both are paid as one bill. The first table becomes free.
-- ==============================================================================

create or replace function public.merge_tables(p_from uuid, p_into uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_active boolean;
  v_first uuid;
  v_second uuid;
  v_source_orders int;
  v_dest_orders int;
  v_requested timestamptz;
begin
  select role, is_active into v_role, v_active from public.profiles where id = auth.uid();
  if v_role is null or not v_active or v_role not in ('owner', 'manager', 'waiter', 'cashier') then
    raise exception 'Not allowed';
  end if;

  if p_from is null or p_into is null then
    raise exception 'Both tables are required';
  end if;
  if p_from = p_into then
    raise exception 'Pick two different tables to merge';
  end if;

  -- Lock both rows in id order to avoid deadlocks
  if p_from < p_into then v_first := p_from; v_second := p_into;
  else v_first := p_into; v_second := p_from; end if;
  perform 1 from public.cafe_tables where id = v_first for update;
  perform 1 from public.cafe_tables where id = v_second for update;

  if (select count(*) from public.cafe_tables where id in (p_from, p_into)) <> 2 then
    raise exception 'Table not found';
  end if;

  select count(*) into v_source_orders from public.orders
  where table_id = p_from and status in ('new', 'preparing', 'ready', 'served');
  if v_source_orders = 0 then
    raise exception 'This table has no open orders to merge';
  end if;

  select count(*) into v_dest_orders from public.orders
  where table_id = p_into and status in ('new', 'preparing', 'ready', 'served');
  if v_dest_orders = 0 then
    raise exception 'The other table has no open orders. Use Move table instead.';
  end if;

  select max(bill_requested_at) into v_requested
  from public.cafe_tables where id in (p_from, p_into);

  update public.orders
  set table_id = p_into, updated_at = now()
  where table_id = p_from and status in ('new', 'preparing', 'ready', 'served');

  update public.cafe_tables
  set status = 'occupied', bill_requested_at = v_requested
  where id = p_into;

  update public.cafe_tables
  set status = 'free', bill_requested_at = null
  where id = p_from;

  return v_source_orders;
end;
$$;

revoke execute on function public.merge_tables(uuid, uuid) from public, anon;
grant execute on function public.merge_tables(uuid, uuid) to authenticated;
