-- Referrals and coupons, and tracking with just an order number.
--
-- Every store gets a referral link. A business that opens its store from
-- that link gets 20% off its first Pro payment. When that business pays for
-- Pro, the store that invited it gets a free month of Pro. Rewards are paid
-- on a real payment, so fake sign-ups earn nothing.
--
-- Coupons belong to one store and are applied on Woriki's side: the price
-- is still worked out in the database, never in the browser.

-- Short codes people can read out loud: no 0/O, 1/I/L.
create function public.new_code(p_len int) returns text language plpgsql volatile set search_path = '' as $$
declare a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; s text := '';
begin
  for i in 1..p_len loop s := s || substr(a, 1 + floor(random() * length(a))::int, 1); end loop;
  return s;
end $$;

alter table public.merchants
  add column referral_code text unique,
  add column referred_by uuid references public.merchants (id) on delete set null;

create function public.set_referral_code() returns trigger language plpgsql set search_path = '' as $$
declare c text;
begin
  if new.referral_code is null then
    loop
      c := public.new_code(6);
      exit when not exists (select 1 from public.merchants where referral_code = c);
    end loop;
    new.referral_code := c;
  end if;
  return new;
end $$;
create trigger merchants_referral_code before insert on public.merchants for each row execute function public.set_referral_code();

do $$
declare r record; c text;
begin
  for r in select id from public.merchants where referral_code is null loop
    loop
      c := public.new_code(6);
      exit when not exists (select 1 from public.merchants where referral_code = c);
    end loop;
    update public.merchants set referral_code = c where id = r.id;
  end loop;
end $$;
alter table public.merchants alter column referral_code set not null;

create table public.coupons (
  id           uuid primary key default gen_random_uuid(),
  merchant_id  uuid not null references public.merchants (id) on delete cascade,
  code         text not null unique,
  kind         text not null check (kind in ('percent_off', 'free_month')),
  percent      int check (percent between 1 and 90),
  reason       text not null check (reason in ('referral_welcome', 'referral_reward', 'woriki')),
  from_merchant uuid references public.merchants (id) on delete set null,   -- the referral it came from
  expires_at   timestamptz not null,
  reserved_ref text,              -- the Pro payment it is waiting on
  used_at      timestamptz,
  used_ref     text,
  created_at   timestamptz not null default now(),
  check ((kind = 'percent_off') = (percent is not null))
);
-- One reward per referred store, one welcome per store.
create unique index coupons_one_reward on public.coupons (from_merchant) where reason = 'referral_reward';
create unique index coupons_one_welcome on public.coupons (merchant_id) where reason = 'referral_welcome';
alter table public.coupons enable row level security;
grant select on public.coupons to authenticated;
grant all on public.coupons to service_role;
create policy coupons_owner_read on public.coupons for select to authenticated using (public.is_owner(merchant_id));

alter table public.plan_payments add column coupon_id uuid references public.coupons (id) on delete set null;

-- Public: who sent this invite. Only a store name, and only for a real code.
create function public.referral_info(p_code text)
returns table (name text, slug text, percent int)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, 20 from public.merchants m where m.referral_code = upper(trim(coalesce(p_code, '')))
$$;

-- Opening a store can carry an invite. Self-invites and unknown codes are ignored.
drop function public.create_merchant(text, text, text, text);
create function public.create_merchant(p_name text, p_slug text, p_whatsapp text default null, p_market text default null, p_referral text default null)
returns public.merchants
language plpgsql security definer set search_path = '' as $$
declare
  v_merchant public.merchants;
  v_owned int;
  v_slug text := lower(trim(p_slug));
  v_ref uuid;
begin
  if auth.uid() is null then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  select count(*) into v_owned from public.merchant_members where user_id = auth.uid() and role = 'owner';
  if v_owned >= 3 then
    raise exception 'too_many_stores' using errcode = 'P0001';
  end if;
  if v_slug !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' then
    raise exception 'invalid_slug' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if public.slug_is_reserved(v_slug) then
    raise exception 'slug_taken' using errcode = '23505';
  end if;
  -- A referral counts only for a first store, from someone else's store.
  if p_referral is not null and v_owned = 0 then
    select m.id into v_ref from public.merchants m
     where m.referral_code = upper(trim(p_referral))
       and not exists (select 1 from public.merchant_members mm where mm.merchant_id = m.id and mm.user_id = auth.uid());
  end if;
  begin
    insert into public.merchants (slug, name, whatsapp_phone, market, created_by, referred_by)
    values (v_slug, trim(p_name), nullif(public.normalise_phone(p_whatsapp), ''), nullif(trim(p_market), ''), auth.uid(), v_ref)
    returning * into v_merchant;
  exception when unique_violation then
    raise exception 'slug_taken' using errcode = '23505';
  end;
  insert into public.merchant_members (merchant_id, user_id, role) values (v_merchant.id, auth.uid(), 'owner');
  if v_ref is not null then
    insert into public.coupons (merchant_id, code, kind, percent, reason, from_merchant, expires_at)
    values (v_merchant.id, 'WK-' || public.new_code(8), 'percent_off', 20, 'referral_welcome', v_ref, now() + interval '90 days');
    perform public.enqueue_notification('referral_joined', 'referral_joined:' || v_merchant.id, v_ref, null, null, null,
      jsonb_build_object('joined', v_merchant.name));
  end if;
  return v_merchant;
