-- The Throne and the Spotlight on Woriki Market (approved by the founders).
--
-- * The Throne: one sponsored crown spot per market (Balogun, Trade Fair…),
--   labelled "Throne · Sponsored". Verified stores bid during the week for
--   next week's crown; bids close Sunday 8pm Lagos. The highest eligible bid
--   wins and has 24 hours to pay; the crown shows only once paid.
--   Eligible: verified, 5+ delivered orders, not already crowned two weeks
--   running, and (once fraud flags exist) no open flag. A store bids only in
--   its own market or town. Woriki sets the minimum bid.
-- * The Spotlight: free. Each Monday Woriki puts the verified, listed store
--   with the strongest real growth last week in the spotlight (not the same
--   store within four weeks).

alter table public.platform_settings drop constraint platform_settings_key_check;
alter table public.platform_settings add constraint platform_settings_key_check check (key in
  ('signups_open', 'checkout_open', 'market_open', 'woriki_delivery', 'delivery_markup', 'site_banner', 'throne_open', 'throne_min_bid_kobo'));
insert into public.platform_settings (key, value) values
  ('throne_open', 'true'::jsonb), ('throne_min_bid_kobo', '500000'::jsonb)
on conflict (key) do nothing;

create or replace function public.admin_set_setting(p_key text, p_value jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  perform public.admin_guard();
  p_value := coalesce(p_value, 'null'::jsonb);
  select value into v_before from public.platform_settings where key = p_key for update;
  if not found then raise exception 'unknown_setting' using errcode = '22023'; end if;
  if p_key = 'site_banner' then
    if not (p_value = 'null'::jsonb or (jsonb_typeof(p_value) = 'object'
            and length(coalesce(p_value ->> 'text', '')) between 1 and 200
            and coalesce(p_value ->> 'level', 'info') in ('info', 'warning'))) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    if p_value <> 'null'::jsonb then
      p_value := jsonb_build_object('text', trim(p_value ->> 'text'), 'level', coalesce(p_value ->> 'level', 'info'));
    end if;
  elsif p_key = 'delivery_markup' then
    if jsonb_typeof(p_value) <> 'object' or jsonb_typeof(p_value -> 'flat_kobo') <> 'number' or jsonb_typeof(p_value -> 'percent') <> 'number'
       or (p_value ->> 'flat_kobo')::numeric not between 0 and 500000 or (p_value ->> 'percent')::numeric not between 0 and 50
       or (p_value ->> 'flat_kobo')::numeric <> trunc((p_value ->> 'flat_kobo')::numeric) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    p_value := jsonb_build_object('flat_kobo', (p_value ->> 'flat_kobo')::bigint, 'percent', (p_value ->> 'percent')::numeric);
  elsif p_key = 'throne_min_bid_kobo' then
    if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric not between 10000 and 100000000 or (p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
  elsif jsonb_typeof(p_value) <> 'boolean' then
    raise exception 'bad_value' using errcode = '22023';
  end if;
  update public.platform_settings set value = p_value, updated_at = now(), updated_by = auth.uid() where key = p_key;
  return public.admin_log('setting', 'setting', p_key, p_key || ': ' || v_before::text || ' → ' || p_value::text,
    jsonb_build_object('value', v_before), jsonb_build_object('value', p_value), null, true);
end $$;

-- Weeks run Monday to Sunday in Lagos.
create function public.lagos_week(p_at timestamptz default now()) returns date language sql stable set search_path = '' as $$
  select date_trunc('week', p_at at time zone 'Africa/Lagos')::date
$$;
-- Bids are for next week and close Sunday 8pm Lagos.
create function public.throne_bidding_closes(p_week date) returns timestamptz language sql immutable set search_path = '' as $$
  select ((p_week - 1) + time '20:00') at time zone 'Africa/Lagos'
$$;
create function public.market_key(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(initcap(lower(regexp_replace(trim(coalesce(p, '')), '\s+', ' ', 'g'))), '')
$$;

create table public.throne_bids (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  market      text not null check (length(market) between 2 and 60),
  week_start  date not null,
  amount_kobo bigint not null check (amount_kobo between 10000 and 100000000),
  status      text not null default 'open' check (status in ('open', 'won', 'lost', 'paid', 'lapsed', 'cancelled')),
  reference   text unique,
  won_at      timestamptz,
  paid_at     timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (merchant_id, market, week_start)
);
create index on public.throne_bids (market, week_start, amount_kobo desc);
alter table public.throne_bids enable row level security;
create policy throne_bids_member_read on public.throne_bids for select to authenticated using (public.is_member(merchant_id));
grant select on public.throne_bids to authenticated;
grant all on public.throne_bids to service_role;

create table public.market_spotlight (
  week_start  date primary key,
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  reason      text,
  created_at  timestamptz not null default now()
);
alter table public.market_spotlight enable row level security;
grant all on public.market_spotlight to service_role;

-- Can this store bid for the Throne? (Shown to the seller, checked again on every bid.)
create function public.throne_eligibility(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.merchants where id = p_merchant),
  d as (select count(distinct e.order_id) n from public.order_events e where e.merchant_id = p_merchant and e.status = 'delivered')
  select jsonb_build_object(
    'verified', public.store_verified(p_merchant),
    'open', public.store_ready(p_merchant),
    'delivered', (select n from d),
    'enough_deliveries', (select n >= 5 from d),
    'rested', (select count(*) from public.throne_bids b where b.merchant_id = p_merchant and b.status = 'paid'
                  and b.week_start in (public.lagos_week(), public.lagos_week() - 7)) < 2,
    'markets', (select to_jsonb(array_remove(array[public.market_key(m.market), public.market_key(m.city)], null)) from m),
    'min_bid_kobo', (select (value #>> '{}')::bigint from public.platform_settings where key = 'throne_min_bid_kobo'),
    'week', public.lagos_week() + 7,
    'closes', public.throne_bidding_closes(public.lagos_week() + 7)
  ) || jsonb_build_object('ok', public.store_verified(p_merchant) and public.store_ready(p_merchant)
                                 and (select n >= 5 from d)
                                 and (select count(*) from public.throne_bids b where b.merchant_id = p_merchant and b.status = 'paid'
                  and b.week_start in (public.lagos_week(), public.lagos_week() - 7)) < 2)
  -- Only the store's own team (and Woriki's scheduler and admins) can see this.
  where public.is_member(p_merchant) or public.plan_exempt()
$$;

-- Bid (or raise your bid) for next week's crown in your market.
create function public.place_throne_bid(p_merchant uuid, p_market text, p_amount_kobo bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_week date := public.lagos_week() + 7; v_market text := public.market_key(p_market); v_e jsonb; v_min bigint; v_top bigint; v_mine public.throne_bids;
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  if not public.setting_on('throne_open') then raise exception 'throne_closed' using errcode = 'P0001'; end if;
  if now() >= public.throne_bidding_closes(v_week) then raise exception 'bidding_closed' using errcode = 'P0001'; end if;
  v_e := public.throne_eligibility(p_merchant);
  if not (v_e ->> 'ok')::boolean then raise exception 'not_eligible' using errcode = 'P0001'; end if;
  if v_market is null or not (v_e -> 'markets') ? v_market then raise exception 'not_your_market' using errcode = 'P0001'; end if;
  v_min := (v_e ->> 'min_bid_kobo')::bigint;
  if p_amount_kobo is null or p_amount_kobo < v_min or p_amount_kobo % 100 <> 0 then raise exception 'bid_too_low' using errcode = 'P0001'; end if;
  select * into v_mine from public.throne_bids where merchant_id = p_merchant and market = v_market and week_start = v_week for update;
  if found and p_amount_kobo <= v_mine.amount_kobo then raise exception 'raise_only' using errcode = 'P0001'; end if;
  insert into public.throne_bids (merchant_id, market, week_start, amount_kobo)
  values (p_merchant, v_market, v_week, p_amount_kobo)
  on conflict (merchant_id, market, week_start) do update set amount_kobo = excluded.amount_kobo, updated_at = now();
  select max(amount_kobo) into v_top from public.throne_bids where market = v_market and week_start = v_week and status = 'open';
  return jsonb_build_object('market', v_market, 'week', v_week, 'your_bid_kobo', p_amount_kobo, 'top_bid_kobo', v_top, 'leading', v_top = p_amount_kobo);
end $$;

-- The board for next week: the top bid and how many stores bid, per market (never who).
create function public.throne_board(p_market text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'market', public.market_key(p_market), 'week', public.lagos_week() + 7, 'closes', public.throne_bidding_closes(public.lagos_week() + 7),
    'top_bid_kobo', (select max(amount_kobo) from public.throne_bids where market = public.market_key(p_market) and week_start = public.lagos_week() + 7 and status = 'open'),
    'bidders', (select count(*) from public.throne_bids where market = public.market_key(p_market) and week_start = public.lagos_week() + 7 and status = 'open'),
    'min_bid_kobo', (select (value #>> '{}')::bigint from public.platform_settings where key = 'throne_min_bid_kobo'))
$$;

-- Sunday 8pm: the highest eligible bid in each market wins; the rest lose. The winner has 24 hours to pay.
create function public.close_throne_bidding() returns int
language plpgsql security definer set search_path = '' as $$
declare v_week date := public.lagos_week() + 7; r record; v_n int := 0;
begin
  if not public.is_service_role() and session_user not in ('postgres', 'supabase_admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in
    select distinct on (b.market) b.id, b.merchant_id, b.market, b.amount_kobo
      from public.throne_bids b
     where b.week_start = v_week and b.status = 'open' and (public.throne_eligibility(b.merchant_id) ->> 'ok')::boolean
     order by b.market, b.amount_kobo desc, b.updated_at
  loop
    update public.throne_bids set status = 'won', won_at = now(), updated_at = now() where id = r.id;
    perform public.notify_store(r.merchant_id, 'You won the Throne in ' || r.market,
      'Pay within 24 hours to wear the crown next week. Open Market & Pro to pay.', 'info', '/app/grow#throne', 'Pay now');
    v_n := v_n + 1;
  end loop;
  update public.throne_bids set status = 'lost', updated_at = now() where week_start = v_week and status = 'open';
  return v_n;
end $$;

-- Hourly: a crown not paid within 24 hours lapses.
create function public.lapse_unpaid_thrones() returns int
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  update public.throne_bids set status = 'lapsed', updated_at = now()
   where status = 'won' and won_at < now() - interval '24 hours';
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- The checkout server: the winner's payment (the amount is the bid, never the browser's).
create function public.start_throne_payment(p_bid uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.throne_bids;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into b from public.throne_bids where id = p_bid for update;
  if not found or b.status <> 'won' or b.won_at < now() - interval '24 hours' then raise exception 'not_payable' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.merchant_members mm where mm.merchant_id = b.merchant_id and mm.user_id = p_user and mm.role = 'owner') then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if b.reference is null then
    update public.throne_bids set reference = 'THR-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)) where id = b.id returning * into b;
  end if;
  return jsonb_build_object('reference', b.reference, 'amount_kobo', b.amount_kobo, 'market', b.market, 'merchant_id', b.merchant_id);
end $$;

-- The payment webhook: paid in full, the crown is on.
create function public.pay_throne(p_reference text, p_amount_kobo bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare b public.throne_bids;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into b from public.throne_bids where reference = p_reference for update;
  if not found then return 'not_found'; end if;
  if b.status = 'paid' then return 'already_paid'; end if;
  if p_amount_kobo < b.amount_kobo then return 'short'; end if;
  update public.throne_bids set status = 'paid', paid_at = now(), updated_at = now() where id = b.id;
  perform public.notify_store(b.merchant_id, 'You wear the crown in ' || b.market,
    'Your store sits on the Throne in ' || b.market || ' on Woriki Market from Monday to Sunday.', 'info', '/market', 'See Market');
  return 'paid';
end $$;

-- This week's crowns, for the Market page.
create function public.throne_current() returns table (market text, slug text, name text, logo_path text, tagline text, kind text, city text)
language sql stable security definer set search_path = '' as $$
  select b.market, m.slug, m.name, m.logo_path, m.tagline, m.kind, m.city
    from public.throne_bids b join public.merchants m on m.id = b.merchant_id
   where b.week_start = public.lagos_week() and b.status = 'paid' and public.store_ready(m.id) and public.store_verified(m.id)
$$;

-- Monday: the free Spotlight goes to last week's strongest real growth.
create function public.pick_spotlight() returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_week date := public.lagos_week(); v_id uuid;
  v_to timestamptz := v_week::timestamp at time zone 'Africa/Lagos';
  v_from timestamptz := (v_week - 7)::timestamp at time zone 'Africa/Lagos';
  v_prev timestamptz := (v_week - 14)::timestamp at time zone 'Africa/Lagos';
begin
  if exists (select 1 from public.market_spotlight where week_start = v_week) then
    return (select merchant_id from public.market_spotlight where week_start = v_week);
  end if;
  select m.id into v_id
    from public.merchants m
   where m.listed and public.store_ready(m.id) and public.store_verified(m.id)
     and not exists (select 1 from public.market_spotlight s where s.merchant_id = m.id and s.week_start > v_week - 28)
     and exists (select 1 from public.orders o where o.merchant_id = m.id and o.paid_at >= v_from and o.paid_at < v_to)
   order by (select count(*) from public.orders o where o.merchant_id = m.id and o.paid_at >= v_from and o.paid_at < v_to)
          - (select count(*) from public.orders o where o.merchant_id = m.id and o.paid_at >= v_prev and o.paid_at < v_from) desc,
            (select count(distinct e.order_id) from public.order_events e where e.merchant_id = m.id and e.status = 'delivered' and e.created_at >= v_from and e.created_at < v_to) desc,
            m.created_at
   limit 1;
  if v_id is not null then
    insert into public.market_spotlight (week_start, merchant_id, reason) values (v_week, v_id, 'Strongest growth last week');
    perform public.notify_store(v_id, 'You are in the Woriki Spotlight this week',
      'Your store grew the most last week, so Woriki features it on the Market page and on its own pages, free.', 'info', '/market', 'See Market');
  end if;
  return v_id;
end $$;

create function public.spotlight_current() returns table (slug text, name text, logo_path text, tagline text, market text, city text, kind text, reason text)
language sql stable security definer set search_path = '' as $$
  select m.slug, m.name, m.logo_path, m.tagline, m.market, m.city, m.kind, s.reason
    from public.market_spotlight s join public.merchants m on m.id = s.merchant_id
   where s.week_start = public.lagos_week() and public.store_ready(m.id) and m.listed
$$;

-- Woriki Control: every bid this week and next, highest first.
create function public.admin_throne(p_week date default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'store', m.name, 'slug', m.slug, 'market', b.market, 'week', b.week_start,
            'amount_kobo', b.amount_kobo, 'status', b.status, 'paid_at', b.paid_at, 'created_at', b.created_at) order by b.week_start desc, b.market, b.amount_kobo desc)
     from public.throne_bids b join public.merchants m on m.id = b.merchant_id
    where b.week_start >= coalesce(p_week, public.lagos_week())), '[]'::jsonb);
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('woriki-throne-close', '0 19 * * 0', 'select public.close_throne_bidding()');      -- Sunday 20:00 Lagos
    perform cron.schedule('woriki-throne-lapse', '10 * * * *', 'select public.lapse_unpaid_thrones()');
    perform cron.schedule('woriki-spotlight', '5 23 * * 0', 'select public.pick_spotlight()');               -- Monday 00:05 Lagos
  end if;
end $$;

revoke all on function public.lagos_week(timestamptz), public.throne_bidding_closes(date), public.market_key(text),
  public.throne_eligibility(uuid), public.place_throne_bid(uuid, text, bigint), public.throne_board(text),
  public.close_throne_bidding(), public.lapse_unpaid_thrones(), public.start_throne_payment(uuid, uuid), public.pay_throne(text, bigint),
  public.throne_current(), public.pick_spotlight(), public.spotlight_current(), public.admin_throne(date)
  from public, anon, authenticated;
grant execute on function public.throne_board(text), public.throne_current(), public.spotlight_current() to anon, authenticated, service_role;
grant execute on function public.lagos_week(timestamptz), public.throne_bidding_closes(date), public.market_key(text) to anon, authenticated;
grant execute on function public.throne_eligibility(uuid), public.place_throne_bid(uuid, text, bigint), public.admin_throne(date) to authenticated;
grant execute on function public.close_throne_bidding(), public.lapse_unpaid_thrones(), public.start_throne_payment(uuid, uuid),
  public.pay_throne(text, bigint), public.pick_spotlight(), public.throne_eligibility(uuid), public.lagos_week(timestamptz),
  public.throne_bidding_closes(date), public.market_key(text) to service_role;

select 'migration 37 ok' as done;
