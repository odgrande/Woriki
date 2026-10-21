-- Woriki Control: the owners' admin.
--
-- Rules this file enforces:
--   * An admin is a row in platform_admins AND a session that passed a second
--     sign-in step (an authenticator app code, aal2). A stolen email link
--     alone opens nothing. Admins are added only from the SQL editor, never
--     through the website, so a stolen admin session cannot create more.
--   * Every admin change is written to admin_audit with what it was before,
--     and most can be undone from there.
--   * Suspended stores close to buyers; banned stores also lock their team
--     out. Blocked accounts lose access to every store at once.
--   * Traffic is counted, not tracked: per-day totals and a visitor hash that
--     is salted per day and cannot be linked across days or reversed.

-- ---------------------------------------------------------------------------
-- Who is an admin
-- ---------------------------------------------------------------------------
create table public.platform_admins (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  label    text not null default 'Owner' check (length(label) between 1 and 40),
  added_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;  -- no policies: read through functions only
revoke all on public.platform_admins from anon, authenticated;

create function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
     and exists (select 1 from public.platform_admins a where a.user_id = auth.uid())
$$;

create function public.admin_guard() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then
    raise exception 'admin_only' using errcode = '42501';
  end if;
end $$;

-- Run in the SQL editor:  select public.grant_platform_admin('you@example.com', 'Founder');
create function public.grant_platform_admin(p_email text, p_label text default 'Owner') returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'Sign in to Woriki once with % first, then run this again.', p_email; end if;
  insert into public.platform_admins (user_id, label) values (v_id, left(trim(p_label), 40))
  on conflict (user_id) do update set label = excluded.label;
  return 'Admin added: ' || p_email;
end $$;
create function public.revoke_platform_admin(p_email text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.platform_admins a using auth.users u where u.id = a.user_id and lower(u.email) = lower(trim(p_email));
  return 'Admin removed: ' || p_email;
end $$;
-- Only the database owner (the SQL editor) may call these two.
revoke all on function public.grant_platform_admin(text, text), public.revoke_platform_admin(text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Account and store status
-- ---------------------------------------------------------------------------
create table public.user_flags (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  status     text not null default 'active' check (status in ('active', 'suspended', 'banned')),
  reason     text check (length(reason) <= 500),
  until      timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.user_flags enable row level security;
revoke all on public.user_flags from anon, authenticated;

create function public.is_blocked() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.user_flags f
     where f.user_id = auth.uid() and f.status <> 'active' and (f.until is null or f.until > now()))
$$;

alter table public.merchants
  add column status text not null default 'active' check (status in ('active', 'suspended', 'banned')),
  add column status_reason text check (length(status_reason) <= 500),
  add column status_changed_at timestamptz,
  -- 'woriki': Woriki books this store's couriers from its own account (plan 2).
  add column delivery_mode text not null default 'own' check (delivery_mode in ('own', 'woriki'));

-- Admins act as members of every store; blocked accounts and banned stores lose access.
create or replace function public.is_member(p_merchant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_service_role()
      or public.is_platform_admin()
      or (not public.is_blocked() and exists (
            select 1 from public.merchant_members m join public.merchants x on x.id = m.merchant_id
             where m.merchant_id = p_merchant_id and m.user_id = auth.uid() and x.status <> 'banned'))
$$;

create or replace function public.is_owner(p_merchant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin()
      or (not public.is_blocked() and exists (
            select 1 from public.merchant_members m join public.merchants x on x.id = m.merchant_id
             where m.merchant_id = p_merchant_id and m.user_id = auth.uid() and m.role = 'owner' and x.status <> 'banned'))
$$;

drop policy merchants_owner_update on public.merchants;
create policy merchants_owner_update on public.merchants for update to authenticated
  using (public.is_owner(id));

-- A store is open to buyers only while it is active.
create or replace function public.store_ready(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants m where m.id = p_merchant and m.status = 'active')
     and (select count(*) from (
            select 1 from public.products p
             where p.merchant_id = p_merchant and p.is_active and p.archived_at is null
               and exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active)
             limit 3) s) >= 3
$$;

-- Banned stores disappear; suspended stores say so.
drop function public.storefront_merchant(text);
create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int,
               qty_unlocks_wholesale boolean, socials jsonb, storefront jsonb, banner_path text,
               plan text, kind text, city text, tagline text, locations jsonb, ready boolean, is_member boolean, status text)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, m.logo_path, m.market, m.whatsapp_phone, m.hold_minutes, m.qty_unlocks_wholesale,
         m.socials, m.storefront, m.banner_path, m.plan, m.kind, m.city, m.tagline,
         coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'area', l.area, 'address', l.address,
                    'phone', l.phone, 'hours', l.hours, 'pickup', l.pickup) order by l.sort_order, l.created_at)
                     from public.merchant_locations l where l.merchant_id = m.id), '[]'::jsonb),
         public.store_ready(m.id),
         auth.uid() is not null and public.is_member(m.id),
         m.status
    from public.merchants m
   where m.slug = p_merchant_slug and (m.status <> 'banned' or public.is_platform_admin())
$$;
revoke all on function public.storefront_merchant(text) from public;
grant execute on function public.storefront_merchant(text) to anon, authenticated, service_role;

-- Admins may list any store on Market, whatever its plan.
create or replace function public.limit_free_listing() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.listed and not coalesce(old.listed, false) and new.plan <> 'pro' and not new.enterprise
     and not public.is_platform_admin()
     and exists (
       select 1 from public.merchants other
         join public.merchant_members mo on mo.merchant_id = other.id and mo.role = 'owner'
         join public.merchant_members me on me.user_id = mo.user_id and me.merchant_id = new.id and me.role = 'owner'
        where other.id <> new.id and other.listed and other.plan <> 'pro' and not other.enterprise) then
    raise exception 'one_free_listing' using errcode = 'P0001';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Site switches
-- ---------------------------------------------------------------------------
create table public.platform_settings (
  key        text primary key check (key in ('signups_open', 'checkout_open', 'market_open', 'woriki_delivery', 'delivery_markup', 'site_banner')),
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.platform_settings enable row level security;
revoke all on public.platform_settings from anon, authenticated;
insert into public.platform_settings (key, value) values
  ('signups_open', 'true'), ('checkout_open', 'true'), ('market_open', 'true'),
  ('woriki_delivery', 'false'), ('delivery_markup', '{"flat_kobo": 20000, "percent": 0}'), ('site_banner', 'null');

create function public.setting_on(p_key text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'true'::jsonb from public.platform_settings where key = p_key), true)
$$;

-- Everything here is safe for anyone to read: it is what the site shows.
create function public.public_settings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) from public.platform_settings
$$;