end $$;

-- The owner's referral page: link, counts and coupons. No other store's details.
create function public.referral_summary(p_merchant uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  return (
    select jsonb_build_object(
      'code', m.referral_code,
      'joined', (select count(*) from public.merchants x where x.referred_by = m.id),
      'paid', (select count(*) from public.coupons c where c.merchant_id = m.id and c.reason = 'referral_reward'),
      'coupons', (select coalesce(jsonb_agg(jsonb_build_object(
          'code', c.code, 'kind', c.kind, 'percent', c.percent, 'reason', c.reason, 'expires_at', c.expires_at, 'used_at', c.used_at
        ) order by c.used_at nulls first, c.expires_at), '[]'::jsonb)
        from public.coupons c where c.merchant_id = m.id))
    from public.merchants m where m.id = p_merchant);
end $$;

-- Pro checkout, now with an optional percent-off coupon. The coupon is held
-- for this payment while its checkout is open (60 minutes).
drop function public.start_pro_payment(uuid, text, uuid);
create function public.start_pro_payment(p_merchant uuid, p_period text, p_user uuid, p_coupon text default null)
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

-- Paid: Pro on, the coupon spent, and the store that invited this one rewarded once.
create or replace function public.activate_pro(p_reference text, p_amount_kobo bigint)
returns text language plpgsql security definer set search_path = '' as $$
declare v public.plan_payments; v_until timestamptz; v_by uuid; v_name text;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v from public.plan_payments where reference = p_reference for update;
  if not found then return 'not_found'; end if;
  if v.status <> 'pending' then return 'already_' || v.status; end if;
  if p_amount_kobo <> v.amount_kobo then
    update public.plan_payments set status = 'mismatch' where id = v.id;
    return 'mismatch';
  end if;
  select greatest(coalesce(pro_until, now()), now()) + case v.period when 'year' then interval '1 year' else interval '1 month' end, referred_by, name
    into v_until, v_by, v_name from public.merchants where id = v.merchant_id;
  update public.merchants set plan = 'pro', pro_until = v_until where id = v.merchant_id;
  update public.plan_payments set status = 'paid', paid_at = now() where id = v.id;
  if v.coupon_id is not null then
    update public.coupons set used_at = now(), used_ref = v.reference where id = v.coupon_id and used_at is null;
  end if;
  -- At most 12 free months a year for one store, however many it invites.
  if v_by is not null and (select count(*) from public.coupons where merchant_id = v_by and reason = 'referral_reward' and created_at > now() - interval '1 year') < 12 then
    insert into public.coupons (merchant_id, code, kind, reason, from_merchant, expires_at)
    values (v_by, 'WK-' || public.new_code(8), 'free_month', 'referral_reward', v.merchant_id, now() + interval '1 year')
    on conflict do nothing;
    if found then
      perform public.enqueue_notification('referral_reward', 'referral_reward:' || v.merchant_id, v_by, null, null, null,
        jsonb_build_object('joined', v_name));
    end if;
  end if;
  return 'paid';
end $$;

-- The owner spends a free month: Pro for one more month, starting now or at the end of the current period.
create function public.redeem_free_month(p_merchant uuid, p_code text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare c public.coupons; m public.merchants; v_until timestamptz;
begin
  if not public.is_owner(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant for update;
  if m.enterprise or (m.plan = 'pro' and m.pro_until is null) then raise exception 'not_needed' using errcode = 'P0001'; end if;
  select * into c from public.coupons
   where merchant_id = p_merchant and code = upper(trim(coalesce(p_code, ''))) and kind = 'free_month' and used_at is null and expires_at > now()
   for update;
  if not found then raise exception 'coupon_invalid' using errcode = '22023'; end if;
  v_until := case when m.plan = 'pro' then greatest(m.pro_until, now()) else now() end + interval '1 month';
  update public.merchants set plan = 'pro', pro_until = v_until where id = p_merchant;
  update public.coupons set used_at = now(), used_ref = 'REDEEMED' where id = c.id;
  return v_until;
end $$;

-- Tracking with only an order number: where the order is, nothing personal.
-- No name, phone, address or items. Wrong numbers are counted per number and
-- per connection, so guessing numbers gets locked out.
alter table public.track_lookups add column ip_hash text;
create index on public.track_lookups (ip_hash, created_at) where ip_hash is not null;

create function public.request_ip_hash() returns text language sql stable set search_path = '' as $$
  select md5('woriki-track:' || ip) from (
    select nullif(trim(coalesce(
      (nullif(current_setting('request.headers', true), '')::json) ->> 'cf-connecting-ip',
      split_part((nullif(current_setting('request.headers', true), '')::json) ->> 'x-forwarded-for', ',', 1),
      '')), '') as ip) x
   where ip is not null
$$;

create function public.track_status(p_reference text)
returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ref text := upper(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9-]', '', 'g'));
  v_ip text := public.request_ip_hash();
  o public.orders;
begin
  if v_ref ~ '^[0-9A-F]{8}$' then v_ref := 'WRK-' || v_ref; end if;
  if v_ref !~ '^WRK-[0-9A-F]{8}$' then raise exception 'invalid_lookup' using errcode = '22023'; end if;
  if (select count(*) from public.track_lookups where reference = v_ref and not ok and created_at > now() - interval '1 hour') >= 5
     or (v_ip is not null and (select count(*) from public.track_lookups where ip_hash = v_ip and not ok and created_at > now() - interval '1 hour') >= 30) then
    raise exception 'too_many_attempts' using errcode = 'P0001';
  end if;
  select * into o from public.orders where reference = v_ref;
  insert into public.track_lookups (reference, ok, ip_hash) values (v_ref, found, v_ip);
  if o.id is null then return null; end if;
  return jsonb_build_object(
    'reference', o.reference,
    'status', o.status,
    'created_at', o.created_at,
    'eta', o.eta,
    'merchant', (select m.name from public.merchants m where m.id = o.merchant_id),
    'merchant_slug', (select m.slug from public.merchants m where m.id = o.merchant_id),
    'method', o.delivery ->> 'method',
    'courier', (select e.courier from public.order_events e where e.order_id = o.id and e.courier is not null order by e.created_at desc limit 1),
    'events', (select coalesce(jsonb_agg(jsonb_build_object('status', e.status, 'at', e.created_at) order by e.created_at desc), '[]'::jsonb)
                 from public.order_events e where e.order_id = o.id));
end $$;

-- The full lookup (number + last 4 phone digits) also counts per connection now.
create or replace function public.track_lookup(p_reference text, p_phone_last4 text)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ref text := upper(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9-]', '', 'g'));
  v_ip text := public.request_ip_hash();
  v_token text;
begin
  if v_ref ~ '^[0-9A-F]{8}$' then v_ref := 'WRK-' || v_ref; end if;
  if v_ref !~ '^WRK-[0-9A-F]{8}$' or coalesce(p_phone_last4, '') !~ '^[0-9]{4}$' then
    raise exception 'invalid_lookup' using errcode = '22023';
  end if;
  if (select count(*) from public.track_lookups where reference = v_ref and not ok and created_at > now() - interval '1 hour') >= 5
     or (v_ip is not null and (select count(*) from public.track_lookups where ip_hash = v_ip and not ok and created_at > now() - interval '1 hour') >= 30) then
    raise exception 'too_many_attempts' using errcode = 'P0001';
  end if;
  select o.tracking_token into v_token
    from public.orders o join public.customers c on c.id = o.customer_id
   where o.reference = v_ref and right(regexp_replace(c.phone, '\D', '', 'g'), 4) = p_phone_last4;
  insert into public.track_lookups (reference, ok, ip_hash) values (v_ref, v_token is not null, v_ip);
  return v_token;
end $$;

-- New emails: someone joined with your link; you earned a free month.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward'));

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
      when p.kind in ('referral_joined', 'referral_reward') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and mm.role = 'owner' and u.email is not null)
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

revoke all on function public.new_code(int), public.set_referral_code(), public.referral_info(text),
  public.create_merchant(text, text, text, text, text), public.referral_summary(uuid),
  public.start_pro_payment(uuid, text, uuid, text), public.activate_pro(text, bigint), public.redeem_free_month(uuid, text),
  public.request_ip_hash(), public.track_status(text), public.track_lookup(text, text), public.claim_notifications(int)
  from public, anon, authenticated;
grant execute on function public.referral_info(text), public.track_status(text), public.track_lookup(text, text) to anon, authenticated;
grant execute on function public.create_merchant(text, text, text, text, text), public.referral_summary(uuid), public.redeem_free_month(uuid, text) to authenticated;
grant execute on function public.start_pro_payment(uuid, text, uuid, text), public.activate_pro(text, bigint),
  public.claim_notifications(int) to service_role;
