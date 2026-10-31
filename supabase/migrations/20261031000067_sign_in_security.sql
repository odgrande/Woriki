-- Sign-in security (asked 31 Oct): someone who gets into a seller's email must
-- not be able to take their money or their store.
-- * Authenticator app (two-step sign-in): optional for signing in. Once a seller
--   sets it up, every sign-in asks for the 6-digit code (the website checks the
--   session level, aal2).
-- * Required for money and danger actions, whoever calls them: bank account
--   changes, withdrawals, store deletion, adding staff and changing what staff
--   may do. Woriki's own servers (service role)
--   check the code themselves before acting.
-- * New sign-in alerts: each new sign-in to a seller's account is recorded and
--   the seller is told by email and on their phone, with the device and time.
-- * Recent sign-ins: the seller sees them in Settings and can sign out every
--   other device (the website does that through Supabase sign-out "others").

-- The caller signed in with their authenticator code, or is Woriki itself.
create function public.need_strong_sign_in() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if public.is_service_role() then return; end if;
  if coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'needs_authenticator' using errcode = '42501',
      hint = 'Set up your authenticator app in Settings, or type its code, to do this.';
  end if;
end $$;
revoke all on function public.need_strong_sign_in() from public, anon;
grant execute on function public.need_strong_sign_in() to authenticated, service_role;

-- Every money and danger action checks it first. The live definitions are
-- changed in place (the first "begin" gets the check), so nothing else changes.
do $$
declare
  r record;
  def text;
  fixed text;
  total int := 0;
  fns text[] := array['request_store_deletion', 'payout_bank_confirm', 'payout_withdraw_begin', 'payout_withdraw_confirm',
                      'invite_staff', 'set_staff_permissions'];
  fn text;
begin
  foreach fn in array fns loop
    for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = fn loop
      def := pg_get_functiondef(r.oid);
      fixed := regexp_replace(def, '\n(\s*)begin\M', E'\n\\1begin\n\\1  perform public.need_strong_sign_in();', 'i');
      if fixed = def then raise exception 'no begin found in %', fn; end if;
      execute fixed;
      total := total + 1;
    end loop;
  end loop;
  if total < array_length(fns, 1) then raise exception 'expected at least % functions, changed %', array_length(fns, 1), total; end if;
end $$;

-- Sign-ins: one row per session, written when the website opens with it.
create table public.sign_ins (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  session_id uuid not null,
  device     text not null default 'A browser' check (length(device) <= 80),
  ip         text check (length(ip) <= 64),
  created_at timestamptz not null default now(),
  unique (user_id, session_id)
);
create index on public.sign_ins (user_id, created_at desc);
alter table public.sign_ins enable row level security;
grant all on public.sign_ins to service_role;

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
  'new_sign_in'));

