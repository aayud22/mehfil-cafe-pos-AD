-- ==============================================================================
-- Migration 00020: Release 5 Feature 17 — Table Reservations
-- ==============================================================================
-- Book a table (or just a party size) for a date and time. The database
-- refuses two active bookings for the same table that overlap in time.
-- Statuses: booked -> seated -> completed, or cancelled / no_show.
-- ==============================================================================

create table if not exists public.reservations (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (length(trim(customer_name)) between 1 and 60),
  phone text check (phone is null or phone ~ '^[0-9]{10}$'),
  party_size int not null default 2 check (party_size between 1 and 50),
  reserved_for timestamptz not null,
  duration_min int not null default 90 check (duration_min between 15 and 480),
  table_id uuid references public.cafe_tables(id) on delete set null,
  status text not null default 'booked' check (status in ('booked', 'seated', 'completed', 'cancelled', 'no_show')),
  notes text check (notes is null or length(notes) <= 200),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_reservations_time on public.reservations (reserved_for);
create index if not exists idx_reservations_table on public.reservations (table_id, reserved_for);

alter table public.reservations enable row level security;

drop policy if exists "Reservations readable by staff" on public.reservations;
create policy "Reservations readable by staff" on public.reservations
  for select to authenticated
  using (public.current_user_role() in ('owner', 'manager', 'cashier', 'waiter'));

-- Shared check: does an active booking on this table overlap this time slot?
create or replace function public.reservation_conflict(
  p_table_id uuid, p_from timestamptz, p_minutes int, p_ignore uuid default null
)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select r.customer_name || ' at ' || to_char(r.reserved_for at time zone 'Asia/Kolkata', 'HH12:MI AM')
  from reservations r
  where p_table_id is not null
    and r.table_id = p_table_id
    and r.status in ('booked', 'seated')
    and (p_ignore is null or r.id <> p_ignore)
    and tstzrange(r.reserved_for, r.reserved_for + make_interval(mins => r.duration_min))
        && tstzrange(p_from, p_from + make_interval(mins => p_minutes))
  limit 1
$$;

revoke execute on function public.reservation_conflict(uuid, timestamptz, int, uuid) from public, anon, authenticated;

create or replace function public.save_reservation(
  p_id uuid,
  p_customer_name text,
  p_phone text,
  p_party_size int,
  p_reserved_for timestamptz,
  p_duration_min int,
  p_table_id uuid,
  p_notes text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_active boolean;
  v_phone text;
  v_conflict text;
  v_id uuid;
begin
  select role, is_active into v_role, v_active from profiles where id = auth.uid();
  if v_role is null or not v_active or v_role not in ('owner', 'manager', 'cashier', 'waiter') then
    raise exception 'Not allowed';
  end if;

  v_phone := nullif(right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 10), '');
  if v_phone is not null and length(v_phone) <> 10 then raise exception 'Enter a 10 digit phone number'; end if;

  if p_id is null and p_reserved_for < now() - interval '15 minutes' then
    raise exception 'Reservation time is in the past';
  end if;

  if p_table_id is not null then
    v_conflict := reservation_conflict(p_table_id, p_reserved_for, coalesce(p_duration_min, 90), p_id);
    if v_conflict is not null then
      raise exception 'Table already booked: %', v_conflict;
    end if;
  end if;

  if p_id is null then
    insert into reservations (customer_name, phone, party_size, reserved_for, duration_min, table_id, notes, created_by)
    values (trim(p_customer_name), v_phone, p_party_size, p_reserved_for, coalesce(p_duration_min, 90), p_table_id,
            nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
    returning id into v_id;
  else
    update reservations
    set customer_name = trim(p_customer_name), phone = v_phone, party_size = p_party_size,
        reserved_for = p_reserved_for, duration_min = coalesce(p_duration_min, 90), table_id = p_table_id,
        notes = nullif(trim(coalesce(p_notes, '')), ''), updated_at = now()
    where id = p_id and status in ('booked', 'seated')
    returning id into v_id;
    if v_id is null then raise exception 'Reservation not found or already closed'; end if;
  end if;
  return v_id;
end;
$$;

create or replace function public.set_reservation_status(p_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_active boolean;
  v_current text;
begin
  select role, is_active into v_role, v_active from profiles where id = auth.uid();
  if v_role is null or not v_active or v_role not in ('owner', 'manager', 'cashier', 'waiter') then
    raise exception 'Not allowed';
  end if;
  if p_status not in ('booked', 'seated', 'completed', 'cancelled', 'no_show') then
    raise exception 'Invalid status';
  end if;

  select status into v_current from reservations where id = p_id for update;
  if v_current is null then raise exception 'Reservation not found'; end if;
  if v_current in ('completed', 'cancelled', 'no_show') and p_status <> 'booked' then
    raise exception 'This reservation is already closed';
  end if;

  update reservations set status = p_status, updated_at = now() where id = p_id;
end;
$$;

revoke execute on function public.save_reservation(uuid, text, text, int, timestamptz, int, uuid, text) from public, anon;
grant execute on function public.save_reservation(uuid, text, text, int, timestamptz, int, uuid, text) to authenticated;
revoke execute on function public.set_reservation_status(uuid, text) from public, anon;
grant execute on function public.set_reservation_status(uuid, text) to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reservations'
  ) then
    alter publication supabase_realtime add table public.reservations;
  end if;
end $$;
