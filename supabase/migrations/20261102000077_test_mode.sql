-- Test mode (2 Nov), while invited testers try Woriki before launch.
-- 1. A switch in Woriki Control (Switches → Test mode), on from the start. While it is on,
--    every new order is marked as a test, online payments run on Bachs's sandbox (practice
--    money, nothing is charged) and couriers can only be booked with a Shipbubble test key,
--    so no real rider is ever sent.
-- 2. Practice payments only in test mode: with the sandbox payment key and test mode off,
--    online checkout closes and orders go to the store to be paid directly, so a real buyer
--    never "pays" with practice money.
-- 3. With the live payment key, Woriki's servers switch test mode off within a minute
--    ('payments_live', which only they can write), and it cannot be turned back on.

alter table public.platform_settings drop constraint platform_settings_key_check;
alter table public.platform_settings add constraint platform_settings_key_check check (key in
  ('signups_open', 'checkout_open', 'market_open', 'woriki_delivery', 'delivery_markup', 'site_banner',
   'throne_open', 'throne_min_bid_kobo', 'featured_week_kobo', 'featured_max', 'connect_only',
   'test_mode', 'payments_live'));
insert into public.platform_settings (key, value) values ('test_mode', 'true'), ('payments_live', 'false')
on conflict (key) do nothing;

-- A missing row counts as off here (setting_on counts a missing row as on).
create function public.setting_true(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'true'::jsonb from public.platform_settings where key = p_key), false)
$$;

create function public.test_mode_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.setting_true('test_mode') and not public.setting_true('payments_live')
$$;
revoke all on function public.setting_true(text), public.test_mode_on() from public;
grant execute on function public.setting_true(text), public.test_mode_on() to anon, authenticated, service_role;

-- Founders cannot fake the payment mode, nor turn test mode on once payments are live.
create function public.guard_test_settings() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Signed-in users only (Woriki Control); Woriki's servers and the SQL editor are not checked here.
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if new.key = 'payments_live' and new.value is distinct from old.value then
    raise exception 'set_by_server' using errcode = '42501';
  end if;
  if new.key = 'test_mode' and new.value = 'true'::jsonb and public.setting_true('payments_live') then
    raise exception 'payments_live' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger platform_settings_guard_test before update on public.platform_settings
  for each row execute function public.guard_test_settings();

-- Woriki's servers report which payment key they hold (every minute, from the email job).
create function public.sync_payments_mode(p_live boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.platform_settings set value = to_jsonb(p_live), updated_at = now()
   where key = 'payments_live' and value is distinct from to_jsonb(p_live);
  if p_live then
    update public.platform_settings set value = 'false'::jsonb, updated_at = now()
     where key = 'test_mode' and value is distinct from 'false'::jsonb;
  end if;
end $$;
revoke all on function public.sync_payments_mode(boolean) from public, anon, authenticated;
grant execute on function public.sync_payments_mode(boolean) to service_role;

-- Orders placed in test mode are marked, for good: the dashboard and tracking page say so.
alter table public.orders add column test boolean not null default false;
create function public.mark_test_order() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then new.test := public.test_mode_on(); else new.test := old.test; end if;
  return new;
end $$;
create trigger orders_mark_test before insert or update of test on public.orders
  for each row execute function public.mark_test_order();

-- The tracking page: is this a test order? Only for someone who has the order's link.
create function public.order_is_test(p_tracking_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select o.test from public.orders o where o.tracking_token = p_tracking_token), false)
$$;
revoke all on function public.order_is_test(text) from public;
grant execute on function public.order_is_test(text) to anon, authenticated;

-- Online payment: practice money only in test mode, real money only with the live key.
create or replace function public.store_pays_online(p_merchant_slug text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (public.test_mode_on() or public.setting_true('payments_live'))
     and (not public.setting_on('connect_only') or public.checkout_account(p_merchant_slug) is not null)
$$;
