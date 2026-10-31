-- Authenticator for every store owner (asked 31 Oct, before launch on 1 Dec).
-- The hole it closes: a seller without an authenticator whose email is taken over.
-- The intruder could set up their OWN authenticator and then change where buyers pay.
-- * Owners must set one up to use the dashboard (website), so the real seller is first.
-- * Payment received needs the authenticator (owners and staff).
-- * Every authenticator added or removed is alerted by email and phone, found by
--   Woriki's own every-minute job (works even if the website is bypassed).
-- * 72-hour cooling period: after a new authenticator, the pay-to details, the
--   WhatsApp number and the bank account cannot change. A seller setting it up on the
--   day they joined is not held back.

-- Is this person inside the 72 hours after setting up an authenticator (not on joining day)?
create function public.authenticator_cooling(p_user uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.mfa_factors f join auth.users u on u.id = f.user_id
     where f.user_id = coalesce(p_user, auth.uid()) and f.status = 'verified'
       and f.updated_at > now() - interval '72 hours'
       and f.updated_at > u.created_at + interval '1 day')
$$;
revoke all on function public.authenticator_cooling(uuid) from public, anon;
grant execute on function public.authenticator_cooling(uuid) to authenticated, service_role;

create or replace function public.lock_payment_details() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if (old.pay_note is not null and new.pay_note is distinct from old.pay_note)
     or (old.whatsapp_phone is not null and new.whatsapp_phone is distinct from old.whatsapp_phone) then
    perform public.need_strong_sign_in();
    if public.authenticator_cooling() then raise exception 'authenticator_cooling' using errcode = '42501'; end if;
  end if;
  return new;
end $$;

create or replace function public.lock_invoice_pay_note() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if new.pay_note is not null
     and (tg_op = 'INSERT' or new.pay_note is distinct from old.pay_note)
     and new.pay_note is distinct from (select m.pay_note from public.merchants m where m.id = new.merchant_id) then
    perform public.need_strong_sign_in();
    if public.authenticator_cooling() then raise exception 'authenticator_cooling' using errcode = '42501'; end if;
  end if;
  return new;
end $$;

-- Bank account: confirming one (signed in) or starting one (Woriki's server, for p_user).
-- Payment received: needs the authenticator code, for owners and staff alike.
do $$
declare r record; def text; fixed text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('payout_bank_confirm', 'payout_bank_begin', 'confirm_direct_payment') loop
    def := pg_get_functiondef(r.oid);
    fixed := regexp_replace(def, '\n(\s*)begin\M',
      case r.proname
        when 'payout_bank_confirm' then E'\n\\1begin\n\\1  if public.authenticator_cooling() then raise exception ''authenticator_cooling'' using errcode = ''42501''; end if;'
        when 'payout_bank_begin' then E'\n\\1begin\n\\1  if public.authenticator_cooling(p_user) then raise exception ''authenticator_cooling'' using errcode = ''42501''; end if;'
        else E'\n\\1begin\n\\1  perform public.need_strong_sign_in();'
      end, 'i');
    if fixed = def then raise exception 'no begin found in %', r.proname; end if;
    execute fixed;
  end loop;
end $$;

-- Authenticator added or removed: alerted by email and phone.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'buyer_message', 'store_message', 'tester_feedback', 'seller_invite', 'partner_application',
  'invoice_sent', 'invoice_reminder', 'seller_birthday', 'affiliate_application', 'affiliate_decision', 'affiliate_paid',
  'new_sign_in', 'authenticator_added', 'authenticator_removed'));

create table public.authenticator_seen (
  factor_id uuid primary key,
  user_id   uuid not null,
  seen_at   timestamptz not null default now()
);
alter table public.authenticator_seen enable row level security;
grant all on public.authenticator_seen to service_role;
-- The authenticators that exist today are known already: no alerts for them.
insert into public.authenticator_seen (factor_id, user_id)
select f.id, f.user_id from auth.mfa_factors f where f.status = 'verified' on conflict do nothing;

create function public.queue_authenticator_alerts() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  for r in select f.id, f.user_id, u.email from auth.mfa_factors f join auth.users u on u.id = f.user_id
            where f.status = 'verified' and not exists (select 1 from public.authenticator_seen s where s.factor_id = f.id) loop
    insert into public.authenticator_seen (factor_id, user_id) values (r.id, r.user_id) on conflict do nothing;
    perform public.enqueue_notification('authenticator_added', 'auth-added:' || r.id, null, null, null, r.email,
      jsonb_build_object('user_id', r.user_id, 'signed_in_at', now()));
    n := n + 1;
  end loop;
  for r in select s.factor_id, s.user_id, u.email from public.authenticator_seen s join auth.users u on u.id = s.user_id
            where not exists (select 1 from auth.mfa_factors f where f.id = s.factor_id and f.status = 'verified') loop
    delete from public.authenticator_seen where factor_id = r.factor_id;
    perform public.enqueue_notification('authenticator_removed', 'auth-removed:' || r.factor_id, null, null, null, r.email,
      jsonb_build_object('user_id', r.user_id, 'signed_in_at', now()));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.queue_authenticator_alerts() from public, anon, authenticated;
grant execute on function public.queue_authenticator_alerts() to service_role;

do $$
begin
  perform cron.unschedule('woriki-authenticator-alerts') where exists (select 1 from cron.job where jobname = 'woriki-authenticator-alerts');
  perform cron.schedule('woriki-authenticator-alerts', '* * * * *', 'select public.queue_authenticator_alerts()');
exception when others then
  raise warning 'authenticator alert schedule not created (%)', sqlerrm;
end $$;

-- Phone alerts for these go to that person's own phones, like sign-in alerts.
create or replace function public.push_targets(p_notification bigint) returns table (endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with n as (
    update public.notifications x set pushed_at = now()
     where x.id = p_notification and x.pushed_at is null
       and x.kind in ('new_order', 'order_update', 'low_stock', 'wholesale_request', 'store_message', 'new_sign_in', 'authenticator_added', 'authenticator_removed')
    returning x.kind, x.merchant_id, x.order_id, x.data
  )
  select distinct s.endpoint, s.p256dh, s.auth
    from n join public.push_subscriptions s on
      (n.kind in ('new_sign_in', 'authenticator_added', 'authenticator_removed') and s.user_id = (n.data ->> 'user_id')::uuid)
      or (n.kind = 'order_update' and s.order_id = n.order_id and public.is_pro(n.merchant_id))
      or (n.kind not in ('order_update', 'new_sign_in', 'authenticator_added', 'authenticator_removed')
          and (n.kind = 'new_order' or public.is_pro(n.merchant_id)) and s.user_id in (
        select mm.user_id from public.merchant_members mm
         where mm.merchant_id = n.merchant_id
           and (mm.role = 'owner'
             or (public.is_pro(n.merchant_id) and mm.role = 'staff'
                 and (case n.kind when 'new_order' then 'orders' when 'low_stock' then 'stock' else 'buyers' end) = any(mm.permissions)))));
end $$;
