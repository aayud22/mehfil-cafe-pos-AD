-- ==============================================================================
-- Migration 00023: Coupons and Combo Offers
-- ==============================================================================
-- 1. Coupons: a code with a percent or flat discount, a minimum bill, an optional
--    cap, dates and a usage limit. The cashier types the code while billing.
-- 2. Combos: a menu item can be a combo of other menu items (for example
--    Cappuccino + Veg Sandwich for a fixed price). The kitchen sees what is in it,
--    and stock is deducted using the recipes of the items inside.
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

-- 1. Coupons ---------------------------------------------------------------------
create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code = upper(code) and length(code) between 3 and 20),
  description text,
  discount_type text not null check (discount_type in ('percent', 'flat')),
  discount_value numeric(10,2) not null check (discount_value > 0),
  min_bill numeric(10,2) not null default 0 check (min_bill >= 0),
  max_discount numeric(10,2) check (max_discount is null or max_discount > 0),
  valid_from date,
  valid_to date,
  usage_limit int check (usage_limit is null or usage_limit > 0),
  used_count int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (discount_type <> 'percent' or discount_value <= 100),
  check (valid_from is null or valid_to is null or valid_from <= valid_to)
);

alter table public.coupons enable row level security;

drop policy if exists "Coupons readable by billing staff" on public.coupons;
create policy "Coupons readable by billing staff" on public.coupons
  for select to authenticated
  using (public.current_user_role() in ('owner', 'manager', 'cashier'));

drop policy if exists "Coupons managed by owner and manager" on public.coupons;
create policy "Coupons managed by owner and manager" on public.coupons
  for all to authenticated
  using (public.current_user_role() in ('owner', 'manager'))
  with check (public.current_user_role() in ('owner', 'manager'));

alter table public.bills add column if not exists coupon_code text;

-- Discount a coupon gives on a subtotal. Raises a clear error when it cannot be used.
create or replace function public.coupon_discount(c public.coupons, p_subtotal numeric)
returns numeric
language plpgsql
stable
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_amt numeric(10,2);
begin
  if c.id is null then raise exception 'Coupon not found'; end if;
  if not c.is_active then raise exception 'This coupon is turned off'; end if;
  if c.valid_from is not null and v_today < c.valid_from then raise exception 'This coupon is not valid yet'; end if;
  if c.valid_to is not null and v_today > c.valid_to then raise exception 'This coupon has expired'; end if;
  if c.usage_limit is not null and c.used_count >= c.usage_limit then raise exception 'This coupon has been used up'; end if;
  if p_subtotal < c.min_bill then raise exception 'Bill must be at least Rs %', c.min_bill; end if;

  if c.discount_type = 'percent' then
    v_amt := round(p_subtotal * c.discount_value / 100, 2);
  else
    v_amt := c.discount_value;
  end if;
  if c.max_discount is not null then v_amt := least(v_amt, c.max_discount); end if;
  return least(v_amt, p_subtotal);
end;
$$;

-- Preview a coupon for the cashier screen
create or replace function public.check_coupon(p_code text, p_subtotal numeric)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  c public.coupons%rowtype;
begin
  select role into v_role from profiles where id = auth.uid() and is_active;
  if v_role is null or v_role not in ('owner', 'manager', 'cashier') then raise exception 'Not allowed'; end if;
  select * into c from coupons where code = upper(trim(p_code));
  return jsonb_build_object(
    'code', c.code,
    'description', c.description,
    'discount', public.coupon_discount(c, p_subtotal)
  );
end;
$$;

revoke execute on function public.coupon_discount(public.coupons, numeric) from public, anon, authenticated;
revoke execute on function public.check_coupon(text, numeric) from public, anon;
grant execute on function public.check_coupon(text, numeric) to authenticated;

-- 2. Combos ----------------------------------------------------------------------
alter table public.menu_items add column if not exists is_combo boolean not null default false;

create table if not exists public.menu_item_combo_items (
  combo_id uuid not null references public.menu_items(id) on delete cascade,
  item_id uuid not null references public.menu_items(id) on delete restrict,
  quantity int not null default 1 check (quantity > 0),
  primary key (combo_id, item_id),
  check (combo_id <> item_id)
);

