-- Woriki core schema.
--
-- Rules this file enforces:
--   * Every row belongs to one merchant. Child rows carry merchant_id and a
--     composite foreign key, so a variant can never point at another
--     merchant's product.
--   * Money is integer kobo (bigint). No floats, no NUMERIC rounding.
--   * Stock is one number per variant (stock_on_hand). Web, WhatsApp and the
--     shop floor all draw from it. Holds for unpaid carts live in
--     stock_reserved, so available = on_hand - reserved.
--   * Stock and order state only change through the functions at the bottom.
--     Clients get no UPDATE on stock columns.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Types
-- ---------------------------------------------------------------------------
create type public.member_role      as enum ('owner', 'staff');
create type public.customer_tier    as enum ('retail', 'wholesale');
create type public.wholesale_status as enum ('none', 'pending', 'approved', 'rejected');
create type public.sales_channel    as enum ('web', 'whatsapp', 'shop', 'import');
create type public.movement_reason  as enum ('restock', 'sale', 'adjustment', 'return', 'count');
create type public.order_status     as enum (
  'pending_payment',  -- stock held, waiting for Paystack
  'paid',
  'packaged',
  'dispatched',       -- waybill sent
  'arrived',          -- at the motor park / pickup point
  'delivered',
  'cancelled',
  'expired',          -- hold ran out before payment; stock released
  'refund_due',       -- money arrived but the order cannot be filled
  'refunded'
);

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.merchants (
  id                  uuid primary key default gen_random_uuid(),
  slug                text not null unique check (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$'),
  name                text not null check (length(name) between 2 and 80),
  whatsapp_phone      text check (whatsapp_phone ~ '^\+?[0-9]{10,15}$'),
  -- When true, anyone who buys at least the product's MOQ gets the wholesale
  -- price. Approved wholesalers always get it, at any quantity.
  qty_unlocks_wholesale boolean not null default true,
  hold_minutes        int not null default 15 check (hold_minutes between 5 and 120),
  max_open_holds      int not null default 3 check (max_open_holds between 1 and 20),
  created_at          timestamptz not null default now()
);

create table public.merchant_members (
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  user_id     uuid not null references auth.users (id) on delete cascade,
  role        public.member_role not null default 'staff',
  created_at  timestamptz not null default now(),
  primary key (merchant_id, user_id)
);

create table public.customers (
  id               uuid primary key default gen_random_uuid(),
  merchant_id      uuid not null references public.merchants (id) on delete cascade,
  user_id          uuid references auth.users (id) on delete set null,
  name             text not null check (length(name) between 1 and 80),
  phone            text not null check (phone ~ '^\+?[0-9]{10,15}$'),
  email            text,
  tier             public.customer_tier not null default 'retail',
  wholesale_status public.wholesale_status not null default 'none',
  business_name    text,
  created_at       timestamptz not null default now(),
  unique (merchant_id, phone),
  unique (merchant_id, user_id),
  unique (id, merchant_id)
);

create table public.products (
  id            uuid primary key default gen_random_uuid(),
  merchant_id   uuid not null references public.merchants (id) on delete cascade,
  name          text not null check (length(name) between 1 and 120),
  description   text,
  -- Minimum pieces (across all variants of this product) for the wholesale
  -- price when the buyer is not an approved wholesaler.
  wholesale_moq int not null default 12 check (wholesale_moq >= 1),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (id, merchant_id)
);

create table public.product_variants (
  id                   uuid primary key default gen_random_uuid(),
  merchant_id          uuid not null,
  product_id           uuid not null,
  sku                  text not null check (sku ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$'),
  label                text not null default '',            -- "Gold / Size 7"
  options              jsonb not null default '{}'::jsonb,  -- {"colour":"Gold","size":"7"}
  swatch_hex           text check (swatch_hex ~ '^#[0-9A-Fa-f]{6}$'),
  image_path           text,
  retail_price_kobo    bigint not null check (retail_price_kobo > 0),
  wholesale_price_kobo bigint not null check (wholesale_price_kobo > 0),
  stock_on_hand        int not null default 0,
  stock_reserved       int not null default 0 check (stock_reserved >= 0),
  is_active            boolean not null default true,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  foreign key (product_id, merchant_id) references public.products (id, merchant_id) on delete cascade,
  unique (merchant_id, sku),
  unique (id, merchant_id),
  check (wholesale_price_kobo <= retail_price_kobo)
);
-- stock_on_hand is deliberately allowed below zero. A sale on the shop floor
-- has already happened by the time it syncs, so it is recorded, never
-- refused. A negative count shows up on the dashboard as "recount needed".
-- Online orders can never cause it: they must reserve available stock first.

create table public.orders (
  id                uuid primary key default gen_random_uuid(),
  merchant_id       uuid not null references public.merchants (id) on delete cascade,
  customer_id       uuid not null,
  reference         text not null unique
                    default ('WRK-' || upper(encode(gen_random_bytes(4), 'hex'))),
  tracking_token    text not null unique default encode(gen_random_bytes(16), 'hex'),
  channel           public.sales_channel not null,
  status            public.order_status not null default 'pending_payment',
  subtotal_kobo     bigint not null check (subtotal_kobo > 0),
  hold_expires_at   timestamptz,
  payment_reference text unique,
  paid_amount_kobo  bigint,
  paid_at           timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  foreign key (customer_id, merchant_id) references public.customers (id, merchant_id),
  unique (id, merchant_id)
);

create table public.order_items (
  id              uuid primary key default gen_random_uuid(),
  order_id        uuid not null,
  merchant_id     uuid not null,
  variant_id      uuid not null,
  quantity        int not null check (quantity > 0),
  unit_price_kobo bigint not null check (unit_price_kobo > 0),
  price_tier      public.customer_tier not null,
  line_total_kobo bigint generated always as (quantity * unit_price_kobo) stored,
  foreign key (order_id, merchant_id)   references public.orders (id, merchant_id) on delete cascade,
  foreign key (variant_id, merchant_id) references public.product_variants (id, merchant_id),
  unique (order_id, variant_id)
);

create table public.order_events (
  id             bigint generated always as identity primary key,
  order_id       uuid not null,
  merchant_id    uuid not null,
  status         public.order_status not null,
  note           text,
  courier        text,
  waybill_number text,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  foreign key (order_id, merchant_id) references public.orders (id, merchant_id) on delete cascade
);

create table public.stock_movements (
  id           bigint generated always as identity primary key,
  merchant_id  uuid not null,
  variant_id   uuid not null,
  delta        int not null check (delta <> 0),
  reason       public.movement_reason not null,
  channel      public.sales_channel not null,
  order_id     uuid,
  -- Set by the offline shop app. Replaying the same queued change is a no-op.
  client_op_id uuid unique,
  note         text,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  foreign key (variant_id, merchant_id) references public.product_variants (id, merchant_id) on delete cascade
);

create index on public.products (merchant_id) where is_active;
create index on public.product_variants (product_id);
create index on public.orders (merchant_id, created_at desc);
create index on public.orders (customer_id);
create index on public.orders (hold_expires_at) where status = 'pending_payment';
create index on public.order_items (order_id);
create index on public.order_events (order_id, created_at);
create index on public.stock_movements (variant_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- True for the service key (edge functions) and for a direct admin session.
create function public.is_service_role() returns boolean
language sql stable as $$
  select coalesce(auth.jwt() ->> 'role', '') = 'service_role' or session_user = 'postgres'
$$;

-- "0803 123 4567", "234-803-123-4567" and "+2348031234567" are one customer.
create function public.normalise_phone(p text) returns text
language sql immutable as $$
  select case
    when d ~ '^0[0-9]{10}$'   then '+234' || substr(d, 2)
    when d ~ '^234[0-9]{10}$' then '+' || d
    else d
  end
  from (select regexp_replace(coalesce(p, ''), '[\s().-]', '', 'g') as d) s
$$;

create function public.is_member(p_merchant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_service_role()
      or exists (select 1 from public.merchant_members m
                 where m.merchant_id = p_merchant_id and m.user_id = auth.uid())
$$;

-- The pricing rule from the merchant brief: an approved wholesaler gets the
-- wholesale price at any quantity; anyone else gets it from the product's MOQ
-- when the merchant allows that; otherwise retail.
create function public.price_rule(
  p_retail_kobo bigint, p_wholesale_kobo bigint,
  p_is_wholesaler boolean, p_product_qty int, p_moq int, p_qty_unlocks boolean
) returns table (unit_price_kobo bigint, price_tier public.customer_tier)
language sql immutable as $$
  select case when w then p_wholesale_kobo else p_retail_kobo end,
         case when w then 'wholesale'::public.customer_tier else 'retail'::public.customer_tier end
  from (select p_is_wholesaler or (p_qty_unlocks and p_product_qty >= p_moq) as w) s
$$;

create function public.touch_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger products_touch before update on public.products
  for each row execute function public.touch_updated_at();
create trigger variants_touch before update on public.product_variants
  for each row execute function public.touch_updated_at();
create trigger orders_touch before update on public.orders
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Orders: hold stock, take payment, release holds
-- ---------------------------------------------------------------------------

-- Internal. Holds stock for every line in one transaction, prices the lines,
-- and creates the order. Either every line is held or nothing is.
create function public.place_order(
  p_merchant_id uuid, p_customer_id uuid, p_items jsonb,
  p_channel public.sales_channel, p_is_wholesaler boolean
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_merchant public.merchants;
  v_order    public.orders;
  v_line     record;
  v_rows     int;
  v_open     int;
begin
  select * into v_merchant from public.merchants where id = p_merchant_id;
  if not found then
    raise exception 'merchant_not_found' using errcode = 'P0002';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'empty_cart' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 200 then
    raise exception 'cart_too_large' using errcode = '22023';
  end if;

  -- Serialise checkouts per customer so the open-hold limit cannot be raced.
  perform 1 from public.customers
    where id = p_customer_id and merchant_id = p_merchant_id for update;
  if not found then
    raise exception 'customer_not_found' using errcode = 'P0002';
  end if;

  select count(*) into v_open from public.orders
    where customer_id = p_customer_id and status = 'pending_payment' and hold_expires_at > now();
  if v_open >= v_merchant.max_open_holds then
    raise exception 'too_many_open_orders' using errcode = 'P0001';
  end if;

  -- Merge duplicate lines and lock variants in id order, so two carts that
  -- touch the same variants can never deadlock.
  for v_line in
    select (e ->> 'variant_id')::uuid as variant_id, sum((e ->> 'quantity')::int)::int as quantity
      from jsonb_array_elements(p_items) e
     group by 1
     order by 1
  loop
    if v_line.variant_id is null or v_line.quantity is null
       or v_line.quantity < 1 or v_line.quantity > 100000 then
      raise exception 'invalid_quantity' using errcode = '22023';
    end if;
    update public.product_variants pv
       set stock_reserved = pv.stock_reserved + v_line.quantity
     where pv.id = v_line.variant_id
       and pv.merchant_id = p_merchant_id
       and pv.is_active
       and pv.stock_on_hand - pv.stock_reserved >= v_line.quantity;
    get diagnostics v_rows = row_count;
    if v_rows = 0 then
      raise exception 'insufficient_stock'
        using errcode = 'P0001',
              detail = coalesce((select sku from public.product_variants where id = v_line.variant_id), 'unknown');
    end if;
  end loop;

  insert into public.orders (merchant_id, customer_id, channel, status, subtotal_kobo, hold_expires_at)
  values (p_merchant_id, p_customer_id, p_channel, 'pending_payment', 1,
          now() + make_interval(mins => v_merchant.hold_minutes))
  returning * into v_order;

  -- MOQ counts all variants of a product together: 6 gold + 6 silver rings
  -- reach a 12-piece MOQ.
  with cart as (
    select (e ->> 'variant_id')::uuid as variant_id, sum((e ->> 'quantity')::int)::int as quantity
      from jsonb_array_elements(p_items) e
     group by 1
  ), lines as (
    select c.variant_id, c.quantity, pv.retail_price_kobo, pv.wholesale_price_kobo, p.wholesale_moq,
           (sum(c.quantity) over (partition by pv.product_id))::int as product_qty
      from cart c
      join public.product_variants pv on pv.id = c.variant_id
      join public.products p on p.id = pv.product_id
  )
  insert into public.order_items (order_id, merchant_id, variant_id, quantity, unit_price_kobo, price_tier)
  select v_order.id, p_merchant_id, l.variant_id, l.quantity, pr.unit_price_kobo, pr.price_tier
    from lines l
   cross join lateral public.price_rule(l.retail_price_kobo, l.wholesale_price_kobo, p_is_wholesaler,
                                        l.product_qty, l.wholesale_moq, v_merchant.qty_unlocks_wholesale) pr;

  update public.orders
     set subtotal_kobo = (select sum(line_total_kobo) from public.order_items where order_id = v_order.id)
   where id = v_order.id
  returning * into v_order;

  insert into public.order_events (order_id, merchant_id, status, note)
  values (v_order.id, p_merchant_id, 'pending_payment', 'Stock held until ' || to_char(v_order.hold_expires_at, 'HH24:MI'));

  return v_order;
end $$;

-- Public checkout. Anyone can call it; the wholesale price at any quantity is
-- only given to a signed-in customer whose wholesale account is approved.
-- A phone number alone never unlocks it, because phone numbers are not secret.
create function public.checkout(
  p_merchant_slug text, p_name text, p_phone text, p_items jsonb,
  p_channel public.sales_channel default 'web'
) returns table (order_reference text, tracking_token text, subtotal_kobo bigint, hold_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_merchant_id uuid;
  v_customer    public.customers;
  v_order       public.orders;
  v_wholesaler  boolean := false;
  v_phone       text := public.normalise_phone(p_phone);
begin
  select id into v_merchant_id from public.merchants where slug = p_merchant_slug;
  if not found then
    raise exception 'merchant_not_found' using errcode = 'P0002';
  end if;

  if auth.uid() is not null then
    select * into v_customer from public.customers
     where merchant_id = v_merchant_id and user_id = auth.uid();
  end if;

  if v_customer.id is null then
    insert into public.customers (merchant_id, name, phone)
    values (v_merchant_id, trim(p_name), v_phone)
    on conflict (merchant_id, phone) do nothing;
    select * into v_customer from public.customers
     where merchant_id = v_merchant_id and phone = v_phone;
  else
    v_wholesaler := v_customer.wholesale_status = 'approved';
  end if;

  -- Only staff can record WhatsApp or shop orders on a customer's behalf.
  if p_channel <> 'web' and not public.is_member(v_merchant_id) then
    raise exception 'channel_not_allowed' using errcode = '42501';
  end if;

  v_order := public.place_order(v_merchant_id, v_customer.id, p_items, p_channel, v_wholesaler);
  return query select v_order.reference, v_order.tracking_token, v_order.subtotal_kobo, v_order.hold_expires_at;
end $$;

-- Called by the Paystack webhook (service role) after it has verified the
-- signature and re-checked the transaction with Paystack's verify endpoint.
-- Safe to call twice with the same payment reference.
create function public.confirm_payment(
  p_order_reference text, p_payment_reference text, p_amount_kobo bigint
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_line  record;
  v_rows  int;
begin
  if not public.is_service_role() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_order from public.orders where reference = p_order_reference for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  -- Same payment delivered again: nothing to do.
  if v_order.payment_reference = p_payment_reference then
    return v_order;
  end if;

  -- A second, different payment for an order that is already settled.
  if v_order.payment_reference is not null then
    insert into public.order_events (order_id, merchant_id, status, note)
    values (v_order.id, v_order.merchant_id, v_order.status,
            'Second payment ' || p_payment_reference || ' received. Refund it.');
    return v_order;
  end if;

  if v_order.status = 'pending_payment' and p_amount_kobo = v_order.subtotal_kobo then
    -- Turn the hold into a sale.
    for v_line in select variant_id, quantity from public.order_items
                   where order_id = v_order.id order by variant_id loop
      update public.product_variants
         set stock_on_hand = stock_on_hand - v_line.quantity,
             stock_reserved = stock_reserved - v_line.quantity
       where id = v_line.variant_id;
      insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, order_id)
      values (v_order.merchant_id, v_line.variant_id, -v_line.quantity, 'sale', v_order.channel, v_order.id);
    end loop;
    update public.orders
       set status = 'paid', payment_reference = p_payment_reference,
           paid_amount_kobo = p_amount_kobo, paid_at = now(), hold_expires_at = null
     where id = v_order.id returning * into v_order;
    insert into public.order_events (order_id, merchant_id, status, note)
    values (v_order.id, v_order.merchant_id, 'paid', 'Paid by Paystack ' || p_payment_reference);
    return v_order;
  end if;

  if v_order.status = 'expired' and p_amount_kobo = v_order.subtotal_kobo then
    -- The hold ran out but the money still came. Take the stock if it is
    -- still there; otherwise the money must go back.
    begin
      for v_line in select variant_id, quantity from public.order_items
                     where order_id = v_order.id order by variant_id loop
        update public.product_variants
           set stock_on_hand = stock_on_hand - v_line.quantity
         where id = v_line.variant_id
           and stock_on_hand - stock_reserved >= v_line.quantity;
        get diagnostics v_rows = row_count;
        if v_rows = 0 then
          raise exception 'late_payment_no_stock';
        end if;
        insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, order_id)
        values (v_order.merchant_id, v_line.variant_id, -v_line.quantity, 'sale', v_order.channel, v_order.id);
      end loop;
      update public.orders
         set status = 'paid', payment_reference = p_payment_reference,
             paid_amount_kobo = p_amount_kobo, paid_at = now()
       where id = v_order.id returning * into v_order;
      insert into public.order_events (order_id, merchant_id, status, note)
      values (v_order.id, v_order.merchant_id, 'paid', 'Paid after the hold expired; stock was still available');
      return v_order;
    exception when raise_exception then
      null; -- every change in this block is rolled back; fall through to refund
    end;
  end if;

  -- Wrong amount, cancelled order, or stock gone: keep the money on record
  -- and flag it for refund. Release any hold this order still has.
  if v_order.status = 'pending_payment' then
    update public.product_variants pv
       set stock_reserved = pv.stock_reserved - oi.quantity
      from public.order_items oi
     where oi.order_id = v_order.id and pv.id = oi.variant_id;
  end if;
  update public.orders
     set status = 'refund_due', payment_reference = p_payment_reference,
         paid_amount_kobo = p_amount_kobo, paid_at = now(), hold_expires_at = null
   where id = v_order.id returning * into v_order;
  insert into public.order_events (order_id, merchant_id, status, note)
  values (v_order.id, v_order.merchant_id, 'refund_due',
          'Received ' || p_amount_kobo || ' kobo; order could not be filled');
  return v_order;
end $$;

-- Releases every hold whose time is up. Run every minute by pg_cron.
create function public.release_expired_holds() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_order record;
  v_count int := 0;
begin
  for v_order in
    select id, merchant_id from public.orders
     where status = 'pending_payment' and hold_expires_at <= now()
     order by hold_expires_at
     for update skip locked
  loop
    update public.product_variants pv
       set stock_reserved = pv.stock_reserved - oi.quantity
      from public.order_items oi
     where oi.order_id = v_order.id and pv.id = oi.variant_id;
    update public.orders set status = 'expired' where id = v_order.id;
    insert into public.order_events (order_id, merchant_id, status, note)
    values (v_order.id, v_order.merchant_id, 'expired', 'Not paid in time; stock released');
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;

-- Staff move a paid order along the delivery steps the customer can see.
create function public.update_order_status(
  p_order_id uuid, p_status public.order_status,
  p_note text default null, p_courier text default null, p_waybill text default null
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_ok    boolean;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found or not public.is_member(v_order.merchant_id) then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;

  v_ok := case
    when p_status = 'packaged'   then v_order.status = 'paid'
    when p_status = 'dispatched' then v_order.status in ('paid', 'packaged')
    when p_status = 'arrived'    then v_order.status = 'dispatched'
    when p_status = 'delivered'  then v_order.status in ('dispatched', 'arrived')
    when p_status = 'refunded'   then v_order.status = 'refund_due'
    else false
  end;
  if not v_ok then
    raise exception 'invalid_status_change' using errcode = '22023',
      detail = v_order.status::text || ' -> ' || p_status::text;
  end if;

  update public.orders set status = p_status where id = p_order_id returning * into v_order;
  insert into public.order_events (order_id, merchant_id, status, note, courier, waybill_number, created_by)
  values (v_order.id, v_order.merchant_id, p_status, p_note, p_courier, p_waybill, auth.uid());
  return v_order;
end $$;

-- ---------------------------------------------------------------------------
-- Stock changes from the shop floor, restocks and counts
-- ---------------------------------------------------------------------------
-- p_client_op_id is generated on the device when the change is made, so a
-- change queued offline and sent twice is applied once.
create function public.record_stock_movement(
  p_variant_id uuid, p_delta int, p_reason public.movement_reason,
  p_channel public.sales_channel default 'shop',
  p_client_op_id uuid default null, p_note text default null
) returns public.product_variants
language plpgsql security definer set search_path = '' as $$
declare
  v_variant public.product_variants;
  v_id      bigint;
begin
  select * into v_variant from public.product_variants where id = p_variant_id;
  if not found or not public.is_member(v_variant.merchant_id) then
    raise exception 'variant_not_found' using errcode = 'P0002';
  end if;
  if p_delta = 0 or abs(p_delta) > 100000 then
    raise exception 'invalid_quantity' using errcode = '22023';
  end if;
  if p_reason = 'sale' and p_delta > 0 then
    raise exception 'sale_must_reduce_stock' using errcode = '22023';
  end if;

  insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, client_op_id, note, created_by)
  values (v_variant.merchant_id, p_variant_id, p_delta, p_reason, p_channel, p_client_op_id, p_note, auth.uid())
  on conflict (client_op_id) do nothing
  returning id into v_id;

  if v_id is null then
    return v_variant;  -- already applied
  end if;

  update public.product_variants set stock_on_hand = stock_on_hand + p_delta
   where id = p_variant_id returning * into v_variant;
  return v_variant;
end $$;

-- ---------------------------------------------------------------------------
-- Public reads
-- ---------------------------------------------------------------------------
-- The storefront catalogue. Wholesale prices are public (with the MOQ) when
-- the merchant lets quantity unlock them; otherwise only approved
-- wholesalers see them.
create function public.storefront_catalog(p_merchant_slug text)
returns table (
  product_id uuid, product_name text, description text, wholesale_moq int,
  variant_id uuid, sku text, label text, options jsonb, swatch_hex text, image_path text,
  retail_price_kobo bigint, wholesale_price_kobo bigint, available int, you_are_wholesaler boolean
)
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.merchants where slug = p_merchant_slug),
       me as (
         select coalesce(bool_or(c.wholesale_status = 'approved'), false) as w
           from public.customers c, m
          where c.merchant_id = m.id and auth.uid() is not null and c.user_id = auth.uid()
       )
  select p.id, p.name, p.description, p.wholesale_moq,
         v.id, v.sku, v.label, v.options, v.swatch_hex, v.image_path,
         v.retail_price_kobo,
         case when me.w or m.qty_unlocks_wholesale then v.wholesale_price_kobo end,
         greatest(v.stock_on_hand - v.stock_reserved, 0),
         me.w
    from m
    join public.products p on p.merchant_id = m.id and p.is_active
    join public.product_variants v on v.product_id = p.id and v.is_active
    cross join me
   order by p.created_at, p.id, v.sku
$$;

-- What a customer sees from the tracking link. No phone, no surname.
create function public.order_tracking(p_tracking_token text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'reference', o.reference,
    'merchant', m.name,
    'status', o.status,
    'customer_first_name', split_part(c.name, ' ', 1),
    'subtotal_kobo', o.subtotal_kobo,
    'hold_expires_at', o.hold_expires_at,
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'name', p.name, 'label', v.label, 'quantity', oi.quantity,
                'unit_price_kobo', oi.unit_price_kobo) order by p.name, v.label), '[]'::jsonb)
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

-- ---------------------------------------------------------------------------
-- Row level security and grants
-- ---------------------------------------------------------------------------
alter table public.merchants        enable row level security;
alter table public.merchant_members enable row level security;
alter table public.customers        enable row level security;
alter table public.products         enable row level security;
alter table public.product_variants enable row level security;
alter table public.orders           enable row level security;
alter table public.order_items      enable row level security;
alter table public.order_events     enable row level security;
alter table public.stock_movements  enable row level security;

-- Start from nothing, then grant only what each role needs.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

grant select on public.merchants, public.merchant_members, public.customers, public.products,
               public.product_variants, public.orders, public.order_items, public.order_events,
               public.stock_movements to authenticated;
grant update (name, whatsapp_phone, qty_unlocks_wholesale, hold_minutes, max_open_holds)
  on public.merchants to authenticated;
grant insert (merchant_id, name, description, wholesale_moq, is_active),
      update (name, description, wholesale_moq, is_active)
  on public.products to authenticated;
-- No stock columns here: stock only moves through the functions above.
grant insert (merchant_id, product_id, sku, label, options, swatch_hex, image_path,
              retail_price_kobo, wholesale_price_kobo, is_active),
      update (sku, label, options, swatch_hex, image_path,
              retail_price_kobo, wholesale_price_kobo, is_active)
  on public.product_variants to authenticated;
grant update (name, email, tier, wholesale_status, business_name)
  on public.customers to authenticated;

create policy merchants_member_read on public.merchants for select to authenticated
  using (public.is_member(id));
create policy merchants_owner_update on public.merchants for update to authenticated
  using (exists (select 1 from public.merchant_members m
                  where m.merchant_id = merchants.id and m.user_id = auth.uid() and m.role = 'owner'));

create policy members_read on public.merchant_members for select to authenticated
  using (public.is_member(merchant_id));

create policy customers_member_read on public.customers for select to authenticated
  using (public.is_member(merchant_id) or user_id = auth.uid());
create policy customers_member_update on public.customers for update to authenticated
  using (public.is_member(merchant_id));

create policy products_member_all on public.products for all to authenticated
  using (public.is_member(merchant_id)) with check (public.is_member(merchant_id));
create policy variants_member_all on public.product_variants for all to authenticated
  using (public.is_member(merchant_id)) with check (public.is_member(merchant_id));

create policy orders_read on public.orders for select to authenticated
  using (public.is_member(merchant_id)
         or exists (select 1 from public.customers c where c.id = customer_id and c.user_id = auth.uid()));
create policy order_items_read on public.order_items for select to authenticated
  using (public.is_member(merchant_id)
         or exists (select 1 from public.orders o join public.customers c on c.id = o.customer_id
                     where o.id = order_id and c.user_id = auth.uid()));
create policy order_events_read on public.order_events for select to authenticated
  using (public.is_member(merchant_id)
         or exists (select 1 from public.orders o join public.customers c on c.id = o.customer_id
                     where o.id = order_id and c.user_id = auth.uid()));
create policy movements_member_read on public.stock_movements for select to authenticated
  using (public.is_member(merchant_id));

grant execute on function public.checkout(text, text, text, jsonb, public.sales_channel) to anon, authenticated;
grant execute on function public.storefront_catalog(text)                              to anon, authenticated;
grant execute on function public.order_tracking(text)                                  to anon, authenticated;
grant execute on function public.update_order_status(uuid, public.order_status, text, text, text) to authenticated;
grant execute on function public.record_stock_movement(uuid, int, public.movement_reason, public.sales_channel, uuid, text) to authenticated;
grant execute on function public.is_member(uuid)       to authenticated;
grant execute on function public.is_service_role()     to anon, authenticated;
grant execute on function public.price_rule(bigint, bigint, boolean, int, int, boolean) to anon, authenticated;
grant execute on function public.normalise_phone(text) to anon, authenticated;
-- confirm_payment, release_expired_holds and place_order: service role only.
grant all on all tables in schema public to service_role;
grant execute on all functions in schema public to service_role;