-- New stores: closed while sign-ups are paused, and never for a blocked account.
create function public.guard_new_store() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_service_role() or public.is_platform_admin() then return new; end if;
  if public.is_blocked() then raise exception 'account_blocked' using errcode = '42501'; end if;
  if not public.setting_on('signups_open') then raise exception 'signups_closed' using errcode = '42501'; end if;
  return new;
end $$;
create trigger merchants_guard_new before insert on public.merchants
  for each row execute function public.guard_new_store();

-- Checkout: only active stores, and nobody while checkout is paused.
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
  if p_ip_hash is not null then
    if (select count(*) from public.checkout_attempts where ip_hash = p_ip_hash and created_at > now() - interval '30 minutes') >= 10 then
      return 'too_many_checkouts';
    end if;
    insert into public.checkout_attempts (ip_hash, merchant_id) values (p_ip_hash, v_id);
  end if;
  return 'ok';
end $$;

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------
create table public.admin_audit (
  id          bigint generated always as identity primary key,
  admin_id    uuid,
  action      text not null,
  target_type text not null,
  target_id   text,
  summary     text not null,
  before      jsonb,
  after       jsonb,
  reason      text check (length(reason) <= 500),
  undoable    boolean not null default false,
  undone_at   timestamptz,
  undone_by   uuid,
  undo_of     bigint references public.admin_audit (id),
  created_at  timestamptz not null default now()
);
create index on public.admin_audit (created_at desc);
create index on public.admin_audit (target_type, target_id);
alter table public.admin_audit enable row level security;
revoke all on public.admin_audit from anon, authenticated;

create function public.admin_log(p_action text, p_type text, p_target text, p_summary text,
                                 p_before jsonb, p_after jsonb, p_reason text, p_undoable boolean)
returns bigint language sql security definer set search_path = '' as $$
  insert into public.admin_audit (admin_id, action, target_type, target_id, summary, before, after, reason, undoable)
  values (auth.uid(), p_action, p_type, p_target, left(p_summary, 300), p_before, p_after, nullif(left(trim(coalesce(p_reason, '')), 500), ''), p_undoable)
  returning id
$$;

-- ---------------------------------------------------------------------------
-- Broadcasts: popups in people's dashboards
-- ---------------------------------------------------------------------------
create table public.announcements (
  id          uuid primary key default gen_random_uuid(),
  audience    text not null check (audience in ('everyone', 'sellers', 'buyers', 'store', 'user')),
  merchant_id uuid references public.merchants (id) on delete cascade,
  user_id     uuid references auth.users (id) on delete cascade,
  title       text not null check (length(title) between 1 and 120),
  body        text not null check (length(body) between 1 and 2000),
  level       text not null default 'info' check (level in ('info', 'success', 'warning', 'rule')),
  require_ack boolean not null default false,
  link_url    text check (link_url is null or (link_url ~ '^(https://|/)[^\s<>"]*$' and length(link_url) <= 400)),
  link_label  text check (length(link_label) <= 40),
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz,
  created_by  uuid,
  created_at  timestamptz not null default now(),
  revoked_at  timestamptz,
  check ((audience = 'store') = (merchant_id is not null)),
  check ((audience = 'user') = (user_id is not null))
);
create index on public.announcements (created_at desc);
create table public.announcement_reads (
  announcement_id uuid not null references public.announcements (id) on delete cascade,
  user_id         uuid not null references auth.users (id) on delete cascade,
  seen_at         timestamptz not null default now(),
  acked_at        timestamptz,
  primary key (announcement_id, user_id)
);
alter table public.announcements enable row level security;
alter table public.announcement_reads enable row level security;
revoke all on public.announcements, public.announcement_reads from anon, authenticated;

create function public.announcement_for_me(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.announcements a
     where a.id = p_id and auth.uid() is not null and a.revoked_at is null
       and a.starts_at <= now() and (a.ends_at is null or a.ends_at > now())
       and (a.audience = 'everyone'
         or (a.audience = 'sellers' and exists (select 1 from public.merchant_members mm where mm.user_id = auth.uid()))
         or (a.audience = 'buyers' and exists (select 1 from public.customers c where c.user_id = auth.uid()))
         or (a.audience = 'store' and exists (select 1 from public.merchant_members mm where mm.user_id = auth.uid() and mm.merchant_id = a.merchant_id))
         or (a.audience = 'user' and a.user_id = auth.uid())))
$$;

create function public.my_announcements()
returns table (id uuid, title text, body text, level text, require_ack boolean, link_url text, link_label text,
               created_at timestamptz, seen_at timestamptz, acked_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select a.id, a.title, a.body, a.level, a.require_ack, a.link_url, a.link_label, a.created_at, r.seen_at, r.acked_at
    from public.announcements a
    left join public.announcement_reads r on r.announcement_id = a.id and r.user_id = auth.uid()
   where a.created_at > now() - interval '180 days' and public.announcement_for_me(a.id)
   order by a.created_at desc
   limit 30
$$;

create function public.mark_announcement(p_id uuid, p_ack boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.announcement_for_me(p_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  insert into public.announcement_reads (announcement_id, user_id, acked_at)
  values (p_id, auth.uid(), case when p_ack then now() end)
  on conflict (announcement_id, user_id) do update
    set acked_at = coalesce(public.announcement_reads.acked_at, excluded.acked_at);
end $$;

-- What a signed-in person is told when Woriki has limited their account or store.
create function public.my_restrictions() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'user', (select jsonb_build_object('status', f.status, 'reason', f.reason, 'until', f.until)
               from public.user_flags f
              where f.user_id = auth.uid() and f.status <> 'active' and (f.until is null or f.until > now())),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug, 'status', m.status, 'reason', m.status_reason))
                          from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id
                         where mm.user_id = auth.uid() and m.status <> 'active'), '[]'::jsonb))
$$;

-- ---------------------------------------------------------------------------
-- Traffic: counted, never tracked
-- ---------------------------------------------------------------------------
create table public.traffic_daily (
  day   date not null,
  path  text not null,
  views int not null default 0,
  primary key (day, path)
);
create table public.traffic_visitors (
  day     date not null,
  visitor text not null,
  views   int not null default 1,
  last_at timestamptz not null default now(),
  primary key (day, visitor)
);
create index on public.traffic_visitors (last_at);
create table public.traffic_referrers (
  day   date not null,
  host  text not null,
  views int not null default 0,
  primary key (day, host)
);
-- A fresh random salt per day, thrown away after two days: yesterday's
-- visitors cannot be matched to today's, and no hash can be reversed.
create table public.traffic_salts (
  day  date primary key,
  salt text not null default replace(gen_random_uuid()::text, '-', '')
);
alter table public.traffic_daily enable row level security;
alter table public.traffic_visitors enable row level security;
alter table public.traffic_referrers enable row level security;
alter table public.traffic_salts enable row level security;
revoke all on public.traffic_daily, public.traffic_visitors, public.traffic_referrers, public.traffic_salts from anon, authenticated;