alter table public.menu_item_combo_items enable row level security;

drop policy if exists "Combo items readable by staff" on public.menu_item_combo_items;
create policy "Combo items readable by staff" on public.menu_item_combo_items
  for select to authenticated using (true);

drop policy if exists "Combo items managed by owner and manager" on public.menu_item_combo_items;
create policy "Combo items managed by owner and manager" on public.menu_item_combo_items
  for all to authenticated
  using (public.current_user_role() in ('owner', 'manager'))
  with check (public.current_user_role() in ('owner', 'manager'));

-- Replace a combo's contents in one go. An empty list turns the combo off.
create or replace function public.set_combo_items(p_combo_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_line jsonb;
begin
  if not public.has_active_role(array['owner', 'manager']) then raise exception 'Not allowed'; end if;
  if not exists (select 1 from menu_items where id = p_combo_id) then raise exception 'Menu item not found'; end if;

  delete from menu_item_combo_items where combo_id = p_combo_id;
  for v_line in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if (v_line->>'item_id')::uuid = p_combo_id then raise exception 'A combo cannot contain itself'; end if;
    if exists (select 1 from menu_items where id = (v_line->>'item_id')::uuid and is_combo) then
      raise exception 'A combo cannot contain another combo';
    end if;
    insert into menu_item_combo_items (combo_id, item_id, quantity)
    values (p_combo_id, (v_line->>'item_id')::uuid, greatest(1, coalesce((v_line->>'quantity')::int, 1)));
  end loop;

  update menu_items
  set is_combo = exists (select 1 from menu_item_combo_items where combo_id = p_combo_id)
  where id = p_combo_id;
end;
$$;

revoke execute on function public.set_combo_items(uuid, jsonb) from public, anon;
grant execute on function public.set_combo_items(uuid, jsonb) to authenticated;

-- Stock: a combo with its own recipe uses that recipe; otherwise it uses the
-- recipes of the items inside it.
create or replace function public.deduct_stock_for_order_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_item_name text;
begin
  select name into v_item_name from menu_items where id = new.menu_item_id;

  for r in
    select inventory_item_id, sum(qty) as qty
    from (
      select mr.inventory_item_id, mr.quantity as qty
      from menu_item_recipes mr
      where mr.menu_item_id = new.menu_item_id
      union all
      select mr.inventory_item_id, mr.quantity * ci.quantity
      from menu_item_combo_items ci
      join menu_item_recipes mr on mr.menu_item_id = ci.item_id
      where ci.combo_id = new.menu_item_id
        and not exists (select 1 from menu_item_recipes own where own.menu_item_id = new.menu_item_id)
    ) x
    group by inventory_item_id
  loop
    update inventory_items
    set current_stock = greatest(0, current_stock - r.qty * new.quantity),
        updated_at = now()
    where id = r.inventory_item_id;

    insert into inventory_logs (item_id, type, quantity, notes, created_by, order_id, order_item_id)
    values (
      r.inventory_item_id, 'usage', r.qty * new.quantity,
      'Auto: ' || new.quantity || ' x ' || coalesce(v_item_name, 'item'),
      auth.uid(), new.order_id, new.id
    );
  end loop;

  return new;
end;
$$;

-- 3. pay_table with a coupon code -------------------------------------------------
drop function if exists public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text, uuid, int);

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
  p_coupon_code text default null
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

  if p_discount_type <> 'none' and v_redeem = 0 and v_coupon.id is null then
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
    customer_id, points_earned, points_redeemed, coupon_code
  )
  values (
    p_table_id, v_order_type, v_sub, p_discount_type, p_discount_value, c.discount_amount, nullif(trim(p_discount_reason), ''),
    c.tax_rate, c.tax_amount, c.round_off, c.total, auth.uid(),
    v_cust.id, v_earned, v_redeem, v_coupon.code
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

revoke execute on function public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text, uuid, int, text) from public, anon;
grant execute on function public.pay_table(uuid, jsonb, uuid, uuid[], text, numeric, text, uuid, int, text) to authenticated;
