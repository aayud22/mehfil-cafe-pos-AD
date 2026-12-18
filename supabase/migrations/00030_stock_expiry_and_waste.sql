-- ==============================================================================
-- Migration 00030: Stock expiry tracking and wastage
-- ==============================================================================
-- Every restock is saved as a batch, with an optional expiry date. Stock is
-- used first-in-first-out, so the stock left on hand is taken to be from the
-- newest batches. That tells us roughly how much of each older batch is still
-- in the store, and which of it is expired or about to expire.
-- Expired stock can be written off as waste (stock goes down and a 'waste'
-- entry is logged). Any other wastage (spilt milk, burnt beans) can also be
-- recorded as waste with a reason.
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


create table if not exists public.inventory_batches (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.inventory_items(id) on delete cascade,
  quantity numeric(10,2) not null check (quantity > 0),
  expiry_date date,
  received_at timestamptz not null default now(),
  status text not null default 'active' check (status in ('active', 'written_off')),
  written_off_qty numeric(10,2),
  written_off_at timestamptz,
  notes text,
  created_by uuid references public.profiles(id) on delete set null
);
create index if not exists idx_inventory_batches_item on public.inventory_batches (item_id, received_at desc);
create index if not exists idx_inventory_batches_expiry on public.inventory_batches (expiry_date) where status = 'active';

alter table public.inventory_batches enable row level security;
drop policy if exists "Batches readable by owner and manager" on public.inventory_batches;
create policy "Batches readable by owner and manager" on public.inventory_batches
  for select to authenticated
  using (public.has_active_role(array['owner', 'manager']));

-- Restock now also saves a batch (with an optional expiry date)
drop function if exists public.restock_inventory_item(uuid, numeric, numeric, text);
create or replace function public.restock_inventory_item(
  p_item_id uuid,
  p_quantity numeric,
  p_cost_per_unit numeric default null,
  p_notes text default null,
  p_expiry_date date default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_active_role(array['owner', 'manager']) then
    raise exception 'Access denied';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than 0';
  end if;
  if p_expiry_date is not null and p_expiry_date < (now() at time zone 'Asia/Kolkata')::date then
    raise exception 'Expiry date is already past';
  end if;

  update public.inventory_items
  set current_stock = current_stock + p_quantity,
      cost_per_unit = coalesce(p_cost_per_unit, cost_per_unit),
      updated_at = now()
  where id = p_item_id;
  if not found then
    raise exception 'Item not found';
  end if;

  insert into public.inventory_logs (item_id, type, quantity, unit_cost, notes, created_by)
  values (p_item_id, 'restock', p_quantity, p_cost_per_unit, p_notes, auth.uid());

  insert into public.inventory_batches (item_id, quantity, expiry_date, notes, created_by)
  values (p_item_id, p_quantity, p_expiry_date, p_notes, auth.uid());
end;
$$;
grant execute on function public.restock_inventory_item(uuid, numeric, numeric, text, date) to authenticated;

-- How much of each active batch is still on hand (first in, first out):
-- the current stock is given to the newest batches first.
create or replace function public.inventory_batch_remaining()
returns table (batch_id uuid, item_id uuid, remaining numeric)
language sql
stable
security definer
set search_path = public
as $$
  with b as (
    select ib.id, ib.item_id, ib.quantity, i.current_stock,
           coalesce(sum(ib.quantity) over (
             partition by ib.item_id order by ib.received_at desc, ib.id desc
             rows between unbounded preceding and 1 preceding
           ), 0) as newer_qty
    from inventory_batches ib
    join inventory_items i on i.id = ib.item_id
    where ib.status = 'active'
  )
  select id, item_id, greatest(0, least(quantity, greatest(current_stock, 0) - newer_qty))::numeric(10,2)
  from b
$$;
revoke all on function public.inventory_batch_remaining() from public, anon, authenticated;

-- Batches with stock left that are expired or expire within p_days
create or replace function public.get_expiring_stock(p_days int default 7)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if not public.has_active_role(array['owner', 'manager']) then
    raise exception 'Access denied';
  end if;

  return coalesce((
    select json_agg(row_to_json(x) order by x.expiry_date, x.item_name)
    from (
      select ib.id as batch_id, ib.item_id, i.name as item_name, i.unit,
             ib.expiry_date, ib.received_at, ib.quantity as received_qty,
             r.remaining, (ib.expiry_date - v_today) as days_left,
             round(r.remaining * i.cost_per_unit, 2) as value
      from inventory_batches ib
      join inventory_items i on i.id = ib.item_id
      join public.inventory_batch_remaining() r on r.batch_id = ib.id
      where ib.status = 'active'
        and ib.expiry_date is not null
        and ib.expiry_date <= v_today + greatest(coalesce(p_days, 7), 0)
        and r.remaining > 0
    ) x
  ), '[]'::json);
end;
$$;
grant execute on function public.get_expiring_stock(int) to authenticated;

-- Throw away what is left of a batch: stock goes down, a waste entry is logged
create or replace function public.write_off_batch(p_batch_id uuid, p_note text default null)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_batch inventory_batches%rowtype;
  v_qty numeric(10,2);
begin
  if not public.has_active_role(array['owner', 'manager']) then
    raise exception 'Access denied';
  end if;

  select * into v_batch from inventory_batches where id = p_batch_id for update;
  if not found then
    raise exception 'Batch not found';
  end if;
  if v_batch.status <> 'active' then
    raise exception 'This batch was already written off';
  end if;

  perform 1 from inventory_items where id = v_batch.item_id for update;
  select remaining into v_qty from public.inventory_batch_remaining() where batch_id = p_batch_id;
  v_qty := coalesce(v_qty, 0);

  if v_qty > 0 then
    update inventory_items
    set current_stock = greatest(current_stock - v_qty, 0), updated_at = now()
    where id = v_batch.item_id;

    insert into inventory_logs (item_id, type, quantity, notes, created_by)
    values (
      v_batch.item_id, 'waste', v_qty,
      coalesce(nullif(trim(coalesce(p_note, '')), ''),
               case when v_batch.expiry_date is not null
                    then 'Expired batch (expiry ' || to_char(v_batch.expiry_date, 'DD Mon YYYY') || ')'
                    else 'Batch written off' end),
      auth.uid()
    );
  end if;

  update inventory_batches
  set status = 'written_off', written_off_qty = v_qty, written_off_at = now()
  where id = p_batch_id;

  return v_qty;
end;
$$;
grant execute on function public.write_off_batch(uuid, text) to authenticated;

-- Record any other wastage with a reason
create or replace function public.record_inventory_waste(p_item_id uuid, p_quantity numeric, p_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stock numeric;
begin
  if not public.has_active_role(array['owner', 'manager']) then
    raise exception 'Access denied';
  end if;
  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be greater than 0';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Please write a reason';
  end if;

  select current_stock into v_stock from inventory_items where id = p_item_id for update;
  if not found then
    raise exception 'Item not found';
  end if;
  if p_quantity > v_stock then
    raise exception 'Only % in stock', trim_scale(v_stock);
  end if;

  update inventory_items
  set current_stock = current_stock - p_quantity, updated_at = now()
  where id = p_item_id;

  insert into inventory_logs (item_id, type, quantity, notes, created_by)
  values (p_item_id, 'waste', p_quantity, 'Waste: ' || trim(p_reason), auth.uid());
end;
$$;
grant execute on function public.record_inventory_waste(uuid, numeric, text) to authenticated;
