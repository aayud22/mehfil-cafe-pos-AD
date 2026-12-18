-- ==============================================================================
-- Migration 00029: Shift and cash drawer matching
-- ==============================================================================
-- The cashier opens a shift with the cash in the drawer (opening cash). During
-- the shift, cash taken out (e.g. paying a vendor) or put in is recorded. At the
-- end of the shift the cashier counts the drawer. The system works out the
-- expected cash:
--   opening cash + cash payments - cash refunds + cash in - cash out
-- and saves the difference (short / extra) with the shift.
-- Only one shift can be open at a time (one drawer per cafe).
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

create table if not exists public.cash_shifts (
  id uuid primary key default gen_random_uuid(),
  opened_by uuid references public.profiles(id) on delete set null,
  opened_at timestamptz not null default now(),
  opening_cash numeric(10,2) not null check (opening_cash >= 0),
  opening_note text check (opening_note is null or length(opening_note) <= 200),
  closed_by uuid references public.profiles(id) on delete set null,
  closed_at timestamptz,
  cash_sales numeric(10,2),
  cash_refunds numeric(10,2),
  cash_in numeric(10,2),
  cash_out numeric(10,2),
  expected_cash numeric(10,2),
  counted_cash numeric(10,2) check (counted_cash is null or counted_cash >= 0),
  difference numeric(10,2),
  closing_note text check (closing_note is null or length(closing_note) <= 200),
  status text not null default 'open' check (status in ('open', 'closed'))
);
create unique index if not exists uq_cash_shifts_one_open on public.cash_shifts ((true)) where status = 'open';
create index if not exists idx_cash_shifts_opened_at on public.cash_shifts (opened_at desc);

create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  shift_id uuid not null references public.cash_shifts(id) on delete cascade,
  kind text not null check (kind in ('in', 'out')),
  amount numeric(10,2) not null check (amount > 0),
  reason text not null check (length(trim(reason)) between 1 and 200),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_cash_movements_shift on public.cash_movements (shift_id);

alter table public.cash_shifts enable row level security;
alter table public.cash_movements enable row level security;

drop policy if exists "Cash shifts readable by billing staff" on public.cash_shifts;
create policy "Cash shifts readable by billing staff" on public.cash_shifts
  for select to authenticated
  using (public.has_active_role(array['owner', 'manager', 'cashier']));

drop policy if exists "Cash movements readable by billing staff" on public.cash_movements;
create policy "Cash movements readable by billing staff" on public.cash_movements
  for select to authenticated
  using (public.has_active_role(array['owner', 'manager', 'cashier']));

-- Writes only go through the functions below.

-- Totals for a shift between its start and p_until
create or replace function public.cash_shift_totals(p_shift_id uuid, p_until timestamptz)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_shift cash_shifts%rowtype;
  v_sales numeric(10,2);
  v_refunds numeric(10,2);
  v_in numeric(10,2);
  v_out numeric(10,2);
begin
  select * into v_shift from cash_shifts where id = p_shift_id;
  if not found then
    raise exception 'Shift not found';
  end if;

  select coalesce(sum(amount), 0) into v_sales
  from payments
  where mode = 'cash' and paid_at >= v_shift.opened_at and paid_at < p_until;

  select coalesce(sum(amount), 0) into v_refunds
  from refunds
  where mode = 'cash' and created_at >= v_shift.opened_at and created_at < p_until;

  select
    coalesce(sum(case when kind = 'in' then amount else 0 end), 0),
    coalesce(sum(case when kind = 'out' then amount else 0 end), 0)
  into v_in, v_out
  from cash_movements
  where shift_id = p_shift_id;

  return json_build_object(
    'opening_cash', v_shift.opening_cash,
    'cash_sales', v_sales,
    'cash_refunds', v_refunds,
    'cash_in', v_in,
    'cash_out', v_out,
    'expected_cash', v_shift.opening_cash + v_sales - v_refunds + v_in - v_out
  );
end;
$$;
revoke all on function public.cash_shift_totals(uuid, timestamptz) from public, anon, authenticated;

