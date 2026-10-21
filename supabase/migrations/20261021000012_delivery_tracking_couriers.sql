-- Delivery details, live tracking, a public "track my order" lookup, and
-- courier automation (Shipbubble): book a courier from Woriki and let the
-- courier's own updates move the order forward, so nobody types a waybill.

-- ---------------------------------------------------------------------------
-- Orders: where the order goes and where it is now
-- ---------------------------------------------------------------------------
alter table public.orders
  add column delivery jsonb check (delivery is null or (jsonb_typeof(delivery) = 'object' and length(delivery::text) < 1500)),
  add column courier_order_id text unique,     -- the courier platform's id (Shipbubble SB-...)
  add column tracking_url text check (tracking_url ~ '^https://'),
  add column ship_from jsonb,                  -- {lat, lng, label}
  add column ship_to jsonb,                    -- {lat, lng, label}
  add column last_location jsonb,              -- {lat, lng, label, at} from the courier
  add column eta timestamptz;

-- The buyer's delivery choice, saved by create-checkout right after the order is placed.
create function public.set_order_delivery(p_order_reference text, p_delivery jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v jsonb;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_delivery is null or jsonb_typeof(p_delivery) <> 'object' then return; end if;
  -- Keep only known fields, trimmed to sane lengths.
  v := jsonb_strip_nulls(jsonb_build_object(
    'method', case when p_delivery->>'method' = 'pickup' then 'pickup' else 'delivery' end,
    'address', left(nullif(trim(p_delivery->>'address'), ''), 200),
    'city', left(nullif(trim(p_delivery->>'city'), ''), 80),
    'state', left(nullif(trim(p_delivery->>'state'), ''), 40),
    'note', left(nullif(trim(p_delivery->>'note'), ''), 200),
    'pickup', left(nullif(trim(p_delivery->>'pickup'), ''), 60)));
  update public.orders set delivery = v where reference = p_order_reference;
end $$;

-- ---------------------------------------------------------------------------
-- Tracking: what the buyer's link shows (no phone, no street address)
-- ---------------------------------------------------------------------------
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
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'name', p.name, 'label', v.label, 'quantity', oi.quantity,
                'unit_price_kobo', oi.unit_price_kobo, 'price_tier', oi.price_tier, 'image_path', v.image_path) order by p.name, v.label), '[]'::jsonb)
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

-- "Track my order" for anyone with the order number: it must be paired with
-- the last 4 digits of the buyer's phone, and repeated misses are slowed down.
create table public.track_lookups (
  id bigint generated always as identity primary key,
  reference text not null,
  ok boolean not null,
  created_at timestamptz not null default now()
);
create index on public.track_lookups (reference, created_at);
alter table public.track_lookups enable row level security;  -- no policies: nobody reads it through the API

create function public.track_lookup(p_reference text, p_phone_last4 text)
returns text
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_ref text := upper(regexp_replace(coalesce(p_reference, ''), '[^A-Za-z0-9-]', '', 'g'));
  v_token text;
