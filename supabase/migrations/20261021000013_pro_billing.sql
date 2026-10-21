-- Paying for Pro in naira: ₦25,000 for a month or ₦240,000 for a year
-- (₦20,000 a month). Bachs subscriptions only bill USD cards today, so Pro
-- is bought per period with a normal naira checkout (card or transfer).
-- A paid period switches Pro on at once; renewing adds to the end date;
-- when it lapses the store goes back to Free by itself.

alter table public.merchants add column pro_until timestamptz;  -- null with plan 'pro' = granted by Woriki, no end date

create table public.plan_payments (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  reference   text not null unique check (reference ~ '^PRO-[0-9A-F]{10}$'),
  period      text not null check (period in ('month', 'year')),
  amount_kobo bigint not null check (amount_kobo > 0),
  status      text not null default 'pending' check (status in ('pending', 'paid', 'mismatch')),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
alter table public.plan_payments enable row level security;
grant select on public.plan_payments to authenticated;
grant all on public.plan_payments to service_role;
create policy plan_payments_owner_read on public.plan_payments for select to authenticated using (public.is_owner(merchant_id));

-- Prices live here, so nobody can pick their own from the browser.
create function public.pro_price(p_period text) returns bigint language sql immutable set search_path = '' as $$
  select case p_period when 'month' then 2500000 when 'year' then 24000000 end::bigint
$$;

-- The billing function opens a payment for the store's owner.
create function public.start_pro_payment(p_merchant uuid, p_period text, p_user uuid)
returns public.plan_payments language plpgsql security definer set search_path = '' as $$
declare v public.plan_payments;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.merchant_members where merchant_id = p_merchant and user_id = p_user and role = 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if public.pro_price(p_period) is null then raise exception 'invalid_period' using errcode = '22023'; end if;
  insert into public.plan_payments (merchant_id, reference, period, amount_kobo, created_by)
  values (p_merchant, 'PRO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)), p_period, public.pro_price(p_period), p_user)
  returning * into v;
  return v;
end $$;

-- Called by the payment webhook. Idempotent: a repeated webhook adds nothing.
create function public.activate_pro(p_reference text, p_amount_kobo bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.plan_payments; v_until timestamptz;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v from public.plan_payments where reference = p_reference for update;
  if not found then return 'not_found'; end if;
  if v.status <> 'pending' then return 'already_' || v.status; end if;
  if p_amount_kobo <> v.amount_kobo then
    update public.plan_payments set status = 'mismatch' where id = v.id;
    return 'mismatch';
  end if;
  select greatest(coalesce(pro_until, now()), now()) + case v.period when 'year' then interval '1 year' else interval '1 month' end
    into v_until from public.merchants where id = v.merchant_id;
  update public.merchants set plan = 'pro', pro_until = v_until where id = v.merchant_id;
  update public.plan_payments set status = 'paid', paid_at = now() where id = v.id;
  return 'paid';
end $$;

-- Daily: reminders three days before the end, then back to Free when it lapses.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended'));

create function public.sweep_pro_plans() returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in select id, pro_until from public.merchants
            where plan = 'pro' and not enterprise and pro_until is not null and pro_until between now() and now() + interval '3 days' loop
    perform public.enqueue_notification('pro_ending', 'pro_ending:' || r.id || ':' || to_char(r.pro_until, 'YYYY-MM-DD'), r.id, null, null, null,
      jsonb_build_object('until', r.pro_until));
  end loop;
  for r in select id from public.merchants where plan = 'pro' and not enterprise and pro_until is not null and pro_until < now() loop
    update public.merchants set plan = 'free' where id = r.id;
    perform public.enqueue_notification('pro_ended', 'pro_ended:' || r.id || ':' || to_char(now(), 'YYYY-MM-DD'), r.id, null, null, null, '{}');
    n := n + 1;
  end loop;
  return n;
end $$;

-- Pro reminders go to the store's team.
create or replace function public.claim_notifications(p_limit int default 20)
returns table (id bigint, kind text, recipients text[], data jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with picked as (
    select n.* from public.notifications n
     where n.status = 'queued' and n.attempts < 5
     order by n.created_at
     limit p_limit
     for update skip locked
  ), bumped as (
    update public.notifications n set attempts = n.attempts + 1 from picked where n.id = picked.id returning n.id
  )
  select p.id, p.kind,
    case
      when p.to_email is not null then array[p.to_email]
      when p.kind in ('order_update', 'wholesale_approved') then
        array_remove(array[(select coalesce(c.email, u.email) from public.customers c left join auth.users u on u.id = c.user_id where c.id = p.customer_id)], null)
      when p.kind in ('new_order', 'wholesale_request', 'low_stock', 'daily_summary', 'pro_ending', 'pro_ended') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and u.email is not null)
      else array[]::text[]
    end,
    p.data || jsonb_build_object(
      'store', (select jsonb_build_object('name', m.name, 'slug', m.slug) from public.merchants m where m.id = p.merchant_id),
      'customer', (select jsonb_build_object('name', c.name, 'business', c.business_name, 'phone', c.phone) from public.customers c where c.id = p.customer_id),
      'order', (select jsonb_build_object(
          'reference', o.reference, 'tracking_token', o.tracking_token, 'subtotal_kobo', o.subtotal_kobo, 'channel', o.channel,
          'items', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.name, 'label', v.label, 'quantity', oi.quantity, 'unit_price_kobo', oi.unit_price_kobo) order by pr.name), '[]'::jsonb)
                      from public.order_items oi join public.product_variants v on v.id = oi.variant_id join public.products pr on pr.id = v.product_id
                     where oi.order_id = o.id))
        from public.orders o where o.id = p.order_id)
    )
  from picked p;
end $$;

revoke all on function public.pro_price(text), public.start_pro_payment(uuid, text, uuid), public.activate_pro(text, bigint),
  public.sweep_pro_plans(), public.claim_notifications(int) from public, anon, authenticated;
grant execute on function public.pro_price(text) to anon, authenticated, service_role;
grant execute on function public.start_pro_payment(uuid, text, uuid), public.activate_pro(text, bigint), public.sweep_pro_plans(),
  public.claim_notifications(int) to service_role;

do $$
begin
  perform cron.unschedule('woriki-pro-sweep') where exists (select 1 from cron.job where jobname = 'woriki-pro-sweep');
  perform cron.schedule('woriki-pro-sweep', '15 6 * * *', 'select public.sweep_pro_plans()');
exception when others then
  raise warning 'pro sweep schedule not created (%)', sqlerrm;
end $$;