create function public.lagos_today() returns date language sql stable as $$
  select (now() at time zone 'Africa/Lagos')::date
$$;
create function public.lagos_day_start(p_day date) returns timestamptz language sql stable as $$
  select p_day::timestamp at time zone 'Africa/Lagos'
$$;

-- One page view. Paths are grouped (product and tracking ids removed), so
-- the table stays small and holds nothing personal.
create function public.track_view(p_path text, p_referrer text default null) returns void
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_day date := public.lagos_today();
  v_path text := lower(left(split_part(split_part(coalesce(p_path, '/'), '?', 1), '#', 1), 200));
  v_salt text;
  v_visitor text;
  v_views int;
  v_host text;
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
begin
  if v_path !~ '^/' or v_path ~ '^/(admin|auth)' then return; end if;
  v_path := regexp_replace(v_path, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', ':id', 'g');
  v_path := regexp_replace(v_path, '^/t/[^/]+', '/t/:token');
  v_path := regexp_replace(v_path, '^/join/[^/]+', '/join/:code');
  v_path := regexp_replace(v_path, '/+$', '');
  if v_path = '' then v_path := '/'; end if;
  if v_path !~ '^[a-z0-9/:._-]+$' then v_path := '/other'; end if;

  insert into public.traffic_salts (day) values (v_day) on conflict do nothing;
  select salt into v_salt from public.traffic_salts where day = v_day;
  v_visitor := md5(v_salt || ':' || coalesce(public.request_ip_hash(), 'none') || ':' || coalesce(v_headers ->> 'user-agent', ''));

  insert into public.traffic_visitors as t (day, visitor) values (v_day, v_visitor)
  on conflict (day, visitor) do update set views = t.views + 1, last_at = now()
  returning views into v_views;
  if v_views > 500 then return; end if;   -- a bot refreshing all day counts once it stops being believable

  -- A flood of made-up addresses goes into one line instead of thousands.
  if not exists (select 1 from public.traffic_daily where day = v_day and path = v_path)
     and (select count(*) from public.traffic_daily where day = v_day) >= 3000 then
    v_path := '/other';
  end if;
  insert into public.traffic_daily as t (day, path, views) values (v_day, v_path, 1)
  on conflict (day, path) do update set views = t.views + 1;

  v_host := lower(substring(coalesce(p_referrer, '') from '^https?://([^/:?#]+)'));
  if v_host is not null and v_host <> '' and v_host !~ '(^|\.)woriki\.' and length(v_host) <= 100
     and v_host ~ '^[a-z0-9.-]+$' and v_views = 1 then
    insert into public.traffic_referrers as t (day, host, views) values (v_day, v_host, 1)
    on conflict (day, host) do update set views = t.views + 1;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Admin: reading
-- ---------------------------------------------------------------------------
create function public.admin_whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'is_admin', exists (select 1 from public.platform_admins where user_id = auth.uid()),
    'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'label', (select label from public.platform_admins where user_id = auth.uid()))
$$;

create function public.admin_admins() returns table (user_id uuid, label text, email text, added_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return query select a.user_id, a.label, u.email::text, a.added_at
    from public.platform_admins a join auth.users u on u.id = a.user_id order by a.added_at;
end $$;

create function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today timestamptz := public.lagos_day_start(public.lagos_today());
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'stores', (select count(*) from public.merchants),
    'stores_suspended', (select count(*) from public.merchants where status = 'suspended'),
    'stores_banned', (select count(*) from public.merchants where status = 'banned'),
    'stores_open', (select count(*) from public.merchants m where public.store_ready(m.id)),
    'stores_pro', (select count(*) from public.merchants where plan = 'pro'),
    'stores_listed', (select count(*) from public.merchants where listed),
    'stores_today', (select count(*) from public.merchants where created_at >= v_today),
    'users', (select count(*) from auth.users),
    'users_today', (select count(*) from auth.users where created_at >= v_today),
    'users_7d', (select count(*) from auth.users where created_at >= now() - interval '7 days'),
    'users_blocked', (select count(*) from public.user_flags where status <> 'active' and (until is null or until > now())),
    'products', (select count(*) from public.products where is_active and archived_at is null),
    'orders_today', (select count(*) from public.orders where created_at >= v_today),
    'paid_today', (select count(*) from public.orders where paid_at >= v_today and status not in ('refund_due', 'refunded')),
    'sales_today_kobo', (select coalesce(sum(paid_amount_kobo), 0) from public.orders where paid_at >= v_today and status not in ('refund_due', 'refunded')),
    'sales_30d_kobo', (select coalesce(sum(paid_amount_kobo), 0) from public.orders where paid_at >= now() - interval '30 days' and status not in ('refund_due', 'refunded')),
    'sales_all_kobo', (select coalesce(sum(paid_amount_kobo), 0) from public.orders where paid_at is not null and status not in ('refund_due', 'refunded')),
    'orders_waiting_payment', (select count(*) from public.orders where status = 'pending_payment'),
    'orders_to_send', (select count(*) from public.orders where status in ('paid', 'packaged')),
    'refunds_due', (select count(*) from public.orders where status = 'refund_due'),
    'wholesalers_pending', (select count(*) from public.customers where wholesale_status = 'pending'),
    'pro_revenue_30d_kobo', (select coalesce(sum(amount_kobo), 0) from public.plan_payments where status = 'paid' and paid_at >= now() - interval '30 days'),
    'views_today', (select coalesce(sum(views), 0) from public.traffic_daily where day = public.lagos_today()),
    'visitors_today', (select count(*) from public.traffic_visitors where day = public.lagos_today()),
    'live_now', (select count(*) from public.traffic_visitors where last_at > now() - interval '5 minutes'),
    'emails_queued', (select count(*) from public.notifications where status = 'queued'),
    'emails_failed_7d', (select count(*) from public.notifications where status = 'failed' and created_at > now() - interval '7 days'));
end $$;

create function public.admin_series(p_days int default 30)
returns table (day date, signups int, stores int, orders int, paid int, sales_kobo bigint, views int, visitors int)
language plpgsql stable security definer set search_path = '' as $$
declare v_from date := public.lagos_today() - (least(greatest(p_days, 1), 365) - 1);
begin
  perform public.admin_guard();
  return query
  select d::date,
    (select count(*)::int from auth.users u where (u.created_at at time zone 'Africa/Lagos')::date = d::date),
    (select count(*)::int from public.merchants m where (m.created_at at time zone 'Africa/Lagos')::date = d::date),
    (select count(*)::int from public.orders o where (o.created_at at time zone 'Africa/Lagos')::date = d::date),
    (select count(*)::int from public.orders o where (o.paid_at at time zone 'Africa/Lagos')::date = d::date and o.status not in ('refund_due', 'refunded')),
    (select coalesce(sum(o.paid_amount_kobo), 0)::bigint from public.orders o where (o.paid_at at time zone 'Africa/Lagos')::date = d::date and o.status not in ('refund_due', 'refunded')),
    (select coalesce(sum(t.views), 0)::int from public.traffic_daily t where t.day = d::date),
    (select count(*)::int from public.traffic_visitors v where v.day = d::date)
  from generate_series(v_from, public.lagos_today(), interval '1 day') d
  order by 1;
end $$;

create function public.admin_traffic(p_days int default 7)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_from date := public.lagos_today() - (least(greatest(p_days, 1), 365) - 1);
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'pages', coalesce((select jsonb_agg(x) from (select path, sum(views)::int as views from public.traffic_daily
                         where day >= v_from group by path order by 2 desc limit 30) x), '[]'::jsonb),
    'stores', coalesce((select jsonb_agg(x) from (
                         select split_part(path, '/', 3) as slug, sum(views)::int as views from public.traffic_daily
                          where day >= v_from and path like '/s/%' group by 1 order by 2 desc limit 20) x), '[]'::jsonb),
    'referrers', coalesce((select jsonb_agg(x) from (select host, sum(views)::int as views from public.traffic_referrers
                         where day >= v_from group by host order by 2 desc limit 20) x), '[]'::jsonb),
    'live_now', (select count(*) from public.traffic_visitors where last_at > now() - interval '5 minutes'));
