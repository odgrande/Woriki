-- Digital products, stores that open at 3 products, and one free Market listing.
--
-- Digital products (e-books, courses, templates, art files, tickets): no
-- delivery address, no courier. The seller keeps a private download link on
-- the product; the buyer sees it on their tracking page only once paid, and
-- an order with nothing but digital items is marked delivered by itself.
--
-- A new store stays hidden from buyers (and from Woriki Market) until it has
-- at least 3 products on sale. Its own team still sees it, to check it.
--
-- On Free, one owner can list one store on Woriki Market; Pro stores can all
-- be listed.

alter table public.products
  add column is_digital boolean not null default false,
  add column digital_url text check (digital_url is null or (digital_url ~* '^https://[^\s]{4,}$' and length(digital_url) <= 2000));
grant insert (is_digital, digital_url), update (is_digital, digital_url) on public.products to authenticated;

-- How many products a store has on sale.
create function public.store_ready(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.products p
           where p.merchant_id = p_merchant and p.is_active and p.archived_at is null
             and exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active)) >= 3
$$;

drop function public.storefront_merchant(text);
create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int,
               qty_unlocks_wholesale boolean, socials jsonb, storefront jsonb, banner_path text,
               plan text, kind text, city text, tagline text, locations jsonb, ready boolean, is_member boolean)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, m.logo_path, m.market, m.whatsapp_phone, m.hold_minutes, m.qty_unlocks_wholesale,
         m.socials, m.storefront, m.banner_path, m.plan, m.kind, m.city, m.tagline,
         coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'area', l.area, 'address', l.address,
                    'phone', l.phone, 'hours', l.hours, 'pickup', l.pickup) order by l.sort_order, l.created_at)
                     from public.merchant_locations l where l.merchant_id = m.id), '[]'::jsonb),
         public.store_ready(m.id),
         auth.uid() is not null and public.is_member(m.id)
    from public.merchants m where m.slug = p_merchant_slug
$$;

-- The catalogue: empty for buyers until the store is ready; its team always sees it.
drop function public.storefront_catalog(text);
create function public.storefront_catalog(p_merchant_slug text)
returns table (
  product_id uuid, product_name text, description text, wholesale_moq int,
  featured boolean, sort_order int, product_created_at timestamptz,
  variant_id uuid, sku text, label text, options jsonb, swatch_hex text, image_path text,
  retail_price_kobo bigint, wholesale_price_kobo bigint, available int, you_are_wholesaler boolean, is_digital boolean
)
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.merchants where slug = p_merchant_slug),
       me as (
         select coalesce(bool_or(c.wholesale_status = 'approved'), false) as w
           from public.customers c, m
          where c.merchant_id = m.id and auth.uid() is not null and c.user_id = auth.uid()
       )
  select p.id, p.name, p.description, p.wholesale_moq,
         p.featured, p.sort_order, p.created_at,
         v.id, v.sku, v.label, v.options, v.swatch_hex, v.image_path,
         v.retail_price_kobo,
         case when me.w or m.qty_unlocks_wholesale then v.wholesale_price_kobo end,
         greatest(v.stock_on_hand - v.stock_reserved, 0),
         me.w, p.is_digital
    from m
    join public.products p on p.merchant_id = m.id and p.is_active
    join public.product_variants v on v.product_id = p.id and v.is_active
    cross join me
   where public.store_ready(m.id) or (auth.uid() is not null and public.is_member(m.id))
   order by p.featured desc, p.sort_order, p.created_at desc, p.id, v.sku
$$;

-- Tracking: download links appear for digital items once the order is paid.
create or replace function public.order_tracking(p_tracking_token text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'reference', o.reference,
    'merchant', m.name,
    'merchant_slug', m.slug,
    'merchant_logo', m.logo_path,
    'merchant_area', coalesce(m.market, m.city),
    'status', o.status,
    'customer_first_name', split_part(c.name, ' ', 1),
    'subtotal_kobo', o.subtotal_kobo,
    'hold_expires_at', o.hold_expires_at,
    'payment_url', case when o.status = 'pending_payment' and o.hold_expires_at > now() then o.payment_url end,
    'delivery', case when o.delivery is null then null else jsonb_strip_nulls(jsonb_build_object(
        'method', o.delivery->>'method', 'city', o.delivery->>'city', 'state', o.delivery->>'state', 'pickup', o.delivery->>'pickup')) end,
    'tracking_url', o.tracking_url,
    'ship_from', o.ship_from, 'ship_to', o.ship_to, 'last_location', o.last_location, 'eta', o.eta,
    'digital_only', not exists (select 1 from public.order_items oi join public.product_variants v on v.id = oi.variant_id
                                 join public.products p on p.id = v.product_id where oi.order_id = o.id and not p.is_digital),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'name', p.name, 'label', v.label, 'quantity', oi.quantity,
                'unit_price_kobo', oi.unit_price_kobo, 'price_tier', oi.price_tier, 'image_path', v.image_path,
                'digital', p.is_digital,
                'download_url', case when p.is_digital and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered') then p.digital_url end
              ) order by p.name, v.label), '[]'::jsonb)
                from public.order_items oi
                join public.product_variants v on v.id = oi.variant_id
                join public.products p on p.id = v.product_id
               where oi.order_id = o.id),
    'events', (select coalesce(jsonb_agg(jsonb_build_object(
                 'status', e.status, 'at', e.created_at, 'note', e.note,
                 'courier', e.courier, 'waybill_number', e.waybill_number) order by e.created_at, e.id), '[]'::jsonb)
                 from public.order_events e where e.order_id = o.id)
  )
  from public.orders o
  join public.merchants m on m.id = o.merchant_id
  join public.customers c on c.id = o.customer_id
  where o.tracking_token = p_tracking_token
