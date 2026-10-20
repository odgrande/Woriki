-- Market directory, branches, Pro tools (custom domain, catalogue feed,
-- alerts) and merchant payouts through Bachs Connect.

-- ---------------------------------------------------------------------------
-- Merchant columns
-- ---------------------------------------------------------------------------
alter table public.merchants
  -- Set by Woriki (service role / SQL), never by the merchant.
  add column plan text not null default 'free' check (plan in ('free', 'pro')),
  add column featured_until timestamptz,          -- paid "Featured" spot on /market
  add column is_example boolean not null default false,
  add column domain_status text not null default 'none' check (domain_status in ('none', 'pending', 'active')),
  add column bachs_account_id text unique,
  add column payments jsonb not null default '{}'::jsonb,  -- capability -> status, from Bachs
  -- Set by the owner.
  add column listed boolean not null default false, -- shown on /market
  add column kind text not null default 'both' check (kind in ('wholesale', 'retail', 'both')),
  add column category text check (length(category) <= 40),
  add column city text check (length(city) <= 60),
  add column tagline text check (length(tagline) <= 120),
  add column custom_domain text unique
    check (custom_domain ~ '^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$'),
  add column alerts jsonb not null default '{"low_stock": true, "low_stock_at": 3, "daily_summary": true}'::jsonb
    check (jsonb_typeof(alerts) = 'object' and length(alerts::text) < 500);

grant update (listed, kind, category, city, tagline, custom_domain, alerts) on public.merchants to authenticated;

-- Pro-only fields, and a changed domain always goes back to pending until
-- Woriki has connected it.
create function public.guard_merchant_update() returns trigger language plpgsql set search_path = '' as $$
begin
  if public.is_service_role() or current_user in ('postgres', 'supabase_admin') then return new; end if;
  if new.custom_domain is distinct from old.custom_domain then
    if new.custom_domain is not null and old.plan <> 'pro' then
      raise exception 'pro_only' using errcode = '42501';
    end if;
    new.custom_domain := lower(new.custom_domain);
    new.domain_status := case when new.custom_domain is null then 'none' else 'pending' end;
  end if;
  return new;
end $$;
create trigger guard_merchant_update before update on public.merchants
  for each row execute function public.guard_merchant_update();

-- ---------------------------------------------------------------------------
-- Branches / pickup points
-- ---------------------------------------------------------------------------
create table public.merchant_locations (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  name        text not null check (length(name) between 1 and 60),       -- "Balogun shop", "Lekki pickup"
  area        text not null check (length(area) between 1 and 60),       -- "Balogun, Lagos Island"
  address     text check (length(address) <= 200),
  phone       text check (phone ~ '^\+?[0-9]{10,15}$'),
  hours       text check (length(hours) <= 80),                          -- "Mon–Sat 8am–6pm"
  pickup      boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now()
);
create index on public.merchant_locations (merchant_id, sort_order);
alter table public.merchant_locations enable row level security;
grant select, insert, update, delete on public.merchant_locations to authenticated;
grant all on public.merchant_locations to service_role;
create policy locations_member_read on public.merchant_locations for select to authenticated
  using (public.is_member(merchant_id));
create policy locations_owner_write on public.merchant_locations for all to authenticated
  using (public.is_owner(merchant_id)) with check (public.is_owner(merchant_id));

-- Free: one location. Pro: up to 20 branches.
create function public.limit_locations() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_plan text; v_count int;
begin
  select plan into v_plan from public.merchants where id = new.merchant_id;
  select count(*) into v_count from public.merchant_locations where merchant_id = new.merchant_id;
  if v_count >= (case when v_plan = 'pro' then 20 else 1 end) then
    raise exception 'location_limit' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger limit_locations before insert on public.merchant_locations
  for each row execute function public.limit_locations();

