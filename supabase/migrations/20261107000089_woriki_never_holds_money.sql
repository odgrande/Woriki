-- Woriki never holds a store's money, by rule, not by a switch (7 Nov).
-- Until now this rested on the "connect_only" setting: switched off in Woriki Control, stores
-- without their own Bachs account would have been paid into Woriki's account, with Woriki
-- holding their money until it paid them out. Now a store's online payment always needs the
-- store's own active payment account; without it the buyer orders on WhatsApp and pays the
-- store directly. The setting stays on for good and cannot be switched off.
-- Money Woriki already holds from early orders can still be withdrawn as before.

create or replace function public.store_pays_online(p_merchant_slug text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (public.test_mode_on() or public.setting_true('payments_live'))
     and public.checkout_account(p_merchant_slug) is not null
$$;

insert into public.platform_settings (key, value) values ('connect_only', 'true')
on conflict (key) do update set value = 'true';

create function public.guard_never_hold_money() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.key = 'connect_only' and new.value is distinct from 'true'::jsonb then
    raise exception 'woriki_never_holds_money' using errcode = '42501',
      hint = 'Stores are paid into their own payment accounts only. Woriki never takes in a store''s money.';
  end if;
  return new;
end $$;
create trigger platform_settings_never_hold_money before insert or update on public.platform_settings
  for each row execute function public.guard_never_hold_money();
revoke all on function public.guard_never_hold_money() from public, anon, authenticated;
