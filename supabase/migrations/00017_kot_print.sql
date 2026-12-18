-- ==============================================================================
-- Migration 00017: Release 5 Feature 13 — KOT (Kitchen Order Ticket) Printing
-- ==============================================================================
-- Counts how many times a KOT was printed so reprints are clearly marked.
-- ==============================================================================

alter table public.orders
  add column if not exists kot_print_count int not null default 0,
  add column if not exists kot_printed_at timestamptz;

-- Mark a KOT as printed. Returns the print number (1 = first print).
create or replace function public.mark_kot_printed(p_order_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_active boolean;
  v_count int;
begin
  select role, is_active into v_role, v_active from profiles where id = auth.uid();
  if v_role is null or not v_active then raise exception 'Not allowed'; end if;

  update orders
  set kot_print_count = kot_print_count + 1,
      kot_printed_at = now()
  where id = p_order_id
  returning kot_print_count into v_count;

  if v_count is null then raise exception 'Order not found'; end if;
  return v_count;
end;
$$;

revoke execute on function public.mark_kot_printed(uuid) from public, anon;
grant execute on function public.mark_kot_printed(uuid) to authenticated;
