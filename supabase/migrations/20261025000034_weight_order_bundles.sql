-- Weight for courier prices, and bundles shown as bundles on every receipt.
--
-- * Each product can carry its weight per piece. Courier prices use it (and a
--   parcel size to match), so heavy goods are priced as heavy goods.
-- * Each order keeps a copy of the bundles it was sold with (name, price,
--   how many), so emails, tracking and receipts show "1 x Starter set" with
--   its contents, and an edited or deleted bundle never changes an old receipt.

-- ---------------------------------------------------------------------------
-- Weight
-- ---------------------------------------------------------------------------
alter table public.products add column weight_kg numeric(9, 3) check (weight_kg is null or (weight_kg > 0 and weight_kg <= 1000));
grant insert (weight_kg), update (weight_kg) on public.products to authenticated;

-- ---------------------------------------------------------------------------
-- Bundles as sold
-- ---------------------------------------------------------------------------
create table public.order_bundles (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null,
  merchant_id uuid not null,
  bundle_id   uuid references public.bundles (id) on delete set null,
  name        text not null,
  price_kobo  bigint not null,
  quantity    int not null check (quantity > 0),
  foreign key (order_id, merchant_id) references public.orders (id, merchant_id) on delete cascade
);
create index on public.order_bundles (order_id);
alter table public.order_bundles enable row level security;
create policy order_bundles_member_read on public.order_bundles for select to authenticated using (public.is_member(merchant_id));
grant select on public.order_bundles to authenticated;
grant all on public.order_bundles to service_role;

-- Orders already placed with a bundle (the founders' tests) get their copy too.
insert into public.order_bundles (order_id, merchant_id, bundle_id, name, price_kobo, quantity)
select o.id, o.merchant_id, b.id, b.name, b.price_kobo,
       min(oi.quantity / bi.quantity)
  from public.orders o
  join public.order_items oi on oi.order_id = o.id and oi.bundle_id is not null
  join public.bundles b on b.id = oi.bundle_id
  join public.bundle_items bi on bi.bundle_id = b.id and bi.variant_id = oi.variant_id
 group by o.id, o.merchant_id, b.id, b.name, b.price_kobo;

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
  -- A copy of each bundle as sold, so receipts never change if the bundle is edited later.
  insert into public.order_bundles (order_id, merchant_id, bundle_id, name, price_kobo, quantity)
  select v_order.id, p_merchant_id, bd.id, bd.name, bd.price_kobo, (b ->> 'quantity')::int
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
    'delivery_fee_kobo', o.delivery_fee_kobo,
    'total_kobo', o.subtotal_kobo + o.delivery_fee_kobo,
    'hold_expires_at', o.hold_expires_at,
    'payment_url', case when o.status = 'pending_payment' and o.hold_expires_at > now() then o.payment_url end,
    'delivery', case when o.delivery is null then null else jsonb_strip_nulls(jsonb_build_object(
        'method', o.delivery->>'method', 'city', o.delivery->>'city', 'state', o.delivery->>'state', 'pickup', o.delivery->>'pickup', 'courier', o.delivery->>'courier')) end,
    'tracking_url', o.tracking_url,
    'ship_from', o.ship_from, 'ship_to', o.ship_to, 'last_location', o.last_location, 'eta', o.eta,
    'digital_only', not exists (select 1 from public.order_items oi join public.product_variants v on v.id = oi.variant_id
                                 join public.products p on p.id = v.product_id where oi.order_id = o.id and not p.is_digital),
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'name', p.name, 'label', v.label, 'quantity', oi.quantity, 'bundle_id', oi.bundle_id,
                'unit_price_kobo', oi.unit_price_kobo, 'price_tier', oi.price_tier, 'image_path', v.image_path,
                'digital', p.is_digital,
                'download_url', case when p.is_digital and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered') then p.digital_url end
              ) order by p.name, v.label), '[]'::jsonb)
                from public.order_items oi
                join public.product_variants v on v.id = oi.variant_id
                join public.products p on p.id = v.product_id
               where oi.order_id = o.id),
    'bundles', (select coalesce(jsonb_agg(jsonb_build_object('bundle_id', ob.bundle_id, 'name', ob.name, 'price_kobo', ob.price_kobo, 'quantity', ob.quantity) order by ob.name), '[]'::jsonb)
                 from public.order_bundles ob where ob.order_id = o.id),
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
      when p.kind in ('referral_joined', 'referral_reward', 'trial_started', 'trial_ending', 'trial_ended',
                      'store_approved', 'store_declined', 'finish_store') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and mm.role = 'owner' and u.email is not null)
      else array[]::text[]
    end,
    p.data || jsonb_build_object(
      'store', (select jsonb_build_object('name', m.name, 'slug', m.slug) from public.merchants m where m.id = p.merchant_id),
      'customer', (select jsonb_build_object('name', c.name, 'business', c.business_name, 'phone', c.phone) from public.customers c where c.id = p.customer_id),
      'order', (select jsonb_build_object(
          'reference', o.reference, 'tracking_token', o.tracking_token, 'subtotal_kobo', o.subtotal_kobo, 'delivery_fee_kobo', o.delivery_fee_kobo, 'courier', o.delivery ->> 'courier', 'channel', o.channel,
          'items', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.name, 'label', v.label, 'quantity', oi.quantity, 'unit_price_kobo', oi.unit_price_kobo, 'bundle_id', oi.bundle_id) order by pr.name), '[]'::jsonb)
                      from public.order_items oi join public.product_variants v on v.id = oi.variant_id join public.products pr on pr.id = v.product_id
                     where oi.order_id = o.id),
          'bundles', (select coalesce(jsonb_agg(jsonb_build_object('bundle_id', ob.bundle_id, 'name', ob.name, 'price_kobo', ob.price_kobo, 'quantity', ob.quantity) order by ob.name), '[]'::jsonb)
                        from public.order_bundles ob where ob.order_id = o.id))
        from public.orders o where o.id = p.order_id)
    )
  from picked p;
end $$;

select 'migration 34 ok' as done;
