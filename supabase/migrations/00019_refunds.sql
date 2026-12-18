-- ==============================================================================
-- Migration 00019: Release 5 Feature 16 — Refunds
-- ==============================================================================
-- Owner/manager can refund all or part of a paid bill, in cash, UPI or card,
-- with a reason. Refunds are kept separately (the original bill and payments
-- are never changed) and are subtracted from sales on the dashboard and the
-- monthly report on the day the refund was given.
-- ==============================================================================

create table if not exists public.refunds (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null references public.bills(id) on delete restrict,
  amount numeric(10,2) not null check (amount > 0),
  mode text not null check (mode in ('cash', 'upi', 'card')),
  reason text not null check (length(trim(reason)) between 1 and 200),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_refunds_bill on public.refunds (bill_id);
create index if not exists idx_refunds_created_at on public.refunds (created_at desc);

alter table public.bills
  add column if not exists refunded_amount numeric(10,2) not null default 0 check (refunded_amount >= 0);

alter table public.refunds enable row level security;

drop policy if exists "Refunds readable by billing staff" on public.refunds;
create policy "Refunds readable by billing staff" on public.refunds
  for select to authenticated
  using (public.current_user_role() in ('owner', 'manager', 'cashier'));

create or replace function public.refund_bill(
  p_bill_id uuid,
  p_amount numeric,
  p_mode text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_active boolean;
  v_total numeric(10,2);
  v_refunded numeric(10,2);
  v_id uuid;
begin
  select role, is_active into v_role, v_active from profiles where id = auth.uid();
  if v_role is null or not v_active or v_role not in ('owner', 'manager') then
    raise exception 'Only the owner or manager can give refunds';
  end if;
  if p_mode not in ('cash', 'upi', 'card') then raise exception 'Invalid refund mode'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'A reason is required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Refund amount must be greater than 0'; end if;
  if round(p_amount, 2) <> p_amount then raise exception 'Refund amount can have at most 2 decimals'; end if;

  select total, refunded_amount into v_total, v_refunded from bills where id = p_bill_id for update;
  if v_total is null then raise exception 'Bill not found'; end if;
  if v_refunded + p_amount > v_total then
    raise exception 'Refund is more than the amount left on this bill';
  end if;

  insert into refunds (bill_id, amount, mode, reason, created_by)
  values (p_bill_id, p_amount, p_mode, trim(p_reason), auth.uid())
  returning id into v_id;

  update bills set refunded_amount = refunded_amount + p_amount where id = p_bill_id;
  return v_id;
end;
$$;

revoke execute on function public.refund_bill(uuid, numeric, text, text) from public, anon;
grant execute on function public.refund_bill(uuid, numeric, text, text) to authenticated;

-- Dashboard: subtract refunds given today
create or replace function public.get_today_dashboard_stats(
  p_date date default ((now() at time zone 'Asia/Kolkata')::date)
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_today_sales numeric(10,2) := 0;
  v_gst_collected_today numeric(10,2) := 0;
  v_discounts_today numeric(10,2) := 0;
  v_net_sales_today numeric(10,2) := 0;
  v_today_expenses numeric(10,2) := 0;
  v_today_profit numeric(10,2) := 0;
  v_cash_sales numeric(10,2) := 0;
  v_upi_sales numeric(10,2) := 0;
  v_card_sales numeric(10,2) := 0;
  v_orders_count int := 0;
  v_dine_in_count int := 0;
  v_takeaway_count int := 0;
  v_delivery_count int := 0;
  v_refunds_today numeric(10,2) := 0;
  v_refund_tax numeric(10,2) := 0;
  v_result json;
begin
  select role into v_role from public.profiles where id = auth.uid();
  if v_role not in ('owner', 'manager') then
    raise exception 'Access denied. Owner or Manager role required.';
  end if;

  select
    coalesce(sum(amount), 0),
    coalesce(sum(case when mode = 'cash' then amount else 0 end), 0),
    coalesce(sum(case when mode = 'upi' then amount else 0 end), 0),
    coalesce(sum(case when mode = 'card' then amount else 0 end), 0)
  into v_today_sales, v_cash_sales, v_upi_sales, v_card_sales
  from public.payments
  where (paid_at at time zone 'Asia/Kolkata')::date = p_date;

  -- Refunds given today reduce today's sales (by the mode they were paid back in)
  select
    coalesce(sum(r.amount), 0),
    coalesce(sum(case when b.total > 0 then round(r.amount * b.tax_amount / b.total, 2) else 0 end), 0)
  into v_refunds_today, v_refund_tax
  from public.refunds r
  join public.bills b on b.id = r.bill_id
  where (r.created_at at time zone 'Asia/Kolkata')::date = p_date;

  v_cash_sales := v_cash_sales - coalesce((select sum(amount) from public.refunds where mode = 'cash' and (created_at at time zone 'Asia/Kolkata')::date = p_date), 0);
  v_upi_sales := v_upi_sales - coalesce((select sum(amount) from public.refunds where mode = 'upi' and (created_at at time zone 'Asia/Kolkata')::date = p_date), 0);
  v_card_sales := v_card_sales - coalesce((select sum(amount) from public.refunds where mode = 'card' and (created_at at time zone 'Asia/Kolkata')::date = p_date), 0);
  v_today_sales := v_today_sales - v_refunds_today;

  select
    coalesce(sum(tax_amount), 0),
    coalesce(sum(discount_amount), 0)
  into v_gst_collected_today, v_discounts_today
  from public.bills
  where (created_at at time zone 'Asia/Kolkata')::date = p_date;

  v_gst_collected_today := v_gst_collected_today - v_refund_tax;
  v_net_sales_today := v_today_sales - v_gst_collected_today;

  select coalesce(sum(amount), 0)
  into v_today_expenses
  from public.expenses
  where expense_date = p_date;

  select
    count(*),
    count(*) filter (where order_type = 'dine_in'),
    count(*) filter (where order_type = 'takeaway'),
    count(*) filter (where order_type = 'delivery')
  into v_orders_count, v_dine_in_count, v_takeaway_count, v_delivery_count
  from public.orders
  where (created_at at time zone 'Asia/Kolkata')::date = p_date
    and status != 'cancelled';

  v_today_profit := v_net_sales_today - v_today_expenses;

  select json_build_object(
    'date', p_date,
    'today_sales', v_today_sales,
    'gst_collected_today', v_gst_collected_today,
    'discounts_today', v_discounts_today,
    'refunds_today', v_refunds_today,
    'net_sales_today', v_net_sales_today,
    'today_expenses', v_today_expenses,
    'today_profit', v_today_profit,
    'orders_count', v_orders_count,
    'orders_by_type', json_build_object(
      'dine_in', v_dine_in_count,
      'takeaway', v_takeaway_count,
      'delivery', v_delivery_count
    ),
    'mode_breakdown', json_build_object(
      'cash', v_cash_sales,
      'upi', v_upi_sales,
      'card', v_card_sales
    )
  ) into v_result;

  return v_result;
end;
$$;

-- Monthly report: subtract refunds given in the month
create or replace function public.get_monthly_business_report(
  p_month text default to_char(now() at time zone 'Asia/Kolkata', 'YYYY-MM')
)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text;
  v_start_date date;
  v_end_date date;
  v_total_sales numeric(12,2) := 0;
  v_cash_sales numeric(12,2) := 0;
  v_upi_sales numeric(12,2) := 0;
  v_card_sales numeric(12,2) := 0;
  v_orders_count int := 0;
  v_cancelled_count int := 0;
  v_operating_expenses numeric(12,2) := 0;
  v_salary_expenses numeric(12,2) := 0;
  v_total_expenses numeric(12,2) := 0;
  v_vendor_dues_pending numeric(12,2) := 0;
  v_daily_breakdown json;
  v_refunds numeric(12,2) := 0;
begin
  select role into v_role from profiles where id = auth.uid();
  if v_role not in ('owner', 'manager') then
    raise exception 'Access denied. Owner or Manager role required.';
  end if;

  if p_month !~ '^\d{4}-\d{2}$' then
    raise exception 'Invalid month format. Expected YYYY-MM';
  end if;

  v_start_date := to_date(p_month || '-01', 'YYYY-MM-DD');
  v_end_date := (v_start_date + interval '1 month - 1 day')::date;

  -- 1. Sales breakdown
  select
    coalesce(sum(amount), 0),
    coalesce(sum(case when mode = 'cash' then amount else 0 end), 0),
    coalesce(sum(case when mode = 'upi' then amount else 0 end), 0),
    coalesce(sum(case when mode = 'card' then amount else 0 end), 0)
  into v_total_sales, v_cash_sales, v_upi_sales, v_card_sales
  from public.payments
  where (paid_at at time zone 'Asia/Kolkata')::date between v_start_date and v_end_date;

  -- 1b. Refunds in the month reduce sales
  select
    coalesce(sum(amount), 0),
    v_cash_sales - coalesce(sum(amount) filter (where mode = 'cash'), 0),
    v_upi_sales - coalesce(sum(amount) filter (where mode = 'upi'), 0),
    v_card_sales - coalesce(sum(amount) filter (where mode = 'card'), 0)
  into v_refunds, v_cash_sales, v_upi_sales, v_card_sales
  from public.refunds
  where (created_at at time zone 'Asia/Kolkata')::date between v_start_date and v_end_date;
  v_total_sales := v_total_sales - v_refunds;

  -- 2. Orders counts
  select
    count(*) filter (where status <> 'cancelled'),
    count(*) filter (where status = 'cancelled')
  into v_orders_count, v_cancelled_count
  from public.orders
  where (created_at at time zone 'Asia/Kolkata')::date between v_start_date and v_end_date;

  -- 3. Expenses breakdown (Operating vs Salary)
  select
    coalesce(sum(case when category <> 'Salary' then amount else 0 end), 0),
    coalesce(sum(case when category = 'Salary' then amount else 0 end), 0),
    coalesce(sum(amount), 0)
  into v_operating_expenses, v_salary_expenses, v_total_expenses
  from public.expenses
  where expense_date between v_start_date and v_end_date;

  -- 4. Current Pending Vendor Dues (all unpaid/partial invoices)
  select coalesce(sum(greatest(0, total_amount - paid_amount)), 0)
  into v_vendor_dues_pending
  from public.vendor_invoices
  where status <> 'paid';

  -- 5. Daily Breakdown for Chart
  select coalesce(json_agg(day_row order by day_row.date), '[]'::json)
  into v_daily_breakdown
  from (
    select
      d::date as date,
      to_char(d, 'DD Mon') as label,
      extract(day from d)::int as day,
      coalesce((
        select sum(p.amount)
        from public.payments p
        where (p.paid_at at time zone 'Asia/Kolkata')::date = d::date
      ), 0) - coalesce((
        select sum(r.amount)
        from public.refunds r
        where (r.created_at at time zone 'Asia/Kolkata')::date = d::date
      ), 0) as sales,
      coalesce((
        select sum(e.amount)
        from public.expenses e
        where e.expense_date = d::date
      ), 0) as expenses
    from generate_series(v_start_date, v_end_date, interval '1 day') as d
  ) as day_row;

  return json_build_object(
    'month', p_month,
    'start_date', v_start_date,
    'end_date', v_end_date,
    'total_sales', v_total_sales,
    'cash_sales', v_cash_sales,
    'upi_sales', v_upi_sales,
    'card_sales', v_card_sales,
    'refunds', v_refunds,
    'orders_count', v_orders_count,
    'cancelled_count', v_cancelled_count,
    'operating_expenses', v_operating_expenses,
    'salary_expenses', v_salary_expenses,
    'total_expenses', v_total_expenses,
    'net_profit', (v_total_sales - v_total_expenses),
    'vendor_dues_pending', v_vendor_dues_pending,
    'daily_breakdown', v_daily_breakdown
  );
end;
$$;