begin
  if v_ref !~ '^WRK-[0-9A-F]{8}$' or coalesce(p_phone_last4, '') !~ '^[0-9]{4}$' then
    raise exception 'invalid_lookup' using errcode = '22023';
  end if;
  if (select count(*) from public.track_lookups where reference = v_ref and not ok and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too_many_attempts' using errcode = 'P0001';
  end if;
  select o.tracking_token into v_token
    from public.orders o join public.customers c on c.id = o.customer_id
   where o.reference = v_ref and right(regexp_replace(c.phone, '\D', '', 'g'), 4) = p_phone_last4;
  insert into public.track_lookups (reference, ok) values (v_ref, v_token is not null);
  return v_token;  -- null when it does not match; the caller says "not found"
end $$;

-- ---------------------------------------------------------------------------
-- Courier connection per store (Shipbubble). The API key never leaves the
-- server: the table has no grants for signed-in users at all.
-- ---------------------------------------------------------------------------
create table public.merchant_shipping (
  merchant_id uuid primary key references public.merchants (id) on delete cascade,
  provider text not null default 'shipbubble' check (provider in ('shipbubble')),
  api_key text not null,
  sender_address_code bigint,
  sender jsonb,              -- {name, phone, email, address, lat, lng}
  category_id bigint,        -- Shipbubble package category for this store's goods
  auto_book boolean not null default false,
  connected_at timestamptz not null default now()
);
alter table public.merchant_shipping enable row level security;
revoke all on public.merchant_shipping from anon, authenticated;
grant all on public.merchant_shipping to service_role;

-- What the dashboard may know: connected or not, the pickup address, auto-book. Never the key.
create function public.shipping_status(p_merchant uuid)
returns table (connected boolean, provider text, sender jsonb, auto_book boolean, category_id bigint)
language sql stable security definer set search_path = '' as $$
  select true, s.provider, s.sender - 'email', s.auto_book, s.category_id
    from public.merchant_shipping s where s.merchant_id = p_merchant and public.is_member(p_merchant)
$$;

create function public.set_auto_book(p_merchant uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.merchant_shipping set auto_book = p_on where merchant_id = p_merchant;
end $$;

-- Courier updates move the order forward, never backwards. Called only by
-- the courier webhook (signature already checked) and the booking function.
create function public.apply_courier_update(
  p_courier_order_id text, p_status text, p_note text default null, p_courier text default null,
  p_waybill text default null, p_location jsonb default null, p_eta timestamptz default null,
  p_tracking_url text default null, p_ship_from jsonb default null, p_ship_to jsonb default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_target public.order_status;
  rank_of constant jsonb := '{"paid":1,"packaged":2,"dispatched":3,"arrived":4,"delivered":5}';
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v_order from public.orders where courier_order_id = p_courier_order_id for update;
  if not found then return 'order_not_found'; end if;

  v_target := case lower(coalesce(p_status, ''))
    when 'pending' then 'packaged'
    when 'confirmed' then 'packaged'
    when 'picked_up' then 'dispatched'
    when 'in_transit' then 'dispatched'
    when 'out_for_delivery' then 'arrived'
    when 'completed' then 'delivered'
    when 'delivered' then 'delivered'
    else null end::public.order_status;

  update public.orders set
    last_location = coalesce(p_location, last_location),
    eta = coalesce(p_eta, eta),
    tracking_url = coalesce(case when p_tracking_url ~ '^https://' then p_tracking_url end, tracking_url),
    ship_from = coalesce(p_ship_from, ship_from),
    ship_to = coalesce(p_ship_to, ship_to)
  where id = v_order.id;

  if v_target is not null and v_order.status::text in ('paid', 'packaged', 'dispatched', 'arrived')
     and (rank_of->>v_target::text)::int > (rank_of->>v_order.status::text)::int then
    update public.orders set status = v_target where id = v_order.id;
    insert into public.order_events (order_id, merchant_id, status, note, courier, waybill_number)
    values (v_order.id, v_order.merchant_id, v_target, left(p_note, 300), left(p_courier, 80), left(p_waybill, 80));
    return v_target::text;
  elsif p_note is not null and v_order.status::text in ('packaged', 'dispatched', 'arrived') then
    -- Same step, new news ("arrived at Ibadan hub"): add it to the history.
    insert into public.order_events (order_id, merchant_id, status, note, courier, waybill_number)
    values (v_order.id, v_order.merchant_id, v_order.status, left(p_note, 300), left(p_courier, 80), left(p_waybill, 80));
  end if;
  return 'noted';
end $$;

-- Booking links an order to its courier shipment (only store members' orders).
create function public.link_courier_order(p_order_id uuid, p_courier_order_id text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.orders set courier_order_id = p_courier_order_id where id = p_order_id and courier_order_id is null;
end $$;

revoke all on function public.set_order_delivery(text, jsonb), public.track_lookup(text, text), public.shipping_status(uuid),
  public.set_auto_book(uuid, boolean), public.apply_courier_update(text, text, text, text, text, jsonb, timestamptz, text, jsonb, jsonb),
  public.link_courier_order(uuid, text), public.order_tracking(text)
  from public, anon, authenticated;
grant execute on function public.order_tracking(text), public.track_lookup(text, text) to anon, authenticated;
grant execute on function public.shipping_status(uuid), public.set_auto_book(uuid, boolean) to authenticated;
grant execute on function public.set_order_delivery(text, jsonb), public.apply_courier_update(text, text, text, text, text, jsonb, timestamptz, text, jsonb, jsonb),
  public.link_courier_order(uuid, text), public.order_tracking(text) to service_role;

-- Enterprise stores are Pro with a custom set-up: every Pro gate opens for them.
alter table public.merchants add column enterprise boolean not null default false;

-- Branches: Free 1, Pro 5, Enterprise 50. (Pro keeps room for Enterprise.)
create or replace function public.limit_locations() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_plan text; v_ent boolean; v_count int;
begin
  select plan, enterprise into v_plan, v_ent from public.merchants where id = new.merchant_id;
  select count(*) into v_count from public.merchant_locations where merchant_id = new.merchant_id;
  if v_count >= (case when v_ent then 50 when v_plan = 'pro' then 5 else 1 end) then
    raise exception 'location_limit' using errcode = 'P0001';
  end if;
  return new;
end $$;
