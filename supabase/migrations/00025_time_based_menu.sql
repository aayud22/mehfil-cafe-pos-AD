-- ==============================================================================
-- Migration 00025: Time-Based Menus and Happy Hours
-- ==============================================================================
-- A time slot has a start and end time (India time) and the days it runs.
--   kind 'menu':       its categories can only be ordered inside the slot
--                      (for example a Breakfast category from 7 to 11 AM).
--   kind 'happy_hour': its categories (or the whole menu when none are picked)
--                      get a percent off the item price inside the slot.
-- Prices and timing are enforced on the server when an order item is saved.
-- ==============================================================================

create table if not exists public.menu_time_slots (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 40),
  kind text not null check (kind in ('menu', 'happy_hour')),
  start_time time not null,
  end_time time not null,
  days smallint[] not null default '{0,1,2,3,4,5,6}', -- 0 = Sunday
  category_ids uuid[] not null default '{}',
  discount_percent numeric(5,2) not null default 0 check (discount_percent >= 0 and discount_percent <= 90),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  check (start_time <> end_time),
  check (kind <> 'menu' or cardinality(category_ids) > 0),
  check (kind <> 'happy_hour' or discount_percent > 0)
);

alter table public.menu_time_slots enable row level security;

drop policy if exists "Time slots readable by staff" on public.menu_time_slots;
create policy "Time slots readable by staff" on public.menu_time_slots
  for select to authenticated using (true);

drop policy if exists "Time slots managed by owner and manager" on public.menu_time_slots;
create policy "Time slots managed by owner and manager" on public.menu_time_slots
  for all to authenticated
  using (public.current_user_role() in ('owner', 'manager'))
  with check (public.current_user_role() in ('owner', 'manager'));

-- Is a slot running at a moment? Handles slots that cross midnight.
create or replace function public.time_slot_is_on(s public.menu_time_slots, p_at timestamptz)
returns boolean
language sql
stable
as $$
  with local as (
    select (p_at at time zone 'Asia/Kolkata') as ts
  )
  select s.is_active and case
    when s.start_time < s.end_time then
      extract(dow from l.ts)::smallint = any(s.days)
      and l.ts::time >= s.start_time and l.ts::time < s.end_time
    else
      -- Overnight slot: the part after midnight belongs to the day it started
      (extract(dow from l.ts)::smallint = any(s.days) and l.ts::time >= s.start_time)
      or (extract(dow from (l.ts - interval '1 day'))::smallint = any(s.days) and l.ts::time < s.end_time)
  end
  from local l
$$;

-- What the menu looks like right now: hidden categories, happy hour discounts
create or replace function public.get_menu_rules(p_at timestamptz default now())
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_hidden uuid[];
  v_discounts jsonb;
  v_all_pct numeric;
  v_active jsonb;
begin
  -- A category in any 'menu' slot is hidden unless one of its slots is on now
  select coalesce(array_agg(distinct c), '{}') into v_hidden
  from menu_time_slots s, unnest(s.category_ids) c
  where s.kind = 'menu' and s.is_active
    and not exists (
      select 1 from menu_time_slots s2
      where s2.kind = 'menu' and c = any(s2.category_ids) and public.time_slot_is_on(s2, p_at)
    );

  -- Best happy hour discount per category, and for the whole menu
  select max(discount_percent) into v_all_pct
  from menu_time_slots s
  where s.kind = 'happy_hour' and cardinality(s.category_ids) = 0 and public.time_slot_is_on(s, p_at);

  select coalesce(jsonb_object_agg(c, pct), '{}') into v_discounts
  from (
    select c, max(s.discount_percent) pct
    from menu_time_slots s, unnest(s.category_ids) c
    where s.kind = 'happy_hour' and public.time_slot_is_on(s, p_at)
    group by c
  ) x;

  select coalesce(jsonb_agg(jsonb_build_object('name', name, 'kind', kind, 'end_time', end_time) order by start_time), '[]')
  into v_active
  from menu_time_slots s
  where public.time_slot_is_on(s, p_at);

  return jsonb_build_object(
    'hidden_category_ids', to_jsonb(v_hidden),
    'category_discounts', v_discounts,
    'all_discount', coalesce(v_all_pct, 0),
    'active_slots', v_active
  );
end;
$$;

revoke execute on function public.get_menu_rules(timestamptz) from public, anon;
grant execute on function public.get_menu_rules(timestamptz) to authenticated;

-- Enforce timing and happy hour price when an item is ordered
create or replace function public.apply_menu_time_rules()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat uuid;
  v_price numeric(10,2);
  v_name text;
  v_rules jsonb;
  v_pct numeric := 0;
begin
  if not exists (select 1 from menu_time_slots where is_active) then
    return new;
  end if;

  select category_id, price, name into v_cat, v_price, v_name from menu_items where id = new.menu_item_id;
  v_rules := public.get_menu_rules(now());

  if v_rules->'hidden_category_ids' ? v_cat::text then
    raise exception '% is not served at this time', v_name;
  end if;

  v_pct := greatest(
    coalesce((v_rules->'category_discounts'->>v_cat::text)::numeric, 0),
    coalesce((v_rules->>'all_discount')::numeric, 0)
  );
  if v_pct > 0 then
    -- Discount the item's own price; add-ons keep their price
    new.unit_price := greatest(0, new.unit_price - round(v_price * v_pct / 100, 2));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_order_items_time_rules on public.order_items;
create trigger trg_order_items_time_rules
  before insert on public.order_items
  for each row execute function public.apply_menu_time_rules();
