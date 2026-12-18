-- ==============================================================================
-- Migration 00026: Table QR Self-Ordering
-- ==============================================================================
-- Each table gets a secret QR link. A customer scans it, sees the menu and sends
-- an order request. A waiter or cashier accepts it (it then goes to the kitchen
-- like a normal order) or rejects it. Customers never get direct access to the
-- tables: everything goes through the functions below.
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

alter table public.cafe_tables
  add column if not exists qr_token text unique;

update public.cafe_tables
set qr_token = replace(gen_random_uuid()::text, '-', '')
where qr_token is null;

alter table public.cafe_tables
  alter column qr_token set default replace(gen_random_uuid()::text, '-', '');

alter table public.app_settings
  add column if not exists qr_ordering_enabled boolean not null default false;

create table if not exists public.qr_order_requests (
  id uuid primary key default gen_random_uuid(),
  table_id uuid not null references public.cafe_tables(id) on delete cascade,
  items jsonb not null,
  note text,
  customer_name text,
  estimated_total numeric(10,2) not null default 0,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  reject_reason text,
  order_id uuid references public.orders(id) on delete set null,
  handled_by uuid references public.profiles(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_qr_requests_pending on public.qr_order_requests(status, created_at);

alter table public.qr_order_requests enable row level security;

drop policy if exists "QR requests readable by floor staff" on public.qr_order_requests;
create policy "QR requests readable by floor staff" on public.qr_order_requests
  for select to authenticated
  using (public.current_user_role() in ('waiter', 'cashier', 'owner', 'manager'));

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'qr_order_requests'
  ) then
    alter publication supabase_realtime add table public.qr_order_requests;
  end if;
end $$;

-- Find the table for a QR link, or explain why it does not work
create or replace function public.qr_table_for_token(p_token text)
returns public.cafe_tables
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t public.cafe_tables%rowtype;
begin
  if not coalesce((select qr_ordering_enabled from app_settings where id = 1), false) then
    raise exception 'QR ordering is turned off. Please call a waiter.';
  end if;
  select * into t from cafe_tables where qr_token = p_token;
  if t.id is null then raise exception 'This QR code is not valid. Please call a waiter.'; end if;
  return t;
end;
$$;

revoke execute on function public.qr_table_for_token(text) from public, anon, authenticated;

-- Menu for the customer's phone
create or replace function public.get_qr_menu(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t public.cafe_tables%rowtype;
begin
  t := public.qr_table_for_token(p_token);
  return jsonb_build_object(
    'cafe_name', (select cafe_name from app_settings where id = 1),
    'table_label', t.label,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'sort_order', c.sort_order) order by c.sort_order)
      from menu_categories c
      where exists (select 1 from menu_items m where m.category_id = c.id and m.is_available)
    ), '[]'),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', m.id,
        'name', m.name,
        'price', m.price,
        'category_id', m.category_id,
        'is_available', true,
        'modifier_groups', coalesce((
          select jsonb_agg(jsonb_build_object(
            'group_id', g.id,
            'sort_order', mg.sort_order,
            'group', jsonb_build_object(
              'id', g.id, 'name', g.name, 'selection_type', g.selection_type,
              'is_required', g.is_required, 'max_select', g.max_select,
              'options', coalesce((
                select jsonb_agg(jsonb_build_object(
                  'id', o.id, 'group_id', o.group_id, 'name', o.name,
                  'price_delta', o.price_delta, 'is_available', o.is_available, 'sort_order', o.sort_order
                ) order by o.sort_order)
                from modifier_options o where o.group_id = g.id and o.is_available
              ), '[]')
            )
          ) order by mg.sort_order)
          from menu_item_modifier_groups mg join modifier_groups g on g.id = mg.group_id
          where mg.menu_item_id = m.id
        ), '[]')
      ) order by m.name)
      from menu_items m
      where m.is_available
    ), '[]')
  );
end;
$$;

