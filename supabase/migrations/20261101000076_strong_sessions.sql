-- Security architecture review (1 Nov), before launch.
-- 1. The authenticator was required by the website only: someone with an owner's email
--    code could skip the website and change prices, buyers' details or store text straight
--    in the database. Now the database itself decides: an owner's session counts only after
--    the authenticator code (aal2), except in the first 24 hours of a brand-new account (the
--    seller setting up their store). Staff who have no authenticator keep their (limited)
--    access; staff who set one up must use it. Payments, withdrawals and team changes
--    already needed the code.
-- 2. Price changes by staff need the code too, and nobody can change prices in the 72 hours
--    after a new authenticator, nor confirm payments, record invoice payments, add or change
--    staff or delete the store (the cooling period now covers them all).
-- 3. The cooling period starts when the authenticator was created (that date never moves).
-- 4. The WhatsApp number and pay-to details: setting them the first time is allowed only in
--    the set-up window or with the code; changing them always needs the code.
-- 5. Sign-ins are found by Woriki's own every-minute job as well, so signing in without the
--    website is still recorded and alerted.
-- 6. Phone alerts only go to the browsers' own push services.

create function public.has_authenticator(p_user uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.mfa_factors f where f.user_id = coalesce(p_user, auth.uid()) and f.status = 'verified')
$$;

