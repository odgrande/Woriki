-- Section C: wholesale-only stores, bundles and priced stall sales.

-- ---------------------------------------------------------------------------
-- Bundles: a set of the store's own items sold together at one price
-- ---------------------------------------------------------------------------
create table public.bundles (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  name        text not null check (length(trim(name)) between 1 and 120),
  description text check (length(description) <= 1000),
  price_kobo  bigint not null check (price_kobo between 100 and 100000000000),
  image_path  text check (length(image_path) <= 300),
  is_active   boolean not null default true,
  sort_order  int not null default 0,
  created_at  timestamptz not null default now(),
  unique (id, merchant_id)
);
create table public.bundle_items (
  bundle_id   uuid not null,
  merchant_id uuid not null,
  variant_id  uuid not null,
  quantity    int not null check (quantity between 1 and 1000),
  primary key (bundle_id, variant_id),
  foreign key (bundle_id, merchant_id) references public.bundles (id, merchant_id) on delete cascade,
  foreign key (variant_id, merchant_id) references public.product_variants (id, merchant_id) on delete cascade
);
create index on public.bundles (merchant_id) where is_active;
create index on public.bundle_items (variant_id);
alter table public.bundles enable row level security;
alter table public.bundle_items enable row level security;
create policy bundles_member_all on public.bundles for all to authenticated
  using (public.is_member(merchant_id)) with check (public.is_member(merchant_id));
create policy bundle_items_member_all on public.bundle_items for all to authenticated
  using (public.is_member(merchant_id)) with check (public.is_member(merchant_id));
grant select, insert, update, delete on public.bundles, public.bundle_items to authenticated;
grant all on public.bundles, public.bundle_items to service_role;

-- A bundle's pieces sit on the order as ordinary lines (stock, holds and
-- refunds work as before), marked with the bundle; the order keeps the
-- saving, so the buyer pays exactly the bundle price.
alter table public.order_items add column bundle_id uuid references public.bundles (id) on delete set null;
alter table public.order_items drop constraint order_items_order_id_variant_id_key;
alter table public.order_items add constraint order_items_line_unique unique nulls not distinct (order_id, variant_id, bundle_id);
alter table public.orders add column bundle_discount_kobo bigint not null default 0;

-- The store page: active bundles, what is inside, how many can be made from stock.
create function public.storefront_bundles(p_merchant_slug text)
returns table (id uuid, name text, description text, price_kobo bigint, image_path text, value_kobo bigint, available int, items jsonb)
language sql stable security definer set search_path = '' as $$
  select b.id, b.name, b.description, b.price_kobo, b.image_path,
         (select sum(bi.quantity * pv.retail_price_kobo)::bigint from public.bundle_items bi join public.product_variants pv on pv.id = bi.variant_id where bi.bundle_id = b.id),
         (select min(floor(greatest(pv.stock_on_hand - pv.stock_reserved, 0)::numeric / bi.quantity))::int
            from public.bundle_items bi join public.product_variants pv on pv.id = bi.variant_id where bi.bundle_id = b.id),
         (select jsonb_agg(jsonb_build_object('variant_id', bi.variant_id, 'quantity', bi.quantity, 'product', p.name, 'label', pv.label,
                   'image_path', pv.image_path, 'retail_price_kobo', pv.retail_price_kobo) order by p.name, pv.label)
            from public.bundle_items bi join public.product_variants pv on pv.id = bi.variant_id join public.products p on p.id = pv.product_id
           where bi.bundle_id = b.id)
    from public.merchants m
    join public.bundles b on b.merchant_id = m.id and b.is_active
   where m.slug = p_merchant_slug
     and (public.store_ready(m.id) or (auth.uid() is not null and public.is_member(m.id)))
     and exists (select 1 from public.bundle_items bi where bi.bundle_id = b.id)
     and not exists (select 1 from public.bundle_items bi join public.product_variants pv on pv.id = bi.variant_id
                      join public.products p on p.id = pv.product_id
                      where bi.bundle_id = b.id and (not pv.is_active or p.archived_at is not null))
   order by b.sort_order, b.created_at
