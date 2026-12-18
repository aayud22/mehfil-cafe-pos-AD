-- ==============================================================================
-- Migration 00028: Customer Feedback Link
-- ==============================================================================
-- Every bill gets a secret feedback link. The digital bill (WhatsApp) and the
-- printed receipt carry it. The customer gives 1 to 5 stars and a comment, once.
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

alter table public.bills
  add column if not exists feedback_token text unique;

update public.bills
set feedback_token = replace(gen_random_uuid()::text, '-', '')
where feedback_token is null;

alter table public.bills
  alter column feedback_token set default replace(gen_random_uuid()::text, '-', '');

create table if not exists public.customer_feedback (
  id uuid primary key default gen_random_uuid(),
  bill_id uuid not null unique references public.bills(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text check (comment is null or length(comment) <= 500),
  created_at timestamptz not null default now()
);

create index if not exists idx_customer_feedback_created on public.customer_feedback(created_at desc);

alter table public.customer_feedback enable row level security;

drop policy if exists "Feedback readable by owner and manager" on public.customer_feedback;
create policy "Feedback readable by owner and manager" on public.customer_feedback
  for select to authenticated
  using (public.current_user_role() in ('owner', 'manager'));

-- What the customer sees on the feedback page
create or replace function public.get_feedback_context(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  b public.bills%rowtype;
begin
  select * into b from bills where feedback_token = p_token;
  if b.id is null then raise exception 'This feedback link is not valid'; end if;
  return jsonb_build_object(
    'cafe_name', (select cafe_name from app_settings where id = 1),
    'bill_date', b.created_at,
    'total', b.total,
    'already_given', exists (select 1 from customer_feedback where bill_id = b.id)
  );
end;
$$;

create or replace function public.submit_feedback(p_token text, p_rating int, p_comment text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill uuid;
begin
  select id into v_bill from bills where feedback_token = p_token;
  if v_bill is null then raise exception 'This feedback link is not valid'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'Please pick 1 to 5 stars'; end if;
  insert into customer_feedback (bill_id, rating, comment)
  values (v_bill, p_rating, nullif(left(trim(coalesce(p_comment, '')), 500), ''))
  on conflict (bill_id) do nothing;
  if not found then raise exception 'Thanks! You have already given feedback for this bill.'; end if;
end;
$$;

revoke execute on function public.get_feedback_context(text) from public;
revoke execute on function public.submit_feedback(text, int, text) from public;
grant execute on function public.get_feedback_context(text) to anon, authenticated;
grant execute on function public.submit_feedback(text, int, text) to anon, authenticated;

-- Summary for the owner
create or replace function public.get_feedback_summary(p_days int default 30)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(p_days, 366)));
begin
  if not public.has_active_role(array['owner', 'manager']) then raise exception 'Not allowed'; end if;
  return jsonb_build_object(
    'count', (select count(*) from customer_feedback where created_at >= v_since),
    'average', (select round(avg(rating)::numeric, 2) from customer_feedback where created_at >= v_since),
    'bills', (select count(*) from bills where created_at >= v_since),
    'by_rating', (
      select jsonb_object_agg(r, coalesce(n, 0))
      from generate_series(1, 5) r
      left join (
        select rating, count(*) n from customer_feedback where created_at >= v_since group by rating
      ) x on x.rating = r
    ),
    'recent', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
      from (
        select f.rating, f.comment, f.created_at, b.total, b.id as bill_id,
               coalesce(ct.label, '') as table_label
        from customer_feedback f
        join bills b on b.id = f.bill_id
        left join cafe_tables ct on ct.id = b.table_id
        where f.created_at >= v_since
        order by f.created_at desc
        limit 50
      ) t
    ), '[]')
  );
end;
$$;

revoke execute on function public.get_feedback_summary(int) from public, anon;
grant execute on function public.get_feedback_summary(int) to authenticated;
