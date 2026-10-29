-- K3 Invite a seller.
--
-- From Woriki Control, the team types a seller's business name, market, city,
-- WhatsApp number and email. Woriki emails them a personal link
-- (woriki.app/join/CODE, also copyable for WhatsApp). Opening it, they sign in
-- with their own email and a code, and the store set-up is already filled in.
-- They are the real owner: their own account, their own data, and their store
-- can take a Pro offer place. Because Woriki invited it, the store is approved
-- when they open it with the email it was sent to. Invites last 30 days and
-- can be resent or cancelled; every step is in the audit log.

create table public.seller_invites (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  business_name text not null check (char_length(business_name) between 2 and 80),
  market        text check (char_length(market) <= 80),
  city          text check (char_length(city) <= 80),
  whatsapp      text check (whatsapp ~ '^\+?[0-9]{10,15}$'),
  email         text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  note          text check (char_length(note) <= 300),
  created_by    uuid references auth.users (id) on delete set null,
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '30 days',
  used_at       timestamptz,
  merchant_id   uuid references public.merchants (id) on delete set null,
  cancelled_at  timestamptz
);
create unique index seller_invites_one_open on public.seller_invites (lower(email)) where used_at is null and cancelled_at is null;
alter table public.seller_invites enable row level security;
revoke all on public.seller_invites from anon, authenticated;
grant all on public.seller_invites to service_role;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'buyer_message', 'store_message', 'tester_feedback', 'seller_invite'));

create function public.seller_invite_link(p_code text) returns text language sql immutable set search_path = '' as $$
  select 'https://woriki.app/join/' || p_code
$$;

create function public.send_seller_invite(i public.seller_invites) returns void
language sql security definer set search_path = '' as $$
  select public.enqueue_notification('seller_invite', 'seller_invite:' || i.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
    null, null, null, i.email,
    jsonb_build_object('business', i.business_name, 'market', i.market, 'city', i.city, 'link', public.seller_invite_link(i.code), 'until', i.expires_at))
$$;

create function public.admin_invite_seller(p_business text, p_market text, p_city text, p_whatsapp text, p_email text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.seller_invites; v_email text := lower(trim(coalesce(p_email, ''))); v_wa text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '[\s().-]', '', 'g'), '');
begin
  perform public.admin_guard();
  if length(trim(coalesce(p_business, ''))) < 2 then raise exception 'business_required' using errcode = '22023'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email' using errcode = '22023'; end if;
  if v_wa is not null and v_wa !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  if exists (select 1 from auth.users u join public.merchant_members mm on mm.user_id = u.id and mm.role = 'owner' where lower(u.email) = v_email) then
    raise exception 'already_a_seller' using errcode = 'P0001';
  end if;
  insert into public.seller_invites (code, business_name, market, city, whatsapp, email, note, created_by)
  values (replace(gen_random_uuid()::text, '-', ''), trim(p_business), nullif(trim(coalesce(p_market, '')), ''), nullif(trim(coalesce(p_city, '')), ''),
          v_wa, v_email, nullif(left(trim(coalesce(p_note, '')), 300), ''), auth.uid())
  returning * into i;
  perform public.send_seller_invite(i);
  perform public.admin_log('seller.invite', 'seller_invite', i.id::text, 'Invited ' || i.business_name || ' (' || i.email || ')',
    null, jsonb_build_object('business', i.business_name, 'email', i.email), i.note, false);
  return jsonb_build_object('id', i.id, 'link', public.seller_invite_link(i.code));
exception when unique_violation then
  raise exception 'already_invited' using errcode = 'P0001';
end $$;

create function public.admin_seller_invites(p_size int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'total', (select count(*) from public.seller_invites),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select i.id, i.business_name, i.market, i.city, i.whatsapp, i.email, i.note, i.created_at, i.expires_at, i.used_at, i.merchant_id,
             public.seller_invite_link(i.code) as link,
             case when i.used_at is not null then 'joined' when i.cancelled_at is not null then 'cancelled' when i.expires_at < now() then 'expired' else 'waiting' end as status,
             m.name as store, m.slug
        from public.seller_invites i left join public.merchants m on m.id = i.merchant_id
       order by i.created_at desc
       limit least(greatest(coalesce(p_size, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

create function public.admin_seller_invite_action(p_id uuid, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.seller_invites;
begin
  perform public.admin_guard();
  select * into i from public.seller_invites where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.used_at is not null then raise exception 'already_joined' using errcode = 'P0001'; end if;
  if p_action = 'resend' then
    update public.seller_invites set expires_at = now() + interval '30 days', cancelled_at = null where id = p_id returning * into i;
    perform public.send_seller_invite(i);
  elsif p_action = 'cancel' then
    update public.seller_invites set cancelled_at = now() where id = p_id;
  else
    raise exception 'bad_value' using errcode = '22023';
  end if;
  perform public.admin_log('seller.invite_' || p_action, 'seller_invite', p_id::text, initcap(p_action) || ' invite to ' || i.business_name || ' (' || i.email || ')', null, null, null, false);
exception when unique_violation then
  raise exception 'already_invited' using errcode = 'P0001';
end $$;

-- The /join page: what the invite holds, with the email only hinted at.
create function public.seller_invite_info(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case
    when i.id is null then jsonb_build_object('state', 'not_found')
    when i.used_at is not null then jsonb_build_object('state', 'joined')
    when i.cancelled_at is not null or i.expires_at < now() then jsonb_build_object('state', 'expired')
    else jsonb_build_object('state', 'open', 'business', i.business_name, 'market', i.market, 'city', i.city, 'whatsapp', i.whatsapp,
      'email_hint', left(split_part(i.email, '@', 1), 2) || '•••@' || split_part(i.email, '@', 2), 'until', i.expires_at) end
  from (select 1) one left join public.seller_invites i on i.code = p_code
$$;

-- After the invited seller creates their store: link it and approve it, if they used the invited email.
create function public.accept_seller_invite(p_code text, p_merchant uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare i public.seller_invites; v_email text := (select lower(email) from auth.users where id = auth.uid());
begin
  if not public.is_owner(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into i from public.seller_invites where code = p_code for update;
  if not found or i.used_at is not null or i.cancelled_at is not null or i.expires_at < now() then return 'not_open'; end if;
  if v_email is distinct from i.email then return 'email_mismatch'; end if;
  update public.seller_invites set used_at = now(), merchant_id = p_merchant where id = i.id;
  update public.merchants set approval = 'approved', approved_at = now(), approval_note = null,
         city = coalesce(city, i.city), market = coalesce(market, i.market)
   where id = p_merchant and approval <> 'approved';
  return 'joined';
end $$;

revoke all on function public.seller_invite_link(text), public.send_seller_invite(public.seller_invites), public.admin_invite_seller(text, text, text, text, text, text),
  public.admin_seller_invites(int, int), public.admin_seller_invite_action(uuid, text), public.seller_invite_info(text), public.accept_seller_invite(text, uuid)
  from public, anon, authenticated;
grant execute on function public.admin_invite_seller(text, text, text, text, text, text), public.admin_seller_invites(int, int),
  public.admin_seller_invite_action(uuid, text), public.accept_seller_invite(text, uuid) to authenticated;
grant execute on function public.seller_invite_info(text) to anon, authenticated;

select 'migration 60 ok' as done;
