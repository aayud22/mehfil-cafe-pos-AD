-- ==============================================================================
-- Migration 00016: Release 5 Feature 12 — Customers & Loyalty Points
-- ==============================================================================
-- * customers: name + phone (unique, 10 digits), points balance, visits, spend
-- * loyalty_transactions: every earn / redeem / manual adjustment
-- * app_settings: loyalty on/off, points per Rs 100, value of one point,
--   minimum points to redeem, max % of a bill that points can pay
-- * pay_table gains p_customer_id and p_redeem_points. Redeemed points are
--   applied as a flat discount (so GST is charged on the reduced amount) and
--   cannot be combined with another discount. Points are earned on the bill
--   amount after discount, before GST.
-- ==============================================================================

-- 1. Settings
alter table public.app_settings
  add column if not exists loyalty_enabled boolean not null default true,
  add column if not exists loyalty_points_per_100 numeric(6,2) not null default 5
    check (loyalty_points_per_100 between 0 and 100),
  add column if not exists loyalty_point_value numeric(6,2) not null default 1
    check (loyalty_point_value between 0 and 100),
  add column if not exists loyalty_min_redeem_points int not null default 50
    check (loyalty_min_redeem_points >= 0),
  add column if not exists loyalty_max_redeem_percent numeric(5,2) not null default 50
    check (loyalty_max_redeem_percent between 0 and 100);

-- 2. Customers
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 60),
  phone text not null unique check (phone ~ '^[0-9]{10}$'),
  notes text check (notes is null or length(notes) <= 200),
  points int not null default 0 check (points >= 0),
  visits int not null default 0,
  total_spent numeric(12,2) not null default 0,
  last_visit_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_customers_name on public.customers (lower(name));

-- 3. Loyalty ledger
create table if not exists public.loyalty_transactions (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references public.customers(id) on delete cascade,
  bill_id uuid references public.bills(id) on delete set null,
  type text not null check (type in ('earn', 'redeem', 'adjust')),
  points int not null,
  note text,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_loyalty_tx_customer on public.loyalty_transactions (customer_id, created_at desc);

-- 4. Bills link to customer
alter table public.bills
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists points_earned int not null default 0,
  add column if not exists points_redeemed int not null default 0;
create index if not exists idx_bills_customer on public.bills (customer_id);

-- 5. RLS: billing staff can read customers; owner/manager can edit. Writes
--    from the cashier go through security-definer functions.
alter table public.customers enable row level security;
alter table public.loyalty_transactions enable row level security;

drop policy if exists "Customers readable by billing staff" on public.customers;
create policy "Customers readable by billing staff" on public.customers
  for select to authenticated
  using (public.current_user_role() in ('owner', 'manager', 'cashier'));

drop policy if exists "Customers editable by owner and manager" on public.customers;
create policy "Customers editable by owner and manager" on public.customers
  for update to authenticated
  using (public.current_user_role() in ('owner', 'manager'))
  with check (public.current_user_role() in ('owner', 'manager'));

drop policy if exists "Loyalty ledger readable by billing staff" on public.loyalty_transactions;
create policy "Loyalty ledger readable by billing staff" on public.loyalty_transactions
  for select to authenticated
  using (public.current_user_role() in ('owner', 'manager', 'cashier'));

-- 6. Find a customer by phone, or create one when a name is given
create or replace function public.upsert_customer(p_phone text, p_name text default null)
returns public.customers
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_active boolean;
  v_phone text;
  v_row public.customers%rowtype;
begin
  select role, is_active into v_role, v_active from profiles where id = auth.uid();
  if v_role is null or not v_active or v_role not in ('owner', 'manager', 'cashier') then
    raise exception 'Not allowed';
  end if;

  v_phone := right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 10);
  if length(v_phone) <> 10 then raise exception 'Enter a 10 digit phone number'; end if;

  select * into v_row from customers where phone = v_phone;
  if v_row.id is not null then
    return v_row;
  end if;

  if coalesce(trim(p_name), '') = '' then
    return null; -- not found, and no name to create one
  end if;

  insert into customers (name, phone, created_by)
  values (trim(p_name), v_phone, auth.uid())
  on conflict (phone) do update set updated_at = now()
  returning * into v_row;
  return v_row;
end;
$$;