-- ---------------------------------------------------------------------------
-- Public reads
-- ---------------------------------------------------------------------------
drop function public.storefront_merchant(text);
create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int,
               qty_unlocks_wholesale boolean, socials jsonb, storefront jsonb, banner_path text,
               plan text, kind text, city text, tagline text, locations jsonb)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, m.logo_path, m.market, m.whatsapp_phone, m.hold_minutes, m.qty_unlocks_wholesale,
         m.socials, m.storefront, m.banner_path, m.plan, m.kind, m.city, m.tagline,
         coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'area', l.area, 'address', l.address,
                    'phone', l.phone, 'hours', l.hours, 'pickup', l.pickup) order by l.sort_order, l.created_at)
                     from public.merchant_locations l where l.merchant_id = m.id), '[]'::jsonb)
    from public.merchants m where m.slug = p_merchant_slug
$$;

-- A custom domain (once Woriki has connected it) opens that store.
create function public.store_for_domain(p_host text)
returns text language sql stable security definer set search_path = '' as $$
  select m.slug from public.merchants m
   where m.custom_domain = lower(regexp_replace(p_host, '^www\.', '')) and m.domain_status = 'active' and m.plan = 'pro'
$$;

-- /market: listed stores with numbers buyers can trust. "Top" is ordered by
-- real paid orders and deliveries in the last 90 days; nobody can buy rank.
-- Featured is a separate, labelled spot.
create function public.market_directory()
returns table (slug text, name text, logo_path text, market text, city text, kind text, category text, tagline text,
               products int, paid_orders_90d int, delivered_90d int, featured boolean, is_example boolean,
               locations int, joined timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.slug, m.name, m.logo_path, m.market, m.city, m.kind, m.category, m.tagline,
         (select count(*)::int from public.products p where p.merchant_id = m.id and p.is_active),
         (select count(*)::int from public.orders o where o.merchant_id = m.id and o.paid_at > now() - interval '90 days'),
         (select count(distinct e.order_id)::int from public.order_events e
            where e.merchant_id = m.id and e.status = 'delivered' and e.created_at > now() - interval '90 days'),
         coalesce(m.featured_until > now(), false),
         m.is_example,
         (select count(*)::int from public.merchant_locations l where l.merchant_id = m.id),
         m.created_at
    from public.merchants m
   where m.listed
     and exists (select 1 from public.products p where p.merchant_id = m.id and p.is_active)
   order by 12 desc, 10 desc, 11 desc, m.created_at
   limit 500
$$;

-- ---------------------------------------------------------------------------
-- Pro alerts: low stock (as it happens) and a daily summary (7pm Lagos)
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request'));

create function public.notify_low_stock() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_m public.merchants;
  v_at int;
  v_before int := old.stock_on_hand - old.stock_reserved;
  v_now int := new.stock_on_hand - new.stock_reserved;
begin
  select * into v_m from public.merchants where id = new.merchant_id;
  if v_m.plan <> 'pro' or coalesce((v_m.alerts->>'low_stock')::boolean, true) is false then return new; end if;
  v_at := coalesce((v_m.alerts->>'low_stock_at')::int, 3);
  if v_now <= v_at and v_before > v_at and new.is_active then
    perform public.enqueue_notification('low_stock', 'low:' || new.id || ':' || to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD'),
      new.merchant_id, null, null, null,
      jsonb_build_object('product', (select p.name from public.products p where p.id = new.product_id),
                         'label', new.label, 'sku', new.sku, 'left', greatest(v_now, 0), 'at', v_at));
  end if;
  return new;
end $$;
create trigger notify_low_stock after update of stock_on_hand, stock_reserved on public.product_variants
  for each row execute function public.notify_low_stock();

create function public.enqueue_daily_summaries() returns int language plpgsql security definer set search_path = '' as $$
declare v_n int := 0; r record;
  v_day text := to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD');
  v_from timestamptz := date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos';
begin
  for r in
    select m.id,
      (select count(*) from public.orders o where o.merchant_id = m.id and o.paid_at >= v_from) as orders,
      (select coalesce(sum(o.subtotal_kobo), 0) from public.orders o where o.merchant_id = m.id and o.paid_at >= v_from) as sales,
      (select count(*) from public.orders o where o.merchant_id = m.id and o.status in ('paid', 'packaged')) as to_send,
      (select count(*) from public.product_variants v where v.merchant_id = m.id and v.is_active
          and v.stock_on_hand - v.stock_reserved <= coalesce((m.alerts->>'low_stock_at')::int, 3)) as low,
      (select count(*) from public.customers c where c.merchant_id = m.id and c.wholesale_status = 'pending') as waiting
    from public.merchants m
    where m.plan = 'pro' and coalesce((m.alerts->>'daily_summary')::boolean, true)
  loop
    perform public.enqueue_notification('daily_summary', 'daily:' || r.id || ':' || v_day, r.id, null, null, null,
      jsonb_build_object('day', v_day, 'orders', r.orders, 'sales_kobo', r.sales, 'to_send', r.to_send,
                         'low', r.low, 'waiting', r.waiting));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- A merchant asked for a custom domain: tell the Woriki team to connect it.
create function public.notify_domain() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.custom_domain is not null and new.custom_domain is distinct from old.custom_domain then
    perform public.enqueue_notification('domain_request', 'domain:' || new.id || ':' || new.custom_domain, new.id, null, null, null,
      jsonb_build_object('domain', new.custom_domain));
  end if;
  return new;
end $$;
create trigger notify_domain after update of custom_domain on public.merchants
  for each row execute function public.notify_domain();

-- Recipients: same rules as before; Pro alerts go to the store, domain
-- requests to the Woriki team (resolved in the sender).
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
      when p.kind in ('new_order', 'wholesale_request', 'low_stock', 'daily_summary') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and u.email is not null)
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