end $$;

create function public.admin_stores(p_search text default null, p_status text default null, p_plan text default null,
                                    p_limit int default 50, p_offset int default 0)
returns table (id uuid, slug text, name text, status text, status_reason text, plan text, pro_until timestamptz, enterprise boolean,
               listed boolean, featured_until timestamptz, kind text, market text, city text, created_at timestamptz,
               owner_email text, products int, orders int, sales_kobo bigint, open boolean, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return query
  with base as (
    select m.*, (select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id
                  where mm.merchant_id = m.id and mm.role = 'owner' order by mm.created_at limit 1) as owner_email
      from public.merchants m
     where (p_status is null or m.status = p_status) and (p_plan is null or m.plan = p_plan)
  )
  select b.id, b.slug, b.name, b.status, b.status_reason, b.plan, b.pro_until, b.enterprise, b.listed, b.featured_until,
         b.kind, b.market, b.city, b.created_at, b.owner_email,
         (select count(*)::int from public.products p where p.merchant_id = b.id and p.archived_at is null),
         (select count(*)::int from public.orders o where o.merchant_id = b.id),
         (select coalesce(sum(o.paid_amount_kobo), 0)::bigint from public.orders o where o.merchant_id = b.id and o.paid_at is not null and o.status not in ('refund_due', 'refunded')),
         public.store_ready(b.id),
         count(*) over ()
    from base b
   where q is null or b.name ilike '%' || q || '%' or b.slug ilike '%' || q || '%' or coalesce(b.owner_email, '') ilike '%' || q || '%'
   order by b.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

create function public.admin_store(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m public.merchants;
begin
  perform public.admin_guard();
  select * into m from public.merchants where id = p_id;
  if not found then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'store', to_jsonb(m),
    'open', public.store_ready(m.id),
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', mm.user_id, 'email', u.email, 'role', mm.role,
                           'blocked', exists (select 1 from public.user_flags f where f.user_id = mm.user_id and f.status <> 'active')) order by mm.created_at)
                           from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = m.id), '[]'::jsonb),
    'counts', jsonb_build_object(
      'products', (select count(*) from public.products p where p.merchant_id = m.id and p.archived_at is null),
      'customers', (select count(*) from public.customers c where c.merchant_id = m.id),
      'wholesalers_pending', (select count(*) from public.customers c where c.merchant_id = m.id and c.wholesale_status = 'pending'),
      'orders', (select count(*) from public.orders o where o.merchant_id = m.id),
      'sales_kobo', (select coalesce(sum(o.paid_amount_kobo), 0) from public.orders o where o.merchant_id = m.id and o.paid_at is not null and o.status not in ('refund_due', 'refunded')),
      'views_30d', (select coalesce(sum(t.views), 0) from public.traffic_daily t where t.day > public.lagos_today() - 30 and (t.path = '/s/' || m.slug or t.path like '/s/' || m.slug || '/%'))),
    'courier_connected', exists (select 1 from public.merchant_shipping s where s.merchant_id = m.id),
    'orders', coalesce((select jsonb_agg(x) from (select o.id, o.reference, o.status, o.subtotal_kobo, o.created_at, c.name as customer
                          from public.orders o join public.customers c on c.id = o.customer_id
                         where o.merchant_id = m.id order by o.created_at desc limit 10) x), '[]'::jsonb),
    'payments', coalesce((select jsonb_agg(x) from (select p.reference, p.period, p.amount_kobo, p.status, p.created_at, p.paid_at
                          from public.plan_payments p where p.merchant_id = m.id order by p.created_at desc limit 10) x), '[]'::jsonb),
    'coupons', coalesce((select jsonb_agg(x) from (select c.id, c.code, c.kind, c.percent, c.reason, c.expires_at, c.used_at
                          from public.coupons c where c.merchant_id = m.id order by c.created_at desc limit 10) x), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(x) from (select a.id, a.action, a.summary, a.reason, a.created_at, a.undoable, a.undone_at
                          from public.admin_audit a where a.target_type = 'store' and a.target_id = m.id::text
                         order by a.created_at desc limit 20) x), '[]'::jsonb));
end $$;

create function public.admin_users(p_search text default null, p_status text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz, status text, reason text, until timestamptz,
               is_admin boolean, stores text, buyer_orders int, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return query
  select u.id, u.email::text, u.created_at, u.last_sign_in_at,
         coalesce(case when f.until is null or f.until > now() then f.status end, 'active'), f.reason, f.until,
         exists (select 1 from public.platform_admins a where a.user_id = u.id),
         (select string_agg(m.name, ', ' order by m.name) from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id where mm.user_id = u.id),
         (select count(*)::int from public.orders o join public.customers c on c.id = o.customer_id where c.user_id = u.id),
         count(*) over ()
    from auth.users u left join public.user_flags f on f.user_id = u.id
   where (q is null or u.email ilike '%' || q || '%' or u.id::text = q)
     and (p_status is null or coalesce(case when f.until is null or f.until > now() then f.status end, 'active') = p_status)
   order by u.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

create function public.admin_user(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare u record;
begin
  perform public.admin_guard();
  select id, email::text as email, created_at, last_sign_in_at into u from auth.users where id = p_id;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'user', to_jsonb(u),
    'is_admin', exists (select 1 from public.platform_admins a where a.user_id = p_id),
    'flag', (select to_jsonb(f) from public.user_flags f where f.user_id = p_id),
    'stores', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug, 'role', mm.role, 'status', m.status))
                          from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id where mm.user_id = p_id), '[]'::jsonb),
    'buyer', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'store', m.name, 'name', c.name, 'phone', c.phone, 'wholesale', c.wholesale_status))
                         from public.customers c join public.merchants m on m.id = c.merchant_id where c.user_id = p_id), '[]'::jsonb),
    'orders', coalesce((select jsonb_agg(x) from (select o.id, o.reference, o.status, o.subtotal_kobo, o.created_at, m.name as store
                          from public.orders o join public.customers c on c.id = o.customer_id join public.merchants m on m.id = o.merchant_id
                         where c.user_id = p_id order by o.created_at desc limit 10) x), '[]'::jsonb),
    'audit', coalesce((select jsonb_agg(x) from (select a.id, a.action, a.summary, a.reason, a.created_at, a.undoable, a.undone_at
                          from public.admin_audit a where a.target_type = 'user' and a.target_id = p_id::text
                         order by a.created_at desc limit 20) x), '[]'::jsonb));
