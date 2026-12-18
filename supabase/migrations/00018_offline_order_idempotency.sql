-- ==============================================================================
-- Migration 00018: Release 5 Feature 14 — Offline Orders (safe retries)
-- ==============================================================================
-- Orders taken while offline are queued on the device and sent when the
-- connection is back. Each queued order carries a client_ref (UUID made on
-- the device), so sending the same order twice never creates a duplicate.
-- ==============================================================================

alter table public.orders
  add column if not exists client_ref uuid;

create unique index if not exists idx_orders_client_ref on public.orders (client_ref) where client_ref is not null;

create or replace function public.create_order_once(
  p_client_ref uuid,
  p_table_id uuid,
  p_note text,
  p_items jsonb,
  p_order_type text default 'dine_in',
  p_customer_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if p_client_ref is null then raise exception 'client_ref is required'; end if;

  -- Already received this order? Return it instead of creating another.
  select id into v_id from orders where client_ref = p_client_ref;
  if v_id is not null then
    return v_id;
  end if;

  v_id := public.create_order(p_table_id, p_note, p_items, p_order_type, p_customer_name);
  update orders set client_ref = p_client_ref where id = v_id;
  return v_id;
end;
$$;

revoke execute on function public.create_order_once(uuid, uuid, text, jsonb, text, text) from public, anon;
grant execute on function public.create_order_once(uuid, uuid, text, jsonb, text, text) to authenticated;
