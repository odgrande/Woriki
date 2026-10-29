-- Launch offer: the first 20 stores that register with Woriki from launch day
-- (1 December 2026) and open to buyers get 50% off their first 3 monthly Pro
-- payments. Nobody has to go Pro; Free keeps working.
--
-- * A store takes a place once it is open to buyers (approved by Woriki,
--   finished: 3 products, a WhatsApp number and a city, and Live), in the
--   order stores open. One place per owner. Checked every 5 minutes.
-- * The place comes as three single-use 50% coupons for monthly Pro, used
--   one per monthly payment (automatically on the Pro page), valid 180 days.
-- * The offer closes when the 20 places are taken or at the end of
--   31 December 2026 (Lagos time), whichever comes first. The sticky bar on
--   the public pages reads launch_offer_status(): real places left, real end.

create function public.launch_offer() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('places', 20, 'percent', 50, 'payments', 3,
    'starts', '2026-12-01T00:00:00+01:00'::timestamptz, 'ends', '2026-12-31T23:59:59+01:00'::timestamptz)
$$;

create table public.launch_offer_places (
  merchant_id uuid primary key references public.merchants (id) on delete cascade,
  place       int not null unique check (place between 1 and 1000),
  claimed_at  timestamptz not null default now()
);
alter table public.launch_offer_places enable row level security;
create policy launch_places_own on public.launch_offer_places for select to authenticated using (public.is_member(merchant_id));
grant select on public.launch_offer_places to authenticated;
grant all on public.launch_offer_places to service_role;

alter table public.coupons drop constraint coupons_reason_check;
alter table public.coupons add constraint coupons_reason_check check (reason in ('referral_welcome', 'referral_reward', 'woriki', 'launch_offer'));

-- Give the next places to the stores that opened, first come first served.
create function public.claim_launch_places(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := public.launch_offer();
  v_starts timestamptz := (o ->> 'starts')::timestamptz;
  v_ends timestamptz := (o ->> 'ends')::timestamptz;
  v_taken int; v_n int := 0; m record; i int;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_now < v_starts or p_now > v_ends then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('woriki-launch-offer'));
  select count(*) into v_taken from public.launch_offer_places;
  for m in
    select x.id, x.created_by from public.merchants x
     where x.created_at >= v_starts and x.created_at <= v_ends
       and x.status = 'active' and public.store_closed_reason(x.id) is null
       and not exists (select 1 from public.launch_offer_places p where p.merchant_id = x.id)
     order by coalesce(x.approved_at, x.created_at), x.created_at
  loop
    exit when v_taken >= (o ->> 'places')::int;
    -- One place per owner.
    continue when m.created_by is not null and exists (
      select 1 from public.launch_offer_places p join public.merchants y on y.id = p.merchant_id where y.created_by = m.created_by);
    v_taken := v_taken + 1;
    insert into public.launch_offer_places (merchant_id, place) values (m.id, v_taken);
    for i in 1..(o ->> 'payments')::int loop
      insert into public.coupons (merchant_id, code, kind, percent, reason, expires_at)
      values (m.id, 'LAUNCH' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), 'percent_off', (o ->> 'percent')::int,
              'launch_offer', greatest(p_now, now()) + interval '180 days');
    end loop;
    perform public.notify_store(m.id, 'You got one of the ' || (o ->> 'places') || ' Pro offer places',
      'Your store took place ' || v_taken || ' of ' || (o ->> 'places') || ': 50% off your first 3 monthly Pro payments, used automatically on the Pro page within 180 days. Free keeps working whether you go Pro or not.',
      'info', '/app/grow', 'See Pro');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- For the public pages: real places left and the real end.
create function public.launch_offer_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  with o as (select public.launch_offer() j), t as (select count(*)::int n from public.launch_offer_places)
  select (select j from o) || jsonb_build_object(
    'taken', t.n,
    'left', greatest(((select j from o) ->> 'places')::int - t.n, 0),
    'state', case
      when now() > ((select j from o) ->> 'ends')::timestamptz then 'ended'
      when t.n >= ((select j from o) ->> 'places')::int then 'full'
      when now() < ((select j from o) ->> 'starts')::timestamptz then 'soon'
      else 'open' end)
  from t
$$;

-- Launch coupons are for monthly Pro (a year at half price would be far more than 3 months).
create or replace function public.start_pro_payment(p_merchant uuid, p_period text, p_user uuid, p_coupon text default null)
returns public.plan_payments language plpgsql security definer set search_path = '' as $$
declare v public.plan_payments; c public.coupons; v_amount bigint; v_ref text;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.merchant_members where merchant_id = p_merchant and user_id = p_user and role = 'owner') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_amount := public.pro_price(p_period);
  if v_amount is null then raise exception 'invalid_period' using errcode = '22023'; end if;
  v_ref := 'PRO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  if nullif(trim(coalesce(p_coupon, '')), '') is not null then
    select * into c from public.coupons
     where merchant_id = p_merchant and code = upper(trim(p_coupon)) and used_at is null and expires_at > now()
     for update;
    if not found or c.kind <> 'percent_off' then raise exception 'coupon_invalid' using errcode = '22023'; end if;
    if c.reason = 'launch_offer' and p_period <> 'month' then raise exception 'coupon_monthly_only' using errcode = '22023'; end if;
    if c.reserved_ref is not null and exists (
      select 1 from public.plan_payments p where p.reference = c.reserved_ref and p.status = 'pending' and p.created_at > now() - interval '70 minutes') then
      raise exception 'coupon_in_use' using errcode = 'P0001';
    end if;
    v_amount := v_amount * (100 - c.percent) / 100;
    update public.coupons set reserved_ref = v_ref where id = c.id;
  end if;
  insert into public.plan_payments (merchant_id, reference, period, amount_kobo, created_by, coupon_id)
  values (p_merchant, v_ref, p_period, v_amount, p_user, c.id)
  returning * into v;
  return v;
end $$;

revoke all on function public.claim_launch_places(timestamptz), public.launch_offer_status(), public.launch_offer() from public, anon, authenticated;
grant execute on function public.launch_offer_status() to anon, authenticated;
grant execute on function public.claim_launch_places(timestamptz) to service_role;

do $$
begin
  perform cron.unschedule('woriki-launch-places') where exists (select 1 from cron.job where jobname = 'woriki-launch-places');
  perform cron.schedule('woriki-launch-places', '*/5 * * * *', 'select public.claim_launch_places()');
exception when others then
  raise warning 'launch places schedule not created (%)', sqlerrm;
end $$;

select 'migration 58 ok' as done;