-- Is this signed-in session strong enough for this member's role?
create function public.session_ok(p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_service_role()
      or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or (not public.has_authenticator()
          and (p_role = 'staff'
               or exists (select 1 from auth.users u where u.id = auth.uid() and u.created_at > now() - interval '24 hours')))
$$;

create or replace function public.is_owner(p_merchant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin()
      or (not public.is_blocked() and public.session_ok('owner') and exists (
            select 1 from public.merchant_members m join public.merchants x on x.id = m.merchant_id
             where m.merchant_id = p_merchant_id and m.user_id = auth.uid() and m.role = 'owner' and x.status <> 'banned'))
$$;

create or replace function public.is_member(p_merchant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_service_role()
      or public.is_platform_admin()
      or (not public.is_blocked() and exists (
            select 1 from public.merchant_members m join public.merchants x on x.id = m.merchant_id
             where m.merchant_id = p_merchant_id and m.user_id = auth.uid() and x.status <> 'banned'
               and public.session_ok(m.role::text)))
$$;

-- For the dashboard: does this person own a store at all (to ask for the authenticator
-- instead of offering to create a store)? Says nothing else.
create function public.owns_a_store() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchant_members m where m.user_id = auth.uid() and m.role = 'owner')
$$;

create or replace function public.authenticator_cooling(p_user uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.mfa_factors f join auth.users u on u.id = f.user_id
     where f.user_id = coalesce(p_user, auth.uid()) and f.status = 'verified'
       and f.created_at > now() - interval '72 hours'
       and f.created_at > u.created_at + interval '1 day')
$$;

create function public.need_settled_authenticator() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.is_service_role() then return; end if;
  if public.authenticator_cooling() then raise exception 'authenticator_cooling' using errcode = '42501'; end if;
end $$;

revoke all on function public.has_authenticator(uuid), public.session_ok(text), public.owns_a_store(), public.need_settled_authenticator() from public, anon;
grant execute on function public.has_authenticator(uuid), public.session_ok(text), public.owns_a_store(), public.need_settled_authenticator() to authenticated, service_role;

-- 2. Cooling period on the remaining money and team actions; Payment received by invoice needs the code.
do $$
declare r record; def text; fixed text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('confirm_direct_payment', 'record_invoice_payment', 'invite_staff', 'set_staff_permissions', 'request_store_deletion') loop
    def := pg_get_functiondef(r.oid);
    fixed := regexp_replace(def, '\n(\s*)begin\M',
      case when r.proname = 'record_invoice_payment'
        then E'\n\\1begin\n\\1  perform public.need_strong_sign_in();\n\\1  perform public.need_settled_authenticator();'
        else E'\n\\1begin\n\\1  perform public.need_settled_authenticator();' end, 'i');
    if fixed = def then raise exception 'no begin found in %', r.proname; end if;
    execute fixed;
  end loop;
end $$;

-- Prices (and download links): staff need the code; nobody during the cooling period.
create function public.price_change_check(p_merchant uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return; end if;
  if exists (select 1 from public.merchant_members m where m.merchant_id = p_merchant and m.user_id = auth.uid() and m.role = 'staff') then
    perform public.need_strong_sign_in();
  end if;
  perform public.need_settled_authenticator();
end $$;
create function public.lock_prices() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.retail_price_kobo is distinct from old.retail_price_kobo or new.wholesale_price_kobo is distinct from old.wholesale_price_kobo then
    perform public.price_change_check(new.merchant_id);
  end if;
  return new;
end $$;
create function public.lock_download_link() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.digital_url is distinct from old.digital_url then perform public.price_change_check(new.merchant_id); end if;
  return new;
end $$;
create trigger lock_prices before update of retail_price_kobo, wholesale_price_kobo on public.product_variants
  for each row execute function public.lock_prices();
create trigger lock_download_link before update of digital_url on public.products
  for each row execute function public.lock_download_link();
revoke all on function public.price_change_check(uuid) from public, anon;

-- 4. WhatsApp number and pay-to details.
create or replace function public.lock_payment_details() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if new.pay_note is distinct from old.pay_note or new.whatsapp_phone is distinct from old.whatsapp_phone then
    if (old.pay_note is not null and new.pay_note is distinct from old.pay_note)
       or (old.whatsapp_phone is not null and new.whatsapp_phone is distinct from old.whatsapp_phone) then
      perform public.need_strong_sign_in();
    elsif not public.session_ok('owner') then
      raise exception 'needs_authenticator' using errcode = '42501';
    end if;
    perform public.need_settled_authenticator();
  end if;
  return new;
end $$;

-- 5. Sign-ins found by Woriki's own job (auth.sessions), so the API route is alerted too.
create function public.queue_sign_in_alerts() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_new boolean;
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  for r in select s.id, s.user_id, s.created_at, left(coalesce(s.user_agent, 'A browser'), 80) as device, host(s.ip) as ip, u.email, u.created_at as joined
             from auth.sessions s join auth.users u on u.id = s.user_id
            where s.created_at > now() - interval '10 minutes'
              and exists (select 1 from public.merchant_members mm where mm.user_id = s.user_id)
              and not exists (select 1 from public.sign_ins x where x.user_id = s.user_id and x.session_id = s.id) loop
    insert into public.sign_ins (user_id, session_id, device, ip, created_at)
    values (r.user_id, r.id, r.device, r.ip, r.created_at)
    on conflict (user_id, session_id) do nothing
    returning true into v_new;
    if coalesce(v_new, false) and r.joined < now() - interval '10 minutes' then
      perform public.enqueue_notification('new_sign_in', 'signin:' || r.id, null, null, null, r.email,
        jsonb_build_object('user_id', r.user_id, 'device', r.device, 'ip', r.ip, 'signed_in_at', r.created_at));
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.queue_sign_in_alerts() from public, anon, authenticated;
grant execute on function public.queue_sign_in_alerts() to service_role;

do $$
begin
  perform cron.unschedule('woriki-sign-in-alerts') where exists (select 1 from cron.job where jobname = 'woriki-sign-in-alerts');
  perform cron.schedule('woriki-sign-in-alerts', '* * * * *', 'select public.queue_sign_in_alerts()');
exception when others then
  raise warning 'sign-in alert schedule not created (%)', sqlerrm;
end $$;

-- 6. Phone alerts: only the browsers' push services (no other address is ever called).
create function public.push_endpoint_ok(p_endpoint text) returns boolean
language sql immutable set search_path = '' as $$
  select p_endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.apple\.com)/'
$$;
alter table public.push_subscriptions add constraint push_endpoint_known check (public.push_endpoint_ok(endpoint)) not valid;

-- 7. Unfinished-store reminders counted days with today in UTC but the store's start in
--    Lagos time, so between midnight and 1am Lagos a reminder could be skipped. Lagos on both sides.
do $$
declare r record; def text; fixed text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'enqueue_finish_reminders' loop
    def := pg_get_functiondef(r.oid);
    fixed := replace(def, 'v_days := (now()::date - (r.created_at at time zone ''Africa/Lagos'')::date);',
                          'v_days := ((now() at time zone ''Africa/Lagos'')::date - (r.created_at at time zone ''Africa/Lagos'')::date);');
    if fixed = def then raise exception 'finish reminder day count not found'; end if;
    execute fixed;
  end loop;
end $$;
