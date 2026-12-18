-- ==============================================================================
-- Migration 00013: Release 5 Feature 8 — Recipes & Automatic Stock Deduction
-- ==============================================================================
-- A menu item can have a recipe: a list of inventory items and how much of each
-- one serving uses (e.g. 1 Cappuccino = 0.2 L milk + 0.018 kg coffee beans).
--
-- * When an order item is created, stock is deducted for every recipe line
--   (quantity x recipe amount) and an inventory_logs 'usage' row is written.
-- * When an item is voided, or an order is cancelled, while the order is still
--   'new' (kitchen has not started), the exact amounts that were deducted are
--   returned to stock. Once the kitchen has started, ingredients count as used.
-- * Orders are never blocked by low stock; stock is floored at 0.
-- ==============================================================================

-- 1. Allow fractional stock (grams / ml expressed in kg / L)
alter table public.inventory_items
  alter column current_stock type numeric(12, 3),
  alter column min_threshold type numeric(12, 3);

alter table public.inventory_logs
  alter column quantity type numeric(12, 3);

-- 2. Link stock movements to the order that caused them
alter table public.inventory_logs
  add column if not exists order_id uuid references public.orders(id) on delete set null,
  add column if not exists order_item_id uuid references public.order_items(id) on delete set null;

create index if not exists idx_inventory_logs_order_item on public.inventory_logs(order_item_id);
create index if not exists idx_inventory_logs_created_at on public.inventory_logs(created_at desc);

-- 3. Recipes
create table if not exists public.menu_item_recipes (
  menu_item_id uuid not null references public.menu_items(id) on delete cascade,
  inventory_item_id uuid not null references public.inventory_items(id) on delete cascade,
  quantity numeric(12, 3) not null check (quantity > 0),
  primary key (menu_item_id, inventory_item_id)
);

create index if not exists idx_menu_item_recipes_inventory on public.menu_item_recipes(inventory_item_id);

alter table public.menu_item_recipes enable row level security;

drop policy if exists "Recipes manageable by owner and manager" on public.menu_item_recipes;
create policy "Recipes manageable by owner and manager"
  on public.menu_item_recipes for all
  to authenticated
  using (public.current_user_role() in ('owner', 'manager'))
  with check (public.current_user_role() in ('owner', 'manager'));

-- 4. Replace a menu item's whole recipe atomically
create or replace function public.set_menu_item_recipe(
  p_menu_item_id uuid,
  p_lines jsonb -- [{ "inventory_item_id": uuid, "quantity": number }]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_line jsonb;
  v_qty numeric;
begin
  select role into v_role from profiles where id = auth.uid();
  if v_role is null or v_role not in ('owner', 'manager') then
    raise exception 'Access denied';
  end if;

  if not exists (select 1 from menu_items where id = p_menu_item_id) then
    raise exception 'Menu item not found';
  end if;

  if jsonb_typeof(coalesce(p_lines, '[]'::jsonb)) <> 'array' then
    raise exception 'Recipe must be a list';
  end if;

  delete from menu_item_recipes where menu_item_id = p_menu_item_id;

  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb))
  loop
    v_qty := (v_line->>'quantity')::numeric;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Each ingredient needs a quantity greater than 0';
    end if;

    insert into menu_item_recipes (menu_item_id, inventory_item_id, quantity)
    values (p_menu_item_id, (v_line->>'inventory_item_id')::uuid, v_qty)
    on conflict (menu_item_id, inventory_item_id)
    do update set quantity = excluded.quantity;
  end loop;
end;
$$;

-- 5. Deduct stock when an order item is created
create or replace function public.deduct_stock_for_order_item()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_used numeric;
  v_item_name text;
begin
  select name into v_item_name from menu_items where id = new.menu_item_id;

  for r in
    select inventory_item_id, quantity
    from menu_item_recipes
    where menu_item_id = new.menu_item_id
  loop
    v_used := r.quantity * new.quantity;

    update inventory_items
    set current_stock = greatest(0, current_stock - v_used),
        updated_at = now()
    where id = r.inventory_item_id;

    insert into inventory_logs (item_id, type, quantity, notes, created_by, order_id, order_item_id)
    values (
      r.inventory_item_id, 'usage', v_used,
      'Auto: ' || new.quantity || ' x ' || coalesce(v_item_name, 'item'),
      auth.uid(), new.order_id, new.id
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_order_items_deduct_stock on public.order_items;
create trigger trg_order_items_deduct_stock
  after insert on public.order_items
  for each row execute function public.deduct_stock_for_order_item();

-- 6. Helper: give back exactly what one order item took (only once)
create or replace function public.restore_stock_for_order_item(p_order_item_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
begin
  -- Already restored? Do nothing.
  if exists (
    select 1 from inventory_logs
    where order_item_id = p_order_item_id and type = 'adjustment'
  ) then
    return;
  end if;

  for r in
    select item_id, order_id, sum(quantity) as qty
    from inventory_logs
    where order_item_id = p_order_item_id and type = 'usage'
    group by item_id, order_id
  loop
    update inventory_items
    set current_stock = current_stock + r.qty,
        updated_at = now()
    where id = r.item_id;

    insert into inventory_logs (item_id, type, quantity, notes, created_by, order_id, order_item_id)
    values (r.item_id, 'adjustment', r.qty, p_reason, auth.uid(), r.order_id, p_order_item_id);
  end loop;
end;
$$;

revoke all on function public.restore_stock_for_order_item(uuid, text) from public, anon, authenticated;

-- 7. Item voided while the order is still 'new' -> return stock
create or replace function public.restore_stock_on_item_void()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text;
begin
  if old.voided_at is null and new.voided_at is not null then
    select status into v_status from orders where id = new.order_id;
    if v_status = 'new' then
      perform restore_stock_for_order_item(new.id, 'Auto: returned (item removed before cooking)');
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_order_items_restore_stock on public.order_items;
create trigger trg_order_items_restore_stock
  after update of voided_at on public.order_items
  for each row execute function public.restore_stock_on_item_void();

-- 8. Order cancelled while still 'new' -> return stock for its live items
create or replace function public.restore_stock_on_order_cancel()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item uuid;
begin
  if new.status = 'cancelled' and old.status = 'new' then
    for v_item in
      select id from order_items where order_id = new.id and voided_at is null
    loop
      perform restore_stock_for_order_item(v_item, 'Auto: returned (order cancelled before cooking)');
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_orders_restore_stock on public.orders;
create trigger trg_orders_restore_stock
  after update of status on public.orders
  for each row execute function public.restore_stock_on_order_cancel();
