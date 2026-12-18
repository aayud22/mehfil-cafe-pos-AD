-- ==============================================================================
-- Migration 00027: Buy N Get 1 Free (Stamp Cards) and Cashback
-- ==============================================================================
-- Needs migration 00023 (coupons) first.
-- 1. Stamp cards: for example "Coffee Card": every coffee bought gives a stamp;
--    with 5 stamps the customer gets one coffee free (the costliest one on the
--    bill, up to an optional limit).
-- 2. Cashback: a percent of each bill is saved in the customer's wallet and can
--    be used as a discount on a later bill.
-- Only one discount per bill: manual, coupon, points, cashback or free item.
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

-- 1. Stamp cards ---------------------------------------------------------------
create table if not exists public.stamp_cards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 40),
  category_ids uuid[] not null check (cardinality(category_ids) > 0),
  stamps_needed int not null default 5 check (stamps_needed between 2 and 20),
  max_reward_value numeric(10,2) check (max_reward_value is null or max_reward_value > 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.customer_stamps (
  customer_id uuid not null references public.customers(id) on delete cascade,
  card_id uuid not null references public.stamp_cards(id) on delete cascade,
  stamps int not null default 0 check (stamps >= 0),
  updated_at timestamptz not null default now(),
  primary key (customer_id, card_id)
);

alter table public.stamp_cards enable row level security;
alter table public.customer_stamps enable row level security;

drop policy if exists "Stamp cards readable by billing staff" on public.stamp_cards;
create policy "Stamp cards readable by billing staff" on public.stamp_cards
  for select to authenticated
  using (public.current_user_role() in ('owner', 'manager', 'cashier'));

drop policy if exists "Stamp cards managed by owner and manager" on public.stamp_cards;
create policy "Stamp cards managed by owner and manager" on public.stamp_cards
  for all to authenticated
  using (public.current_user_role() in ('owner', 'manager'))
  with check (public.current_user_role() in ('owner', 'manager'));

drop policy if exists "Customer stamps readable by billing staff" on public.customer_stamps;
create policy "Customer stamps readable by billing staff" on public.customer_stamps
  for select to authenticated
  using (public.current_user_role() in ('owner', 'manager', 'cashier'));

-- Value of the free item: the costliest qualifying item on the bill, up to the limit
create or replace function public.stamp_reward_value(
  p_card_id uuid,
  p_table_id uuid,
  p_order_id uuid default null,
  p_item_ids uuid[] default null
)
returns numeric
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_card public.stamp_cards%rowtype;
  v_best numeric(10,2);
begin
  if not public.has_active_role(array['owner', 'manager', 'cashier']) then raise exception 'Not allowed'; end if;
  select * into v_card from stamp_cards where id = p_card_id;
  if v_card.id is null then return 0; end if;

  select max(oi.unit_price) into v_best
  from order_items oi
  join orders o on o.id = oi.order_id
  join menu_items m on m.id = oi.menu_item_id
  where o.status = 'served' and oi.voided_at is null and oi.bill_id is null
    and ((p_order_id is not null and o.id = p_order_id) or (p_order_id is null and o.table_id = p_table_id))
    and (p_item_ids is null or oi.id = any(p_item_ids))
    and m.category_id = any(v_card.category_ids);

  v_best := coalesce(v_best, 0);
  if v_card.max_reward_value is not null then v_best := least(v_best, v_card.max_reward_value); end if;
  return v_best;
end;
$$;

revoke execute on function public.stamp_reward_value(uuid, uuid, uuid, uuid[]) from public, anon;
grant execute on function public.stamp_reward_value(uuid, uuid, uuid, uuid[]) to authenticated;

-- 2. Cashback ------------------------------------------------------------------
alter table public.app_settings
  add column if not exists cashback_percent numeric(5,2) not null default 0
    check (cashback_percent >= 0 and cashback_percent <= 50),
  add column if not exists cashback_min_bill numeric(10,2) not null default 0
    check (cashback_min_bill >= 0);

alter table public.customers
  add column if not exists cashback_balance numeric(10,2) not null default 0 check (cashback_balance >= 0);

alter table public.bills
  add column if not exists cashback_used numeric(10,2) not null default 0,
  add column if not exists cashback_earned numeric(10,2) not null default 0,
  add column if not exists stamp_card_id uuid references public.stamp_cards(id) on delete set null;

-- Owner or manager sets cashback
create or replace function public.set_cashback_settings(p_percent numeric, p_min_bill numeric)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_active_role(array['owner', 'manager']) then raise exception 'Not allowed'; end if;
  update app_settings set cashback_percent = p_percent, cashback_min_bill = p_min_bill where id = 1;
end;
$$;

revoke execute on function public.set_cashback_settings(numeric, numeric) from public, anon;
grant execute on function public.set_cashback_settings(numeric, numeric) to authenticated;

-- 3. pay_table with cashback and stamp card ------------------------------------
drop function if exists public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text, uuid, int, text);