end $$;

create function public.admin_orders(p_search text default null, p_status text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, reference text, status text, channel text, subtotal_kobo bigint, paid_amount_kobo bigint, created_at timestamptz,
               paid_at timestamptz, store text, store_slug text, customer text, phone text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return query
  select o.id, o.reference, o.status::text, o.channel::text, o.subtotal_kobo, o.paid_amount_kobo, o.created_at, o.paid_at,
         m.name, m.slug, c.name, c.phone, count(*) over ()
    from public.orders o join public.merchants m on m.id = o.merchant_id join public.customers c on c.id = o.customer_id
   where (p_status is null or o.status::text = p_status)
     and (q is null or o.reference ilike '%' || q || '%' or m.name ilike '%' || q || '%' or c.name ilike '%' || q || '%'
          or c.phone like '%' || regexp_replace(q, '[^0-9]', '', 'g') || '%' and length(regexp_replace(q, '[^0-9]', '', 'g')) >= 4)
   order by o.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

create function public.admin_order(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare o public.orders;
begin
  perform public.admin_guard();
  select * into o from public.orders where id = p_id;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  return jsonb_build_object(
    'order', to_jsonb(o) - 'tracking_token',
    'tracking_token', o.tracking_token,
    'store', (select jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug) from public.merchants m where m.id = o.merchant_id),
    'customer', (select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'email', c.email, 'user_id', c.user_id) from public.customers c where c.id = o.customer_id),
    'items', coalesce((select jsonb_agg(jsonb_build_object('name', p.name, 'label', v.label, 'sku', v.sku, 'quantity', i.quantity, 'unit_kobo', i.unit_price_kobo, 'tier', i.price_tier))
                         from public.order_items i join public.product_variants v on v.id = i.variant_id join public.products p on p.id = v.product_id
                        where i.order_id = o.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(jsonb_build_object('status', e.status, 'note', e.note, 'courier', e.courier, 'waybill', e.waybill_number, 'at', e.created_at) order by e.created_at)
                          from public.order_events e where e.order_id = o.id), '[]'::jsonb));
end $$;

create function public.admin_activity(p_limit int default 60)
returns table (at timestamptz, kind text, title text, detail text, link text)
language plpgsql stable security definer set search_path = '' as $$
declare n int := least(greatest(p_limit, 1), 200);
begin
  perform public.admin_guard();
  return query
  select * from (
    (select m.created_at, 'store'::text, ('New store · ' || m.name), coalesce(m.market, m.city, ''), ('/s/' || m.slug)
       from public.merchants m order by m.created_at desc limit n)
    union all
    (select u.created_at, 'user'::text, 'New account'::text, u.email::text, null::text
       from auth.users u order by u.created_at desc limit n)
    union all
    (select o.created_at, 'order'::text, ('Order ' || o.reference), (m.name || ' · ₦' || to_char(o.subtotal_kobo / 100, 'FM999,999,999,990')), null::text
       from public.orders o join public.merchants m on m.id = o.merchant_id order by o.created_at desc limit n)
    union all
    (select o.paid_at, 'payment'::text, ('Paid ' || o.reference), (m.name || ' · ₦' || to_char(coalesce(o.paid_amount_kobo, 0) / 100, 'FM999,999,999,990')), null::text
       from public.orders o join public.merchants m on m.id = o.merchant_id where o.paid_at is not null order by o.paid_at desc limit n)
    union all
    (select e.created_at, 'delivery'::text, (initcap(e.status::text) || ' · ' || o.reference), coalesce(e.courier, e.note, ''), null::text
       from public.order_events e join public.orders o on o.id = e.order_id
      where e.status in ('dispatched', 'arrived', 'delivered', 'refund_due') order by e.created_at desc limit n)
    union all
    (select p.paid_at, 'pro'::text, ('Pro payment · ' || m.name), ('₦' || to_char(p.amount_kobo / 100, 'FM999,999,990') || ' · ' || p.period), null::text
       from public.plan_payments p join public.merchants m on m.id = p.merchant_id where p.status = 'paid' order by p.paid_at desc limit n)
    union all
    (select a.created_at, 'admin'::text, (coalesce(pa.label, 'Admin') || ' · ' || a.action), a.summary, null::text
       from public.admin_audit a left join public.platform_admins pa on pa.user_id = a.admin_id order by a.created_at desc limit n)
  ) feed order by 1 desc limit n;
end $$;

