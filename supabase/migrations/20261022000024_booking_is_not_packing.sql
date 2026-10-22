-- Two honest-timeline fixes.
-- 1. Booking a courier is not packing. Shipbubble's first states ("pending",
--    "confirmed") mean "booked, waiting for pickup": the order stays Paid and
--    the booking is added to its history. Only the store marks it Packed, and
--    the courier's pickup moves it to Sent.
-- 2. "Stock held until 06:00" is Lagos time, not UTC.

create or replace function public.apply_courier_update(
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
    when 'pending' then null
    when 'confirmed' then null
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
  elsif p_note is not null and v_order.status::text in ('paid', 'packaged', 'dispatched', 'arrived') then
    -- Same step, new news ("courier booked", "arrived at Ibadan hub"): add it to the history.
    insert into public.order_events (order_id, merchant_id, status, note, courier, waybill_number)
    values (v_order.id, v_order.merchant_id, v_order.status, left(p_note, 300), left(p_courier, 80), left(p_waybill, 80));
  end if;
  return 'noted';
end $$;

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
  values (v_order.id, p_merchant_id, 'pending_payment', 'Stock held until ' || to_char(v_order.hold_expires_at at time zone 'Africa/Lagos', 'HH24:MI'));

  return v_order;
end $$;