create or replace function public.open_cash_shift(p_opening_cash numeric, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
begin
  if not public.has_active_role(array['owner', 'manager', 'cashier']) then
    raise exception 'Only billing staff can open a shift';
  end if;
  if p_opening_cash is null or p_opening_cash < 0 then
    raise exception 'Opening cash cannot be negative';
  end if;
  if exists (select 1 from cash_shifts where status = 'open') then
    raise exception 'A shift is already open. Close it first.';
  end if;

  insert into cash_shifts (opened_by, opening_cash, opening_note)
  values (auth.uid(), round(p_opening_cash, 2), nullif(trim(coalesce(p_note, '')), ''))
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.add_cash_movement(p_kind text, p_amount numeric, p_reason text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shift uuid;
  v_id uuid;
begin
  if not public.has_active_role(array['owner', 'manager', 'cashier']) then
    raise exception 'Only billing staff can record cash in or out';
  end if;
  if p_kind not in ('in', 'out') then
    raise exception 'Kind must be in or out';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'Amount must be more than zero';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Please write a reason';
  end if;

  select id into v_shift from cash_shifts where status = 'open' for update;
  if v_shift is null then
    raise exception 'No shift is open. Open a shift first.';
  end if;

  insert into cash_movements (shift_id, kind, amount, reason, created_by)
  values (v_shift, p_kind, round(p_amount, 2), trim(p_reason), auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- The open shift with live totals, or null when no shift is open
create or replace function public.get_current_cash_shift()
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_shift cash_shifts%rowtype;
begin
  if not public.has_active_role(array['owner', 'manager', 'cashier']) then
    raise exception 'Access denied';
  end if;

  select * into v_shift from cash_shifts where status = 'open';
  if not found then
    return null;
  end if;

  return json_build_object(
    'id', v_shift.id,
    'opened_at', v_shift.opened_at,
    'opened_by_name', (select full_name from profiles where id = v_shift.opened_by),
    'opening_note', v_shift.opening_note
  )::jsonb || public.cash_shift_totals(v_shift.id, now())::jsonb;
end;
$$;

create or replace function public.close_cash_shift(p_counted_cash numeric, p_note text default null)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shift cash_shifts%rowtype;
  v_now timestamptz := now();
  v_totals json;
  v_expected numeric(10,2);
  v_diff numeric(10,2);
begin
  if not public.has_active_role(array['owner', 'manager', 'cashier']) then
    raise exception 'Only billing staff can close a shift';
  end if;
  if p_counted_cash is null or p_counted_cash < 0 then
    raise exception 'Counted cash cannot be negative';
  end if;

  select * into v_shift from cash_shifts where status = 'open' for update;
  if not found then
    raise exception 'No shift is open';
  end if;

  v_totals := public.cash_shift_totals(v_shift.id, v_now);
  v_expected := (v_totals->>'expected_cash')::numeric;
  v_diff := round(p_counted_cash, 2) - v_expected;

  if v_diff <> 0 and length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'Cash does not match. Please write a note about the difference.';
  end if;

  update cash_shifts set
    status = 'closed',
    closed_by = auth.uid(),
    closed_at = v_now,
    cash_sales = (v_totals->>'cash_sales')::numeric,
    cash_refunds = (v_totals->>'cash_refunds')::numeric,
    cash_in = (v_totals->>'cash_in')::numeric,
    cash_out = (v_totals->>'cash_out')::numeric,
    expected_cash = v_expected,
    counted_cash = round(p_counted_cash, 2),
    difference = v_diff,
    closing_note = nullif(trim(coalesce(p_note, '')), '')
  where id = v_shift.id;

  return json_build_object('id', v_shift.id, 'expected_cash', v_expected, 'counted_cash', round(p_counted_cash, 2), 'difference', v_diff);
end;
$$;

grant execute on function public.open_cash_shift(numeric, text) to authenticated;
grant execute on function public.add_cash_movement(text, numeric, text) to authenticated;
grant execute on function public.get_current_cash_shift() to authenticated;
grant execute on function public.close_cash_shift(numeric, text) to authenticated;