create function public.admin_audit_log(p_limit int default 100, p_offset int default 0)
returns table (id bigint, admin text, action text, target_type text, target_id text, summary text, reason text,
               undoable boolean, undone_at timestamptz, undo_of bigint, created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return query
  select a.id, coalesce(pa.label, 'Admin'), a.action, a.target_type, a.target_id, a.summary, a.reason,
         a.undoable, a.undone_at, a.undo_of, a.created_at, count(*) over ()
    from public.admin_audit a left join public.platform_admins pa on pa.user_id = a.admin_id
   order by a.created_at desc
   limit least(greatest(p_limit, 1), 500) offset greatest(p_offset, 0);
end $$;

create function public.admin_announcements(p_limit int default 50)
returns table (id uuid, audience text, target text, title text, body text, level text, require_ack boolean, link_url text,
               created_at timestamptz, ends_at timestamptz, revoked_at timestamptz, seen int, acked int, author text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return query
  select a.id, a.audience,
         coalesce((select m.name from public.merchants m where m.id = a.merchant_id), (select u.email::text from auth.users u where u.id = a.user_id)),
         a.title, a.body, a.level, a.require_ack, a.link_url, a.created_at, a.ends_at, a.revoked_at,
         (select count(*)::int from public.announcement_reads r where r.announcement_id = a.id),
         (select count(*)::int from public.announcement_reads r where r.announcement_id = a.id and r.acked_at is not null),
         (select pa.label from public.platform_admins pa where pa.user_id = a.created_by)
    from public.announcements a order by a.created_at desc limit least(greatest(p_limit, 1), 200);
end $$;

create function public.admin_settings() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return coalesce((select jsonb_object_agg(key, jsonb_build_object('value', value, 'updated_at', updated_at,
           'by', (select pa.label from public.platform_admins pa where pa.user_id = s.updated_by)))
           from public.platform_settings s), '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- Admin: changing things (every change audited)
-- ---------------------------------------------------------------------------
create function public.admin_store_fields(p_id uuid, p_keys text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(k, to_jsonb(m) -> k), '{}'::jsonb)
    from public.merchants m, unnest(p_keys) k where m.id = p_id
$$;

create function public.admin_apply_store(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.merchants set
    status            = case when p ? 'status' then p ->> 'status' else status end,
    status_reason     = case when p ? 'status_reason' then p ->> 'status_reason' else status_reason end,
    status_changed_at = case when p ? 'status' then now() else status_changed_at end,
    plan              = case when p ? 'plan' then p ->> 'plan' else plan end,
    pro_until         = case when p ? 'pro_until' then (p ->> 'pro_until')::timestamptz else pro_until end,
    enterprise        = case when p ? 'enterprise' then (p ->> 'enterprise')::boolean else enterprise end,
    listed            = case when p ? 'listed' then (p ->> 'listed')::boolean else listed end,
    featured_until    = case when p ? 'featured_until' then (p ->> 'featured_until')::timestamptz else featured_until end,
    delivery_mode     = case when p ? 'delivery_mode' then p ->> 'delivery_mode' else delivery_mode end
  where id = p_id;
end $$;

create function public.admin_set_store(p_id uuid, p_patch jsonb, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
  v_keys text[];
  v_before jsonb;
  v_after jsonb;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
begin
  perform public.admin_guard();
  select name into v_name from public.merchants where id = p_id for update;
  if not found then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if jsonb_typeof(v_patch) <> 'object' or v_patch = '{}'::jsonb
     or exists (select 1 from jsonb_object_keys(v_patch) k
                 where k not in ('status', 'status_reason', 'plan', 'pro_until', 'enterprise', 'listed', 'featured_until', 'delivery_mode')) then
    raise exception 'bad_change' using errcode = '22023';
  end if;
  if v_patch ? 'status' and v_patch ->> 'status' not in ('active', 'suspended', 'banned') then raise exception 'bad_status' using errcode = '22023'; end if;
  if v_patch ? 'plan' and v_patch ->> 'plan' not in ('free', 'pro') then raise exception 'bad_plan' using errcode = '22023'; end if;
  if v_patch ? 'delivery_mode' and v_patch ->> 'delivery_mode' not in ('own', 'woriki') then raise exception 'bad_delivery_mode' using errcode = '22023'; end if;
  if v_patch ? 'status' and not v_patch ? 'status_reason' then
    v_patch := v_patch || jsonb_build_object('status_reason',
      case when v_patch ->> 'status' = 'active' then null else nullif(left(trim(coalesce(p_reason, '')), 500), '') end);
  end if;
  select array_agg(k) into v_keys from jsonb_object_keys(v_patch) k;
  v_before := public.admin_store_fields(p_id, v_keys);
  perform public.admin_apply_store(p_id, v_patch);
  v_after := public.admin_store_fields(p_id, v_keys);
  return public.admin_log('store.update', 'store', p_id::text,
    v_name || ': ' || coalesce((select string_agg(k || ' ' || coalesce(v_before ->> k, '—') || ' → ' || coalesce(v_after ->> k, '—'), ', ')
                         from unnest(v_keys) k where k <> 'status_reason'), 'reason updated'),
    v_before, v_after, p_reason, true);
end $$;

create function public.admin_enter_store(p_id uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  perform public.admin_guard();
  select name into v_name from public.merchants where id = p_id;
  if not found then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  return public.admin_log('store.open_dashboard', 'store', p_id::text, 'Opened the dashboard of ' || v_name, null, null, null, false);
end $$;

create function public.admin_apply_user(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p ->> 'status', 'active') = 'active' then
    delete from public.user_flags where user_id = p_id;
  else
    insert into public.user_flags (user_id, status, reason, until, updated_by)
    values (p_id, p ->> 'status', p ->> 'reason', (p ->> 'until')::timestamptz, auth.uid())
    on conflict (user_id) do update set status = excluded.status, reason = excluded.reason, until = excluded.until,
      updated_at = now(), updated_by = excluded.updated_by;
  end if;
end $$;

create function public.admin_user_state(p_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('status', f.status, 'reason', f.reason, 'until', f.until)
                     from public.user_flags f where f.user_id = p_id and (f.until is null or f.until > now())),
                  jsonb_build_object('status', 'active', 'reason', null, 'until', null))
$$;

-- Returns the new state so the admin server function can match the sign-in ban to it.
create function public.admin_set_user(p_id uuid, p_status text, p_until timestamptz default null, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text; v_before jsonb; v_after jsonb; v_audit bigint;
begin
  perform public.admin_guard();
  select email into v_email from auth.users where id = p_id;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if p_id = auth.uid() or exists (select 1 from public.platform_admins where user_id = p_id) then
    raise exception 'cannot_change_admin' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended', 'banned') then raise exception 'bad_status' using errcode = '22023'; end if;
  if p_until is not null and p_until <= now() then raise exception 'bad_until' using errcode = '22023'; end if;
  v_before := public.admin_user_state(p_id);
  perform public.admin_apply_user(p_id, jsonb_build_object('status', p_status,
    'reason', case when p_status = 'active' then null else nullif(left(trim(coalesce(p_reason, '')), 500), '') end,
    'until', case when p_status = 'suspended' then p_until end));
  v_after := public.admin_user_state(p_id);
  v_audit := public.admin_log('user.status', 'user', p_id::text,
    v_email || ': ' || (v_before ->> 'status') || ' → ' || (v_after ->> 'status'), v_before, v_after, p_reason, true);
  return v_after || jsonb_build_object('audit_id', v_audit, 'user_id', p_id);
end $$;

create function public.admin_set_setting(p_key text, p_value jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  perform public.admin_guard();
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
    -- What Woriki adds to the courier's price: a flat amount and/or a percentage.
    if jsonb_typeof(p_value) <> 'object' or jsonb_typeof(p_value -> 'flat_kobo') <> 'number' or jsonb_typeof(p_value -> 'percent') <> 'number'
       or (p_value ->> 'flat_kobo')::numeric not between 0 and 500000 or (p_value ->> 'percent')::numeric not between 0 and 50
       or (p_value ->> 'flat_kobo')::numeric <> trunc((p_value ->> 'flat_kobo')::numeric) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    p_value := jsonb_build_object('flat_kobo', (p_value ->> 'flat_kobo')::bigint, 'percent', (p_value ->> 'percent')::numeric);
  elsif jsonb_typeof(p_value) <> 'boolean' then
    raise exception 'bad_value' using errcode = '22023';
  end if;
  update public.platform_settings set value = p_value, updated_at = now(), updated_by = auth.uid() where key = p_key;
  return public.admin_log('setting', 'setting', p_key, p_key || ': ' || v_before::text || ' → ' || p_value::text,
    jsonb_build_object('value', v_before), jsonb_build_object('value', p_value), null, true);
end $$;

create function public.admin_announce(p_audience text, p_title text, p_body text, p_level text default 'info',
                                      p_require_ack boolean default false, p_merchant uuid default null, p_user uuid default null,
                                      p_link_url text default null, p_link_label text default null, p_ends_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_target text;
begin
  perform public.admin_guard();
  insert into public.announcements (audience, merchant_id, user_id, title, body, level, require_ack, link_url, link_label, ends_at, created_by)
  values (p_audience, case when p_audience = 'store' then p_merchant end, case when p_audience = 'user' then p_user end,
          trim(p_title), trim(p_body), coalesce(p_level, 'info'), coalesce(p_require_ack, false),
          nullif(trim(coalesce(p_link_url, '')), ''), nullif(trim(coalesce(p_link_label, '')), ''), p_ends_at, auth.uid())
  returning id into v_id;
  v_target := case p_audience
    when 'store' then (select name from public.merchants where id = p_merchant)
    when 'user' then (select email::text from auth.users where id = p_user)
    else p_audience end;
  perform public.admin_log('announcement.create', 'announcement', v_id::text, 'Sent "' || left(trim(p_title), 80) || '" to ' || coalesce(v_target, p_audience),
    null, jsonb_build_object('revoked', false), null, true);
  return v_id;
end $$;

create function public.admin_revoke_announcement(p_id uuid) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_title text;
begin
  perform public.admin_guard();
  update public.announcements set revoked_at = now() where id = p_id and revoked_at is null returning title into v_title;
  if v_title is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  return public.admin_log('announcement.revoke', 'announcement', p_id::text, 'Took down "' || left(v_title, 80) || '"',
    jsonb_build_object('revoked', false), jsonb_build_object('revoked', true), null, true);
end $$;

create function public.admin_give_coupon(p_merchant uuid, p_kind text, p_percent int default null, p_days int default 30, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_code text := 'WRK' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)); v_id uuid; v_name text;
begin
  perform public.admin_guard();
  select name into v_name from public.merchants where id = p_merchant;
  if not found then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  insert into public.coupons (merchant_id, code, kind, percent, reason, expires_at)
  values (p_merchant, v_code, p_kind, case when p_kind = 'percent_off' then p_percent end, 'woriki',
          now() + make_interval(days => least(greatest(coalesce(p_days, 30), 1), 366)))
  returning id into v_id;
  perform public.admin_log('coupon.give', 'coupon', v_id::text,
    'Gave ' || v_name || ' ' || case when p_kind = 'free_month' then 'a free Pro month' else p_percent || '% off Pro' end || ' (' || v_code || ')',
    null, jsonb_build_object('merchant_id', p_merchant, 'code', v_code), p_reason, true);
  return v_code;
end $$;

create function public.admin_wholesaler(p_customer uuid, p_status text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare c public.customers; v_store text;
begin
  perform public.admin_guard();
  if p_status not in ('none', 'pending', 'approved', 'rejected') then raise exception 'bad_status' using errcode = '22023'; end if;
  select * into c from public.customers where id = p_customer for update;
  if not found then raise exception 'customer_not_found' using errcode = 'P0002'; end if;
  select name into v_store from public.merchants where id = c.merchant_id;
  update public.customers set wholesale_status = p_status::public.wholesale_status,
         tier = case when p_status = 'approved' then 'wholesale' else 'retail' end::public.customer_tier
   where id = p_customer;
  return public.admin_log('wholesaler', 'customer', p_customer::text,
    c.name || ' at ' || v_store || ': ' || c.wholesale_status || ' → ' || p_status,
    jsonb_build_object('wholesale_status', c.wholesale_status, 'tier', c.tier),
    jsonb_build_object('wholesale_status', p_status), null, true);
end $$;

create function public.admin_order_action(p_id uuid, p_action text, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_note text := nullif(left(trim(coalesce(p_note, '')), 300), '');
begin
  perform public.admin_guard();
  select * into o from public.orders where id = p_id for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if p_action = 'note' then
    if v_note is null then raise exception 'note_required' using errcode = '22023'; end if;
    insert into public.order_events (order_id, merchant_id, status, note, created_by)
    values (o.id, o.merchant_id, o.status, 'Woriki: ' || v_note, auth.uid());
    return public.admin_log('order.note', 'order', p_id::text, o.reference || ': note added', null, null, v_note, false);
  elsif p_action = 'cancel' then
    if o.status <> 'pending_payment' then raise exception 'only_unpaid_orders' using errcode = '22023'; end if;
    update public.product_variants pv set stock_reserved = pv.stock_reserved - oi.quantity
      from public.order_items oi where oi.order_id = o.id and pv.id = oi.variant_id;
    update public.orders set status = 'cancelled', hold_expires_at = null where id = o.id;
    insert into public.order_events (order_id, merchant_id, status, note, created_by)
    values (o.id, o.merchant_id, 'cancelled', 'Cancelled by Woriki' || coalesce(': ' || v_note, ''), auth.uid());
    return public.admin_log('order.cancel', 'order', p_id::text, o.reference || ': cancelled, held pieces returned', null, null, v_note, false);
  elsif p_action = 'refunded' then
    if o.status <> 'refund_due' then raise exception 'only_refund_due' using errcode = '22023'; end if;
    update public.orders set status = 'refunded' where id = o.id;
    insert into public.order_events (order_id, merchant_id, status, note, created_by)
    values (o.id, o.merchant_id, 'refunded', 'Refund confirmed by Woriki' || coalesce(': ' || v_note, ''), auth.uid());
    return public.admin_log('order.refunded', 'order', p_id::text, o.reference || ': marked refunded',
      jsonb_build_object('status', 'refund_due'), jsonb_build_object('status', 'refunded'), v_note, true);
  end if;
  raise exception 'unknown_action' using errcode = '22023';
end $$;

-- Undo: puts back what the change replaced, if nothing has changed it since.
create function public.admin_undo(p_audit bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.admin_audit; v_now jsonb; v_keys text[]; v_rows int; v_out jsonb := '{}'::jsonb;
begin
  perform public.admin_guard();
  select * into a from public.admin_audit where id = p_audit for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if a.undone_at is not null then raise exception 'already_undone' using errcode = '22023'; end if;
  if not a.undoable then raise exception 'not_undoable' using errcode = '22023'; end if;

  if a.action = 'store.update' then
    select array_agg(k) into v_keys from jsonb_object_keys(a.after) k;
    perform 1 from public.merchants where id = a.target_id::uuid for update;
    if public.admin_store_fields(a.target_id::uuid, v_keys) is distinct from a.after then
      raise exception 'changed_since' using errcode = '22023';
    end if;
    perform public.admin_apply_store(a.target_id::uuid, a.before);
  elsif a.action = 'user.status' then
    if public.admin_user_state(a.target_id::uuid) is distinct from a.after then raise exception 'changed_since' using errcode = '22023'; end if;
    perform public.admin_apply_user(a.target_id::uuid, a.before);
    v_out := public.admin_user_state(a.target_id::uuid) || jsonb_build_object('user_id', a.target_id);
  elsif a.action = 'setting' then
    select jsonb_build_object('value', value) into v_now from public.platform_settings where key = a.target_id for update;
    if v_now is distinct from a.after then raise exception 'changed_since' using errcode = '22023'; end if;
    update public.platform_settings set value = a.before -> 'value', updated_at = now(), updated_by = auth.uid() where key = a.target_id;
  elsif a.action = 'announcement.create' then
    update public.announcements set revoked_at = now() where id = a.target_id::uuid and revoked_at is null;
  elsif a.action = 'announcement.revoke' then
    update public.announcements set revoked_at = null where id = a.target_id::uuid;
  elsif a.action = 'coupon.give' then
    delete from public.coupons where id = a.target_id::uuid and used_at is null and reserved_ref is null;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'coupon_in_use' using errcode = '22023'; end if;
  elsif a.action = 'order.refunded' then
    update public.orders set status = 'refund_due' where id = a.target_id::uuid and status = 'refunded';
    get diagnostics v_rows = row_count;
    if v_rows = 0 then raise exception 'changed_since' using errcode = '22023'; end if;
    insert into public.order_events (order_id, merchant_id, status, note, created_by)
    select id, merchant_id, 'refund_due', 'Woriki undid "refunded"', auth.uid() from public.orders where id = a.target_id::uuid;
  elsif a.action = 'wholesaler' then
    if (select wholesale_status::text from public.customers where id = a.target_id::uuid) is distinct from a.after ->> 'wholesale_status' then
      raise exception 'changed_since' using errcode = '22023';
    end if;
    update public.customers set wholesale_status = (a.before ->> 'wholesale_status')::public.wholesale_status,
           tier = (a.before ->> 'tier')::public.customer_tier where id = a.target_id::uuid;
  else
    raise exception 'not_undoable' using errcode = '22023';
  end if;

  update public.admin_audit set undone_at = now(), undone_by = auth.uid() where id = p_audit;
  insert into public.admin_audit (admin_id, action, target_type, target_id, summary, before, after, undo_of)
  values (auth.uid(), 'undo', a.target_type, a.target_id, left('Undid: ' || a.summary, 300), a.after, a.before, p_audit);
  return v_out || jsonb_build_object('target_type', a.target_type, 'target_id', a.target_id);
end $$;

-- ---------------------------------------------------------------------------
-- Clean-up and permissions
-- ---------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('woriki-traffic-tidy', '25 3 * * *', $job$
      delete from public.traffic_salts where day < public.lagos_today() - 1;
      delete from public.traffic_visitors where day < public.lagos_today() - 120;
    $job$);
  end if;
end $$;

-- Internal helpers: callable only from inside other functions.
revoke all on function public.admin_log(text, text, text, text, jsonb, jsonb, text, boolean), public.admin_apply_store(uuid, jsonb),
  public.admin_apply_user(uuid, jsonb), public.admin_store_fields(uuid, text[]), public.admin_user_state(uuid),
  public.guard_new_store(), public.setting_on(text), public.admin_guard()
  from public, anon, authenticated;
grant execute on function public.setting_on(text) to service_role;

revoke all on function public.is_platform_admin(), public.is_blocked(), public.public_settings(), public.track_view(text, text),
  public.my_announcements(), public.mark_announcement(uuid, boolean), public.my_restrictions(), public.announcement_for_me(uuid),
  public.admin_whoami(), public.admin_admins(), public.admin_overview(), public.admin_series(int), public.admin_traffic(int),
  public.admin_stores(text, text, text, int, int), public.admin_store(uuid), public.admin_users(text, text, int, int), public.admin_user(uuid),
  public.admin_orders(text, text, int, int), public.admin_order(uuid), public.admin_activity(int), public.admin_audit_log(int, int),
  public.admin_announcements(int), public.admin_settings(), public.admin_set_store(uuid, jsonb, text), public.admin_enter_store(uuid),
  public.admin_set_user(uuid, text, timestamptz, text), public.admin_set_setting(text, jsonb),
  public.admin_announce(text, text, text, text, boolean, uuid, uuid, text, text, timestamptz), public.admin_revoke_announcement(uuid),
  public.admin_give_coupon(uuid, text, int, int, text), public.admin_wholesaler(uuid, text), public.admin_order_action(uuid, text, text),
  public.admin_undo(bigint), public.lagos_today(), public.lagos_day_start(date)
  from public, anon, authenticated;

grant execute on function public.public_settings(), public.track_view(text, text), public.lagos_today(), public.lagos_day_start(date)
  to anon, authenticated, service_role;
grant execute on function public.is_platform_admin(), public.is_blocked(), public.my_announcements(), public.mark_announcement(uuid, boolean),
  public.my_restrictions(), public.announcement_for_me(uuid), public.admin_whoami()
  to authenticated, service_role;
-- Every admin function checks for an admin with a second sign-in step itself.
grant execute on function public.admin_admins(), public.admin_overview(), public.admin_series(int), public.admin_traffic(int),
  public.admin_stores(text, text, text, int, int), public.admin_store(uuid), public.admin_users(text, text, int, int), public.admin_user(uuid),
  public.admin_orders(text, text, int, int), public.admin_order(uuid), public.admin_activity(int), public.admin_audit_log(int, int),
  public.admin_announcements(int), public.admin_settings(), public.admin_set_store(uuid, jsonb, text), public.admin_enter_store(uuid),
  public.admin_set_user(uuid, text, timestamptz, text), public.admin_set_setting(text, jsonb),
  public.admin_announce(text, text, text, text, boolean, uuid, uuid, text, text, timestamptz), public.admin_revoke_announcement(uuid),
  public.admin_give_coupon(uuid, text, int, int, text), public.admin_wholesaler(uuid, text), public.admin_order_action(uuid, text, text),
  public.admin_undo(bigint)
  to authenticated;