create or replace function public.pay_table(
  p_table_id uuid,
  p_payments jsonb,
  p_order_id uuid default null,
  p_item_ids uuid[] default null,
  p_discount_type text default 'none',
  p_discount_value numeric default 0,
  p_discount_reason text default null,
  p_customer_id uuid default null,
  p_redeem_points int default 0,
  p_coupon_code text default null,
  p_use_cashback numeric default 0,
  p_stamp_card_id uuid default null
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
  v_coupon public.coupons%rowtype;
  v_coupon_amt numeric(10,2) := 0;
  v_cashback_used numeric(10,2) := round(coalesce(p_use_cashback, 0), 2);
  v_cashback_earned numeric(10,2) := 0;
  v_card public.stamp_cards%rowtype;
  v_have_stamps int;
  v_reward numeric(10,2) := 0;
  v_card_row record;
  v_qty int;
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

  -- Coupon: replaces any manual discount and cannot be combined with points
  if nullif(trim(coalesce(p_coupon_code, '')), '') is not null then
    if v_redeem > 0 then raise exception 'A coupon cannot be combined with points'; end if;
    if p_discount_type <> 'none' then raise exception 'A coupon cannot be combined with another discount'; end if;
    select * into v_coupon from public.coupons where code = upper(trim(p_coupon_code)) for update;
    v_coupon_amt := public.coupon_discount(v_coupon, v_sub);
    p_discount_type := 'flat';
    p_discount_value := v_coupon_amt;
    p_discount_reason := 'Coupon ' || v_coupon.code;
  end if;

  -- Cashback wallet: use saved cashback as the bill's discount
  if v_cashback_used < 0 then raise exception 'Invalid cashback amount'; end if;
  if v_cashback_used > 0 then
    if v_cust.id is null then raise exception 'Select a customer to use cashback'; end if;
    if v_redeem > 0 or v_coupon.id is not null or p_discount_type <> 'none' or p_stamp_card_id is not null then
      raise exception 'Cashback cannot be combined with another discount';
    end if;
    if v_cashback_used > v_cust.cashback_balance then raise exception 'Customer does not have that much cashback'; end if;
    if v_cashback_used > v_sub then raise exception 'Cashback is more than the bill'; end if;
    p_discount_type := 'flat';
    p_discount_value := v_cashback_used;
    p_discount_reason := 'Cashback used';
  end if;

  -- Stamp card: one free item (Buy N Get 1 Free)
  if p_stamp_card_id is not null then
    if v_cust.id is null then raise exception 'Select a customer to use a free item'; end if;
    if v_redeem > 0 or v_coupon.id is not null or v_cashback_used > 0 or p_discount_type <> 'none' then
      raise exception 'A free item cannot be combined with another discount';
    end if;
    select * into v_card from public.stamp_cards where id = p_stamp_card_id and is_active;
    if v_card.id is null then raise exception 'This stamp card is not active'; end if;
    select stamps into v_have_stamps from public.customer_stamps
    where customer_id = v_cust.id and card_id = v_card.id for update;
    if coalesce(v_have_stamps, 0) < v_card.stamps_needed then
      raise exception 'Customer needs % stamps for a free item', v_card.stamps_needed;
    end if;
    v_reward := public.stamp_reward_value(v_card.id, p_table_id, p_order_id, p_item_ids);
    if v_reward <= 0 then raise exception 'No item from this stamp card is on the bill'; end if;
    p_discount_type := 'flat';
    p_discount_value := v_reward;
    p_discount_reason := 'Free item: ' || v_card.name;
  end if;

  if p_discount_type <> 'none' and v_redeem = 0 and v_coupon.id is null
     and v_cashback_used = 0 and v_card.id is null then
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
    customer_id, points_earned, points_redeemed, coupon_code,
    cashback_used, stamp_card_id
  )
  values (
    p_table_id, v_order_type, v_sub, p_discount_type, p_discount_value, c.discount_amount, nullif(trim(p_discount_reason), ''),
    c.tax_rate, c.tax_amount, c.round_off, c.total, auth.uid(),
    v_cust.id, v_earned, v_redeem, v_coupon.code,
    v_cashback_used, v_card.id
  )
  returning id into v_bill;

  if v_coupon.id is not null then
    update public.coupons set used_count = used_count + 1 where id = v_coupon.id;
  end if;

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

  -- Cashback earned on what the customer paid for items, and stamps for each card
  if v_cust.id is not null then
    if coalesce(s.cashback_percent, 0) > 0 and (v_sub - c.discount_amount) >= coalesce(s.cashback_min_bill, 0) then
      v_cashback_earned := round((v_sub - c.discount_amount) * s.cashback_percent / 100, 2);
    end if;
    if v_cashback_used > 0 or v_cashback_earned > 0 then
      update public.customers
      set cashback_balance = cashback_balance - v_cashback_used + v_cashback_earned
      where id = v_cust.id;
      update public.bills set cashback_earned = v_cashback_earned where id = v_bill;
    end if;

    for v_card_row in select * from public.stamp_cards where is_active loop
      select coalesce(sum(oi.quantity), 0) into v_qty
      from public.order_items oi
      join public.menu_items m on m.id = oi.menu_item_id
      where oi.bill_id = v_bill and m.category_id = any(v_card_row.category_ids);
      -- The free item itself does not earn a stamp
      if v_card.id = v_card_row.id then v_qty := greatest(0, v_qty - 1); end if;
      if v_card.id = v_card_row.id then
        -- Row was locked above and has enough stamps
        update public.customer_stamps
        set stamps = stamps + v_qty - v_card_row.stamps_needed, updated_at = now()
        where customer_id = v_cust.id and card_id = v_card_row.id;
      elsif v_qty > 0 then
        insert into public.customer_stamps (customer_id, card_id, stamps)
        values (v_cust.id, v_card_row.id, v_qty)
        on conflict (customer_id, card_id) do update
        set stamps = public.customer_stamps.stamps + excluded.stamps, updated_at = now();
      end if;
    end loop;
  end if;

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

revoke execute on function public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text, uuid, int, text, numeric, uuid) from public, anon;
grant execute on function public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text, uuid, int, text, numeric, uuid) to authenticated;
