-- ==============================================================================
-- Migration 00033: GST report (CGST / SGST summary)
-- ==============================================================================
-- For a date range (India time), from paid bills:
--   * taxable value, CGST, SGST (half of the GST each), round-off and total
--   * split by GST rate, and day by day
--   * refunds given in the range, with the GST part taken out
--     (refund x bill GST / bill total, same as the dashboard)
-- Taxable value = bill total - GST - round-off, so it is always after every
-- discount (manual, coupon, loyalty).
-- With p_include_bills, every bill is listed too (for the CSV bill register).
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


create or replace function public.get_gst_report(p_from date, p_to date, p_include_bills boolean default false)
returns json
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.has_active_role(array['owner', 'manager']) then
    raise exception 'Access denied';
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Invalid date range';
  end if;
  if p_to - p_from > 366 then
    raise exception 'Date range can be at most one year';
  end if;

  return (
    with b as (
      select bl.id,
             bl.created_at,
             (bl.created_at at time zone 'Asia/Kolkata')::date as bill_date,
             coalesce(bl.order_type, 'dine_in') as order_type,
             bl.tax_rate,
             bl.tax_amount,
             round(bl.tax_amount / 2, 2) as cgst,
             bl.tax_amount - round(bl.tax_amount / 2, 2) as sgst,
             bl.round_off,
             bl.total,
             bl.total - bl.tax_amount - bl.round_off as taxable,
             bl.discount_amount
      from bills bl
      where (bl.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    ),
    r as (
      select rf.id,
             (rf.created_at at time zone 'Asia/Kolkata')::date as refund_date,
             rf.amount,
             case when bl.total > 0 then round(rf.amount * bl.tax_amount / bl.total, 2) else 0 end as tax,
             bl.tax_rate
      from refunds rf
      join bills bl on bl.id = rf.bill_id
      where (rf.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
    ),
    tot as (
      select count(*)::int as bills,
             coalesce(sum(taxable), 0) as taxable,
             coalesce(sum(cgst), 0) as cgst,
             coalesce(sum(sgst), 0) as sgst,
             coalesce(sum(tax_amount), 0) as tax,
             coalesce(sum(round_off), 0) as round_off,
             coalesce(sum(total), 0) as total,
             coalesce(sum(discount_amount), 0) as discount,
             count(*) filter (where tax_amount = 0)::int as zero_tax_bills
      from b
    ),
    rtot as (
      select count(*)::int as refunds,
             coalesce(sum(amount), 0) as amount,
             coalesce(sum(tax), 0) as tax
      from r
    ),
    days as (
      select d::date as day from generate_series(p_from, p_to, interval '1 day') d
    )
    select json_build_object(
      'from', p_from,
      'to', p_to,
      'cafe_name', (select cafe_name from app_settings where id = 1),
      'gstin', (select gstin from app_settings where id = 1),
      'summary', (
        select json_build_object(
          'bills', t.bills,
          'taxable', t.taxable,
          'cgst', t.cgst,
          'sgst', t.sgst,
          'tax', t.tax,
          'round_off', t.round_off,
          'total', t.total,
          'discount', t.discount,
          'zero_tax_bills', t.zero_tax_bills,
          'refunds', rt.refunds,
          'refund_amount', rt.amount,
          'refund_tax', rt.tax,
          'refund_cgst', round(rt.tax / 2, 2),
          'refund_sgst', rt.tax - round(rt.tax / 2, 2),
          'net_taxable', t.taxable - (rt.amount - rt.tax),
          'net_tax', t.tax - rt.tax,
          'net_cgst', t.cgst - round(rt.tax / 2, 2),
          'net_sgst', t.sgst - (rt.tax - round(rt.tax / 2, 2))
        )
        from tot t, rtot rt
      ),
      'by_rate', coalesce((
        select json_agg(x order by x.tax_rate)
        from (
          select tax_rate, count(*)::int as bills, sum(taxable) as taxable,
                 sum(cgst) as cgst, sum(sgst) as sgst, sum(tax_amount) as tax, sum(total) as total
          from b group by tax_rate
        ) x
      ), '[]'::json),
      'daily', coalesce((
        select json_agg(x order by x.day)
        from (
          select d.day,
                 coalesce(bd.bills, 0) as bills,
                 coalesce(bd.taxable, 0) as taxable,
                 coalesce(bd.cgst, 0) as cgst,
                 coalesce(bd.sgst, 0) as sgst,
                 coalesce(bd.tax, 0) as tax,
                 coalesce(bd.total, 0) as total,
                 coalesce(rd.amount, 0) as refund_amount,
                 coalesce(rd.tax, 0) as refund_tax
          from days d
          left join (
            select bill_date, count(*)::int as bills, sum(taxable) as taxable, sum(cgst) as cgst,
                   sum(sgst) as sgst, sum(tax_amount) as tax, sum(total) as total
            from b group by bill_date
          ) bd on bd.bill_date = d.day
          left join (
            select refund_date, sum(amount) as amount, sum(tax) as tax from r group by refund_date
          ) rd on rd.refund_date = d.day
          where bd.bills is not null or rd.amount is not null
        ) x
      ), '[]'::json),
      'bills', case when p_include_bills then coalesce((
        select json_agg(json_build_object(
          'id', id, 'created_at', created_at, 'order_type', order_type, 'tax_rate', tax_rate,
          'taxable', taxable, 'cgst', cgst, 'sgst', sgst, 'round_off', round_off, 'total', total
        ) order by created_at)
        from b
      ), '[]'::json) else null end
    )
  );
end;
$$;
revoke execute on function public.get_gst_report(date, date, boolean) from public, anon;
grant execute on function public.get_gst_report(date, date, boolean) to authenticated;
