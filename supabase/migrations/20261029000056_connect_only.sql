-- "Bachs Connect only": Woriki never takes in a buyer's money for a store.
--
-- With the switch on (it starts on), card and transfer checkout opens only for
-- a store whose own Bachs account is active (payouts plus card or transfer
-- collection). Bachs takes the payment into that account and splits off
-- Woriki's fee and any Woriki Delivery fee itself. Any other store takes its
-- orders on WhatsApp and is paid by the buyer directly; Woriki is not part of
-- that payment. Money Woriki already holds for a store can still be withdrawn.
-- Woriki Control → Settings turns it off (logged), e.g. for sandbox tests.

alter table public.platform_settings drop constraint platform_settings_key_check;
alter table public.platform_settings add constraint platform_settings_key_check check (key in
  ('signups_open', 'checkout_open', 'market_open', 'woriki_delivery', 'delivery_markup', 'site_banner',
   'throne_open', 'throne_min_bid_kobo', 'featured_week_kobo', 'featured_max', 'connect_only'));
insert into public.platform_settings (key, value) values ('connect_only', 'true') on conflict (key) do nothing;

-- Can buyers pay this store online? Safe for anyone to ask: it is what the store page shows.
create function public.store_pays_online(p_merchant_slug text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not public.setting_on('connect_only') or public.checkout_account(p_merchant_slug) is not null
$$;
revoke all on function public.store_pays_online(text) from public;
grant execute on function public.store_pays_online(text) to anon, authenticated;

create or replace function public.allow_checkout(p_merchant_slug text, p_ip_hash text, p_channel text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid; v_status text;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select id, status into v_id, v_status from public.merchants where slug = p_merchant_slug;
  if v_id is null then return 'ok'; end if;   -- checkout() answers 'merchant_not_found'
  if v_status <> 'active' then return 'store_not_open'; end if;
  if not public.setting_on('checkout_open') then return 'checkout_paused'; end if;
  if p_channel = 'web' and not public.store_ready(v_id) then return 'store_not_open'; end if;
  -- No store's money comes through Woriki: online payment needs the store's own active Bachs account.
  if not public.store_pays_online(p_merchant_slug) then return 'pay_on_whatsapp'; end if;
  if p_ip_hash is not null then
    if (select count(*) from public.checkout_attempts where ip_hash = p_ip_hash and created_at > now() - interval '30 minutes') >= 10 then
      return 'too_many_checkouts';
    end if;
    insert into public.checkout_attempts (ip_hash, merchant_id) values (p_ip_hash, v_id);
  end if;
  return 'ok';
end $$;

select 'migration 56 ok' as done;