-- 7. Manual points adjustment (owner/manager)
create or replace function public.adjust_customer_points(p_customer_id uuid, p_points int, p_note text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
begin
  select role into v_role from profiles where id = auth.uid();
  if v_role is null or v_role not in ('owner', 'manager') then raise exception 'Access denied'; end if;
  if p_points is null or p_points = 0 then raise exception 'Points must not be 0'; end if;
  if coalesce(trim(p_note), '') = '' then raise exception 'A reason is required'; end if;

  update customers set points = points + p_points, updated_at = now() where id = p_customer_id;
  if not found then raise exception 'Customer not found'; end if;

  insert into loyalty_transactions (customer_id, type, points, note, created_by)
  values (p_customer_id, 'adjust', p_points, trim(p_note), auth.uid());
end;
$$;

-- 8. pay_table with customer + points
drop function if exists public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text);

create or replace function public.pay_table(
  p_table_id uuid,
  p_payments jsonb,
  p_order_id uuid default null,
  p_item_ids uuid[] default null,
  p_discount_type text default 'none',
  p_discount_value numeric default 0,
  p_discount_reason text default null,
  p_customer_id uuid default null,
  p_redeem_points int default 0
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_active boolean;
  s public.app_settings%rowtype;
  v_sub numeric(10,2);
  v_count int;
  v_pct numeric;
  v_max numeric;
  c record;
  v_bill uuid;
  v_line jsonb;
  v_amt numeric(10,2);
  v_paid numeric(10,2) := 0;
  v_order_type text := 'dine_in';
  v_cust public.customers%rowtype;
  v_redeem int := coalesce(p_redeem_points, 0);
  v_redeem_value numeric(10,2) := 0;
  v_earned int := 0;
begin
  select role, is_active into v_role, v_active from public.profiles where id = auth.uid();
  if v_role is null or not v_active or v_role not in ('owner', 'manager', 'cashier') then
    raise exception 'Not allowed';
  end if;
  if p_table_id is null and p_order_id is null then raise exception 'Table or order required'; end if;
  if jsonb_typeof(coalesce(p_payments, '[]'::jsonb)) <> 'array' then raise exception 'Invalid payments'; end if;

  if p_order_id is not null then
    select order_type into v_order_type from public.orders where id = p_order_id;
    v_order_type := coalesce(v_order_type, 'dine_in');
  end if;

  if p_item_ids is null and exists (
    select 1 from public.orders o
    where o.status in ('new', 'preparing', 'ready')
      and ((p_order_id is not null and o.id = p_order_id) or (p_order_id is null and o.table_id = p_table_id))
  ) then
    raise exception 'Some orders are still being prepared';
  end if;

  select coalesce(sum(x.quantity * x.unit_price), 0), count(*) into v_sub, v_count
  from (
    select oi.quantity, oi.unit_price
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
    where o.status = 'served' and oi.voided_at is null and oi.bill_id is null
      and ((p_order_id is not null and o.id = p_order_id) or (p_order_id is null and o.table_id = p_table_id))
      and (p_item_ids is null or oi.id = any(p_item_ids))
    for update of oi
  ) x;

  if v_count = 0 then raise exception 'Nothing to bill'; end if;
  if p_item_ids is not null and v_count <> cardinality(p_item_ids) then
    raise exception 'Some selected items cannot be billed';
  end if;

  select * into s from public.app_settings where id = 1;

  -- Loyalty: customer and points redemption
  if p_customer_id is not null then
    select * into v_cust from public.customers where id = p_customer_id for update;
    if v_cust.id is null then raise exception 'Customer not found'; end if;
  end if;

  if v_redeem < 0 then raise exception 'Invalid points'; end if;
  if v_redeem > 0 then
    if v_cust.id is null then raise exception 'Select a customer to redeem points'; end if;
    if not s.loyalty_enabled then raise exception 'Loyalty program is turned off'; end if;
    if p_discount_type <> 'none' then raise exception 'Points cannot be combined with another discount'; end if;
    if v_redeem > v_cust.points then raise exception 'Customer does not have enough points'; end if;
    if v_redeem < s.loyalty_min_redeem_points then raise exception 'Below the minimum points to redeem'; end if;
    v_redeem_value := round(v_redeem * s.loyalty_point_value, 2);
    if v_redeem_value > round(v_sub * s.loyalty_max_redeem_percent / 100, 2) then
      raise exception 'Points value is above the redeem limit for this bill';
    end if;
    p_discount_type := 'flat';
    p_discount_value := v_redeem_value;
    p_discount_reason := 'Loyalty: ' || v_redeem || ' points';
  end if;

  if p_discount_type <> 'none' and v_redeem = 0 then
    if coalesce(trim(p_discount_reason), '') = '' then raise exception 'A reason is required for a discount'; end if;
    v_pct := case
      when p_discount_type = 'percent' then p_discount_value
      when v_sub > 0 then p_discount_value * 100 / v_sub
      else 0 end;
    v_max := case v_role
      when 'owner' then 100
      when 'manager' then s.manager_max_discount_percent
      else s.cashier_max_discount_percent end;
    if v_pct > v_max then raise exception 'This discount is above your limit'; end if;
  end if;

  select * into c from public.compute_bill(v_sub, p_discount_type, p_discount_value);

  for v_line in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    if coalesce(v_line->>'mode', '') not in ('cash', 'upi', 'card') then raise exception 'Invalid payment mode'; end if;
    v_amt := (v_line->>'amount')::numeric;
    if v_amt is null or v_amt <= 0 then raise exception 'Invalid payment amount'; end if;
    v_paid := v_paid + v_amt;
  end loop;
  if abs(v_paid - c.total) > 0.009 then raise exception 'Payments must add up to the bill total'; end if;

  if v_cust.id is not null and s.loyalty_enabled then
    v_earned := floor((v_sub - c.discount_amount) * s.loyalty_points_per_100 / 100);
  end if;

  insert into public.bills (
    table_id, order_type, subtotal, discount_type, discount_value, discount_amount, discount_reason,
    tax_rate, tax_amount, round_off, total, created_by,
    customer_id, points_earned, points_redeemed
  )
  values (
    p_table_id, v_order_type, v_sub, p_discount_type, p_discount_value, c.discount_amount, nullif(trim(p_discount_reason), ''),
    c.tax_rate, c.tax_amount, c.round_off, c.total, auth.uid(),
    v_cust.id, v_earned, v_redeem
  )
  returning id into v_bill;

  if v_cust.id is not null then
    update public.customers
    set points = points - v_redeem + v_earned,
        visits = visits + 1,
        total_spent = total_spent + c.total,
        last_visit_at = now(),
        updated_at = now()
    where id = v_cust.id;

    if v_redeem > 0 then
      insert into public.loyalty_transactions (customer_id, bill_id, type, points, created_by)
      values (v_cust.id, v_bill, 'redeem', -v_redeem, auth.uid());
    end if;
    if v_earned > 0 then
      insert into public.loyalty_transactions (customer_id, bill_id, type, points, created_by)
      values (v_cust.id, v_bill, 'earn', v_earned, auth.uid());
    end if;
  end if;

  update public.order_items oi set bill_id = v_bill
  from public.orders o
  where o.id = oi.order_id and o.status = 'served' and oi.voided_at is null and oi.bill_id is null
    and ((p_order_id is not null and o.id = p_order_id) or (p_order_id is null and o.table_id = p_table_id))
    and (p_item_ids is null or oi.id = any(p_item_ids));

  for v_line in select * from jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) loop
    insert into public.payments (bill_id, receipt_id, order_id, mode, amount, received_by)
    values (v_bill, v_bill, null, v_line->>'mode', (v_line->>'amount')::numeric, auth.uid());
  end loop;

  update public.orders o set status = 'billed'
  where o.status = 'served'
    and ((p_order_id is not null and o.id = p_order_id) or (p_order_id is null and o.table_id = p_table_id))
    and not exists (
      select 1 from public.order_items oi
      where oi.order_id = o.id and oi.voided_at is null and oi.bill_id is null
    );

  if p_table_id is not null and not exists (
    select 1 from public.orders where table_id = p_table_id and status in ('new', 'preparing', 'ready', 'served')
  ) then
    update public.cafe_tables set status = 'free', bill_requested_at = null where id = p_table_id;
  end if;

  return v_bill;
end;
$$;

revoke execute on function public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text, uuid, int) from public, anon;
grant execute on function public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text, uuid, int) to authenticated;
revoke execute on function public.upsert_customer(text, text) from public, anon;
grant execute on function public.upsert_customer(text, text) to authenticated;
revoke execute on function public.adjust_customer_points(uuid, int, text) from public, anon;
grant execute on function public.adjust_customer_points(uuid, int, text) to authenticated;