$$;

-- An order of only digital items is delivered the moment it is paid.
create function public.deliver_digital_orders() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'paid' and old.status is distinct from 'paid'
     and exists (select 1 from public.order_items oi where oi.order_id = new.id)
     and not exists (select 1 from public.order_items oi join public.product_variants v on v.id = oi.variant_id
                      join public.products p on p.id = v.product_id where oi.order_id = new.id and not p.is_digital) then
    update public.orders set status = 'delivered' where id = new.id;
    insert into public.order_events (order_id, merchant_id, status, note)
    values (new.id, new.merchant_id, 'delivered', 'Download ready on your tracking page');
  end if;
  return null;
end $$;
create trigger orders_deliver_digital after update of status on public.orders
  for each row execute function public.deliver_digital_orders();

-- Woriki Market: only stores with 3 products on sale.
create or replace function public.market_directory()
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
   where m.listed and public.store_ready(m.id)
   order by 12 desc, 10 desc, 11 desc, m.created_at
   limit 500
$$;

-- On Free, one listed store per owner.
create function public.limit_free_listing() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.listed and not coalesce(old.listed, false) and new.plan <> 'pro' and not new.enterprise
     and exists (
       select 1 from public.merchants other
         join public.merchant_members mo on mo.merchant_id = other.id and mo.role = 'owner'
         join public.merchant_members me on me.user_id = mo.user_id and me.merchant_id = new.id and me.role = 'owner'
        where other.id <> new.id and other.listed and other.plan <> 'pro' and not other.enterprise) then
    raise exception 'one_free_listing' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger merchants_limit_free_listing before update of listed on public.merchants
  for each row execute function public.limit_free_listing();

-- Checkouts per connection: a bot cannot hold a store's whole stock with
-- made-up phone numbers. A store that is not open yet cannot be bought from.
create table public.checkout_attempts (
  id         bigint generated always as identity primary key,
  ip_hash    text not null,
  merchant_id uuid,
  created_at timestamptz not null default now()
);
create index on public.checkout_attempts (ip_hash, created_at);
alter table public.checkout_attempts enable row level security;  -- no policies: nobody reads it through the API

create function public.allow_checkout(p_merchant_slug text, p_ip_hash text, p_channel text) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into v_id from public.merchants where slug = p_merchant_slug;
  if v_id is null then return 'ok'; end if;   -- checkout() answers 'merchant_not_found'
  if p_channel = 'web' and not public.store_ready(v_id) then return 'store_not_open'; end if;
  if p_ip_hash is not null then
    if (select count(*) from public.checkout_attempts where ip_hash = p_ip_hash and created_at > now() - interval '30 minutes') >= 10 then
      return 'too_many_checkouts';
    end if;
    insert into public.checkout_attempts (ip_hash, merchant_id) values (p_ip_hash, v_id);
    delete from public.checkout_attempts where created_at < now() - interval '1 day' and id in (select id from public.checkout_attempts order by id limit 50);
  end if;
  return 'ok';
end $$;

revoke all on function public.allow_checkout(text, text, text) from public, anon, authenticated;
grant execute on function public.allow_checkout(text, text, text) to service_role;

revoke all on function public.store_ready(uuid), public.storefront_merchant(text), public.storefront_catalog(text),
  public.order_tracking(text), public.deliver_digital_orders(), public.market_directory(), public.limit_free_listing()
  from public, anon, authenticated;
grant execute on function public.storefront_merchant(text), public.storefront_catalog(text), public.order_tracking(text),
  public.market_directory() to anon, authenticated, service_role;
grant execute on function public.store_ready(uuid) to authenticated, service_role;