-- ---------------------------------------------------------------------------
-- Payouts (Bachs Connect). The edge function creates the merchant's own
-- Bachs account and records it; capability changes arrive by webhook.
-- ---------------------------------------------------------------------------
create function public.set_payment_account(p_merchant uuid, p_account text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.merchants set bachs_account_id = p_account where id = p_merchant and bachs_account_id is null;
end $$;

create function public.set_payment_capability(p_account text, p_capability text, p_status text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.merchants set payments = payments || jsonb_build_object(p_capability, p_status)
   where bachs_account_id = p_account;
end $$;

-- Ready to take payments into the merchant's own account: Nigerian cards or
-- bank transfer active, and payouts active.
create function public.payments_ready(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select (p->>'payouts') = 'active' and ((p->>'ngn_card_collection') = 'active' or (p->>'bank_transfer') = 'active')
$$;

-- For create-checkout: whose Bachs account takes this order's money.
create function public.checkout_account(p_merchant_slug text)
returns text language sql stable security definer set search_path = '' as $$
  select m.bachs_account_id from public.merchants m
   where m.slug = p_merchant_slug and m.bachs_account_id is not null and public.payments_ready(m.payments)
$$;

-- For the dashboard.
create function public.payout_status(p_merchant uuid)
returns table (connected boolean, ready boolean, payments jsonb)
language sql stable security definer set search_path = '' as $$
  select m.bachs_account_id is not null, public.payments_ready(m.payments), m.payments
    from public.merchants m where m.id = p_merchant and public.is_member(m.id)
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.guard_merchant_update(), public.limit_locations(), public.notify_low_stock(),
  public.enqueue_daily_summaries(), public.notify_domain(), public.claim_notifications(int),
  public.set_payment_account(uuid, text), public.set_payment_capability(text, text, text),
  public.checkout_account(text), public.payout_status(uuid), public.store_for_domain(text),
  public.market_directory(), public.storefront_merchant(text), public.payments_ready(jsonb)
  from public, anon, authenticated;
grant execute on function public.storefront_merchant(text), public.market_directory(), public.store_for_domain(text)
  to anon, authenticated, service_role;
grant execute on function public.payout_status(uuid) to authenticated;
grant execute on function public.claim_notifications(int), public.set_payment_account(uuid, text),
  public.set_payment_capability(text, text, text), public.checkout_account(text), public.enqueue_daily_summaries(),
  public.payments_ready(jsonb) to service_role;

-- Pro daily summary at 7pm Lagos time (18:00 UTC; Nigeria has no daylight saving).
do $$
begin
  perform cron.unschedule('woriki-daily-summary') where exists (select 1 from cron.job where jobname = 'woriki-daily-summary');
  perform cron.schedule('woriki-daily-summary', '0 18 * * *', 'select public.enqueue_daily_summaries()');
exception when others then
  raise warning 'daily summary schedule not created (%)', sqlerrm;
end $$;