-- Customer sends an order request
create or replace function public.submit_qr_order(
  p_token text,
  p_items jsonb,
  p_note text default null,
  p_customer_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  t public.cafe_tables%rowtype;
  v_line jsonb;
  v_qty int;
  v_price numeric;
  v_extra numeric;
  v_total numeric := 0;
  v_clean jsonb := '[]';
  v_id uuid;
begin
  t := public.qr_table_for_token(p_token);

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty';
  end if;
  if jsonb_array_length(p_items) > 30 then raise exception 'Too many items in one order'; end if;

  if (select count(*) from qr_order_requests where table_id = t.id and status = 'pending') >= 3 then
    raise exception 'Your earlier order is still being confirmed. Please wait a moment.';
  end if;

  for v_line in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_line->>'quantity')::int, 0);
    if v_qty < 1 or v_qty > 20 then raise exception 'Quantity must be between 1 and 20'; end if;

    select price into v_price from menu_items
    where id = (v_line->>'menu_item_id')::uuid and is_available;
    if v_price is null then raise exception 'An item in your cart is not available now'; end if;

    select coalesce(sum(price_delta), 0) into v_extra from modifier_options
    where id in (select (jsonb_array_elements_text(coalesce(v_line->'modifier_option_ids', '[]'))) ::uuid);

    v_total := v_total + (v_price + v_extra) * v_qty;
    v_clean := v_clean || jsonb_build_array(jsonb_build_object(
      'menu_item_id', v_line->>'menu_item_id',
      'quantity', v_qty,
      'note', nullif(left(trim(coalesce(v_line->>'note', '')), 100), ''),
      'modifier_option_ids', coalesce(v_line->'modifier_option_ids', '[]')
    ));
  end loop;

  insert into qr_order_requests (table_id, items, note, customer_name, estimated_total)
  values (
    t.id, v_clean,
    nullif(left(trim(coalesce(p_note, '')), 200), ''),
    nullif(left(trim(coalesce(p_customer_name, '')), 60), ''),
    v_total
  )
  returning id into v_id;
  return v_id;
end;
$$;

-- Customer checks whether the order was accepted
create or replace function public.get_qr_request_status(p_token text, p_request_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  t public.cafe_tables%rowtype;
  r public.qr_order_requests%rowtype;
begin
  t := public.qr_table_for_token(p_token);
  select * into r from qr_order_requests where id = p_request_id and table_id = t.id;
  if r.id is null then raise exception 'Order request not found'; end if;
  return jsonb_build_object('status', r.status, 'reject_reason', r.reject_reason);
end;
$$;

-- Staff accept a request: it becomes a normal order for the kitchen
create or replace function public.accept_qr_request(p_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.qr_order_requests%rowtype;
  v_order uuid;
begin
  if not public.has_active_role(array['waiter', 'cashier', 'owner', 'manager']) then
    raise exception 'Not allowed';
  end if;
  select * into r from qr_order_requests where id = p_request_id for update;
  if r.id is null then raise exception 'Request not found'; end if;
  if r.status <> 'pending' then raise exception 'This request was already handled'; end if;

  v_order := public.create_order(r.table_id, r.note, r.items, 'dine_in', r.customer_name);

  update qr_order_requests
  set status = 'accepted', order_id = v_order, handled_by = auth.uid(), handled_at = now()
  where id = r.id;
  return v_order;
end;
$$;

create or replace function public.reject_qr_request(p_request_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_active_role(array['waiter', 'cashier', 'owner', 'manager']) then
    raise exception 'Not allowed';
  end if;
  update qr_order_requests
  set status = 'rejected',
      reject_reason = coalesce(nullif(left(trim(coalesce(p_reason, '')), 120), ''), 'Please ask a waiter'),
      handled_by = auth.uid(), handled_at = now()
  where id = p_request_id and status = 'pending';
  if not found then raise exception 'This request was already handled'; end if;
end;
$$;

-- Owner or manager turns QR ordering on or off, or makes a new QR for a table
create or replace function public.set_qr_ordering(p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_active_role(array['owner', 'manager']) then raise exception 'Not allowed'; end if;
  update app_settings set qr_ordering_enabled = p_enabled where id = 1;
end;
$$;

create or replace function public.regenerate_table_qr(p_table_id uuid)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '');
begin
  if not public.has_active_role(array['owner', 'manager']) then raise exception 'Not allowed'; end if;
  update cafe_tables set qr_token = v_token where id = p_table_id;
  if not found then raise exception 'Table not found'; end if;
  return v_token;
end;
$$;

revoke execute on function public.get_qr_menu(text) from public;
revoke execute on function public.submit_qr_order(text, jsonb, text, text) from public;
revoke execute on function public.get_qr_request_status(text, uuid) from public;
grant execute on function public.get_qr_menu(text) to anon, authenticated;
grant execute on function public.submit_qr_order(text, jsonb, text, text) to anon, authenticated;
grant execute on function public.get_qr_request_status(text, uuid) to anon, authenticated;

revoke execute on function public.accept_qr_request(uuid) from public, anon;
revoke execute on function public.reject_qr_request(uuid, text) from public, anon;
revoke execute on function public.set_qr_ordering(boolean) from public, anon;
revoke execute on function public.regenerate_table_qr(uuid) from public, anon;
grant execute on function public.accept_qr_request(uuid) to authenticated;
grant execute on function public.reject_qr_request(uuid, text) to authenticated;
grant execute on function public.set_qr_ordering(boolean) to authenticated;
grant execute on function public.regenerate_table_qr(uuid) to authenticated;