-- The website calls this when it opens with a session. A seller's second and later
-- sign-ins (not the very first) are emailed and sent to their phones.
create function public.record_sign_in(p_device text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_session uuid;
  v_ip text;
  v_email text;
  v_new boolean;
begin
  if v_user is null then return; end if;
  begin v_session := (auth.jwt() ->> 'session_id')::uuid; exception when others then return; end;
  if v_session is null then return; end if;
  begin
    v_ip := split_part(coalesce(current_setting('request.headers', true)::json ->> 'cf-connecting-ip',
                                current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1);
  exception when others then v_ip := null; end;
  insert into public.sign_ins (user_id, session_id, device, ip)
  values (v_user, v_session, left(coalesce(nullif(trim(p_device), ''), 'A browser'), 80), nullif(trim(v_ip), ''))
  on conflict (user_id, session_id) do nothing
  returning true into v_new;
  if not coalesce(v_new, false) then return; end if;
  -- Sellers only, and not their very first sign-in.
  if not exists (select 1 from public.merchant_members mm where mm.user_id = v_user) then return; end if;
  if not exists (select 1 from public.sign_ins s where s.user_id = v_user and s.session_id <> v_session) then return; end if;
  select u.email into v_email from auth.users u where u.id = v_user;
  perform public.enqueue_notification('new_sign_in', 'signin:' || v_session, null, null, null, v_email,
    jsonb_build_object('user_id', v_user, 'device', left(coalesce(nullif(trim(p_device), ''), 'A browser'), 80),
                       'ip', nullif(trim(v_ip), ''), 'signed_in_at', now()));
end $$;

-- The signed-in person's last 20 sign-ins, newest first; the IP shortened.
create function public.my_sign_ins() returns table (device text, ip text, created_at timestamptz, this_device boolean)
language sql stable security definer set search_path = '' as $$
  select s.device,
         case when s.ip ~ '^\d+\.\d+\.\d+\.\d+$' then regexp_replace(s.ip, '\.\d+\.\d+$', '.x.x') else left(s.ip, 12) end,
         s.created_at,
         s.session_id::text = (auth.jwt() ->> 'session_id')
    from public.sign_ins s
   where s.user_id = auth.uid()
   order by s.created_at desc
   limit 20
$$;

revoke all on function public.record_sign_in(text), public.my_sign_ins() from public, anon;
grant execute on function public.record_sign_in(text), public.my_sign_ins() to authenticated;

-- Phone alerts: a new sign-in goes to that person's own phones.
create or replace function public.push_targets(p_notification bigint) returns table (endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with n as (
    update public.notifications x set pushed_at = now()
     where x.id = p_notification and x.pushed_at is null
       and x.kind in ('new_order', 'order_update', 'low_stock', 'wholesale_request', 'store_message', 'new_sign_in')
    returning x.kind, x.merchant_id, x.order_id, x.data
  )
  select distinct s.endpoint, s.p256dh, s.auth
    from n join public.push_subscriptions s on
      (n.kind = 'new_sign_in' and s.user_id = (n.data ->> 'user_id')::uuid)
      or (n.kind = 'order_update' and s.order_id = n.order_id and public.is_pro(n.merchant_id))
      or (n.kind not in ('order_update', 'new_sign_in') and (n.kind = 'new_order' or public.is_pro(n.merchant_id)) and s.user_id in (
        select mm.user_id from public.merchant_members mm
         where mm.merchant_id = n.merchant_id
           and (mm.role = 'owner'
             or (public.is_pro(n.merchant_id) and mm.role = 'staff'
                 and (case n.kind when 'new_order' then 'orders' when 'low_stock' then 'stock' else 'buyers' end) = any(mm.permissions)))));
end $$;

-- Lost phone: an admin (after their own authenticator step) switches off a
-- seller's authenticator once Woriki has checked it is really them. The admin
-- function removes the factor; this checks the admin, finds the account and logs it.
create function public.admin_authenticator_reset(p_email text, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  perform public.admin_guard();
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_required'; end if;
  select u.id into v from auth.users u where lower(u.email) = lower(trim(p_email));
  if v is null then raise exception 'user_not_found'; end if;
  insert into public.admin_audit (admin_id, action, target_type, target_id, summary, reason)
  values (auth.uid(), 'authenticator_reset', 'user', v::text, 'Switched off the authenticator for ' || lower(trim(p_email)), trim(p_reason));
  return v;
end $$;
revoke all on function public.admin_authenticator_reset(text, text) from public, anon;
grant execute on function public.admin_authenticator_reset(text, text) to authenticated;

-- Sign-in records are kept for 12 months (the privacy policy says so).
do $$
begin
  perform cron.unschedule('woriki-sign-in-cleanup') where exists (select 1 from cron.job where jobname = 'woriki-sign-in-cleanup');
  perform cron.schedule('woriki-sign-in-cleanup', '40 2 * * *', $job$delete from public.sign_ins where created_at < now() - interval '12 months'$job$);
exception when others then
  raise warning 'sign-in cleanup schedule not created (%)', sqlerrm;
end $$;