$$;
revoke all on function public.storefront_bundles(text) from public;
grant execute on function public.storefront_bundles(text) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Wholesale only
-- ---------------------------------------------------------------------------
create or replace function public.place_order(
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
  v_items    jsonb;
  v_bundles  jsonb := '[]'::jsonb;
  v_b        record;
  v_discount bigint := 0;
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

  -- Bundles in the cart become their pieces, so stock comes off each piece.
  select coalesce(jsonb_agg(e), '[]'::jsonb) into v_items from jsonb_array_elements(p_items) e where e ? 'variant_id';
  for v_b in
    select (e ->> 'bundle_id')::uuid as bundle_id, sum((e ->> 'quantity')::int)::int as quantity
      from jsonb_array_elements(p_items) e where e ? 'bundle_id' group by 1
  loop
    if v_b.bundle_id is null or v_b.quantity is null or v_b.quantity < 1 or v_b.quantity > 1000 then
      raise exception 'invalid_quantity' using errcode = '22023';
    end if;
    if not exists (select 1 from public.bundles b where b.id = v_b.bundle_id and b.merchant_id = p_merchant_id and b.is_active)
       or not exists (select 1 from public.bundle_items bi where bi.bundle_id = v_b.bundle_id)
       or exists (select 1 from public.bundle_items bi join public.product_variants pv on pv.id = bi.variant_id
                   join public.products p on p.id = pv.product_id
                   where bi.bundle_id = v_b.bundle_id and (not pv.is_active or p.archived_at is not null)) then
      raise exception 'bundle_not_available' using errcode = 'P0001';
    end if;
    v_items := v_items || (select jsonb_agg(jsonb_build_object('variant_id', bi.variant_id, 'quantity', bi.quantity * v_b.quantity))
                             from public.bundle_items bi where bi.bundle_id = v_b.bundle_id);
    v_bundles := v_bundles || jsonb_build_array(jsonb_build_object('bundle_id', v_b.bundle_id, 'quantity', v_b.quantity));
  end loop;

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
      from jsonb_array_elements(v_items) e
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

  -- Wholesale-only stores sell in bulk: online, each product must reach its
  -- wholesale quantity (colours and sizes of one product count together).
  -- Approved wholesalers and the store's own WhatsApp orders are not limited.
  if v_merchant.kind = 'wholesale' and p_channel = 'web' and not p_is_wholesaler then
    perform 1 from (
      select p.id, p.name, p.wholesale_moq, sum((e ->> 'quantity')::int) as qty
        from jsonb_array_elements(p_items) e
        join public.product_variants pv on pv.id = (e ->> 'variant_id')::uuid
        join public.products p on p.id = pv.product_id
       group by p.id, p.name, p.wholesale_moq) t
     where t.qty < t.wholesale_moq;
    if found then
      raise exception 'below_wholesale_minimum' using errcode = 'P0001',
        detail = (select string_agg(t.name || ' (' || t.wholesale_moq || ' pieces)', ', ') from (
          select p.name, p.wholesale_moq, sum((e ->> 'quantity')::int) as qty
            from jsonb_array_elements(p_items) e
            join public.product_variants pv on pv.id = (e ->> 'variant_id')::uuid
            join public.products p on p.id = pv.product_id
           group by p.id, p.name, p.wholesale_moq) t where t.qty < t.wholesale_moq);
    end if;
  end if;

  insert into public.orders (merchant_id, customer_id, channel, status, subtotal_kobo, hold_expires_at)
  values (p_merchant_id, p_customer_id, p_channel, 'pending_payment', 1,
          now() + make_interval(mins => v_merchant.hold_minutes))
  returning * into v_order;

  -- MOQ counts all variants of a product together: 6 gold + 6 silver rings
  -- reach a 12-piece MOQ.
  with cart as (
    select (e ->> 'variant_id')::uuid as variant_id, sum((e ->> 'quantity')::int)::int as quantity
      from jsonb_array_elements(p_items) e
     where e ? 'variant_id'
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

  -- Bundle pieces at their normal price, marked with the bundle; the saving brings the total to the bundle price.
  insert into public.order_items (order_id, merchant_id, variant_id, quantity, unit_price_kobo, price_tier, bundle_id)
  select v_order.id, p_merchant_id, bi.variant_id, bi.quantity * (b ->> 'quantity')::int, pv.retail_price_kobo, 'retail', bi.bundle_id
    from jsonb_array_elements(v_bundles) b
    join public.bundle_items bi on bi.bundle_id = (b ->> 'bundle_id')::uuid
    join public.product_variants pv on pv.id = bi.variant_id;
  select coalesce(sum(((select sum(bi.quantity * pv.retail_price_kobo) from public.bundle_items bi
                          join public.product_variants pv on pv.id = bi.variant_id where bi.bundle_id = bd.id) - bd.price_kobo)
                      * (b ->> 'quantity')::int), 0)
    into v_discount
    from jsonb_array_elements(v_bundles) b join public.bundles bd on bd.id = (b ->> 'bundle_id')::uuid;

  update public.orders
     set subtotal_kobo = (select sum(line_total_kobo) from public.order_items where order_id = v_order.id) - v_discount,
         bundle_discount_kobo = v_discount
   where id = v_order.id
  returning * into v_order;
  if v_order.subtotal_kobo <= 0 then raise exception 'invalid_quantity' using errcode = '22023'; end if;

  insert into public.order_events (order_id, merchant_id, status, note)
  values (v_order.id, p_merchant_id, 'pending_payment', 'Stock held until ' || to_char(v_order.hold_expires_at at time zone 'Africa/Lagos', 'HH24:MI'));

  return v_order;
end $$;

-- ---------------------------------------------------------------------------
-- Stall sales with the money received, so they count in sales reports
-- ---------------------------------------------------------------------------
alter table public.stock_movements add column amount_kobo bigint check (amount_kobo is null or amount_kobo between 0 and 100000000000);
create index on public.stock_movements (merchant_id, created_at desc) where reason = 'sale' and amount_kobo is not null;

-- Same rules as before (members only, applied once per device change); a sale may carry what was paid.
drop function public.record_stock_movement(uuid, int, public.movement_reason, public.sales_channel, uuid, text);
create function public.record_stock_movement(
  p_variant_id uuid, p_delta int, p_reason public.movement_reason,
  p_channel public.sales_channel default 'shop',
  p_client_op_id uuid default null, p_note text default null, p_amount_kobo bigint default null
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
  if p_amount_kobo is not null and (p_reason <> 'sale' or p_amount_kobo < 0) then
    raise exception 'amount_only_for_sales' using errcode = '22023';
  end if;

  insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, client_op_id, note, created_by, amount_kobo)
  values (v_variant.merchant_id, p_variant_id, p_delta, p_reason, p_channel, p_client_op_id, p_note, auth.uid(), p_amount_kobo)
  on conflict (client_op_id) do nothing
  returning id into v_id;

  if v_id is null then
    return v_variant;  -- already applied
  end if;

  update public.product_variants set stock_on_hand = stock_on_hand + p_delta
   where id = p_variant_id returning * into v_variant;
  return v_variant;
end $$;
revoke all on function public.record_stock_movement(uuid, int, public.movement_reason, public.sales_channel, uuid, text, bigint) from public, anon;
grant execute on function public.record_stock_movement(uuid, int, public.movement_reason, public.sales_channel, uuid, text, bigint) to authenticated, service_role;
