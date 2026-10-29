-- WhatsApp orders, recorded and automatic (with "Bachs Connect only").
--
-- A store without its own active Bachs account takes orders on WhatsApp and
-- is paid by the buyer directly. Woriki still does the rest by itself: the
-- order gets a WRK- number and a tracking link, its pieces are held (24 hours
-- unless the store sets another time) and go back on sale by themselves if
-- the store does not confirm, the store is emailed, and when the store taps
-- "Payment received" the pieces come off stock and the usual steps follow
-- (packed, sent, delivered) with the buyer's tracking page and emails.
--
-- Woriki never takes, holds or sees that money. Such orders are marked
-- pay_route = 'direct' and keep paid_at empty, so they are left out of every
-- balance, payout, ranking, Spotlight and Throne count (those count only
-- payments Woriki's payment provider confirmed).

alter table public.orders
  add column pay_route text not null default 'online' check (pay_route in ('online', 'direct')),
  add column paid_direct_at timestamptz;
alter table public.merchants
  add column direct_hold_hours int not null default 24 check (direct_hold_hours between 1 and 72),
  add column pay_note text check (char_length(pay_note) <= 300);
grant update (direct_hold_hours, pay_note) on public.merchants to authenticated;

-- The gate: 'direct' for a store that cannot take online payments (the same limits apply).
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
  -- No store's money comes through Woriki: online payment needs the store's own active Bachs account.
  if not public.store_pays_online(p_merchant_slug) then return 'direct'; end if;
  return 'ok';
end $$;

-- The checkout server turns a just-placed order into a WhatsApp order paid to the store.
create function public.make_direct_order(p_order_reference text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orders; m public.merchants; v_until timestamptz;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.orders where reference = p_order_reference for update;
  if not found or o.status <> 'pending_payment' then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  select * into m from public.merchants where id = o.merchant_id;
  v_until := now() + make_interval(hours => m.direct_hold_hours);
  update public.orders set pay_route = 'direct', hold_expires_at = v_until, payment_url = null where id = o.id;
  update public.order_events set note = 'Sent to the store on WhatsApp · pay the store directly · held until '
         || to_char(v_until at time zone 'Africa/Lagos', 'Dy DD Mon, HH24:MI')
   where order_id = o.id and status = 'pending_payment';
  -- The store hears at once (the same email key as a paid order, so it is sent once).
  perform public.enqueue_notification('new_order', 'new_order:' || o.id, o.merchant_id, o.id, o.customer_id, null,
    jsonb_build_object('direct', true, 'hold_until', v_until));
  return jsonb_build_object('hold_expires_at', v_until, 'whatsapp_phone', m.whatsapp_phone, 'store', m.name);
end $$;

-- The store got the money: the held pieces become a sale and the order moves on.
create function public.confirm_direct_payment(p_order_id uuid, p_note text default null) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_line record;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or not public.is_member(o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if o.pay_route <> 'direct' then raise exception 'not_a_direct_order' using errcode = '22023'; end if;
  if o.status <> 'pending_payment' then raise exception 'invalid_status_change' using errcode = '22023', detail = o.status::text || ' -> paid'; end if;
  for v_line in select variant_id, quantity from public.order_items where order_id = o.id order by variant_id loop
    update public.product_variants
       set stock_on_hand = stock_on_hand - v_line.quantity, stock_reserved = stock_reserved - v_line.quantity
     where id = v_line.variant_id;
    insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, order_id)
    values (o.merchant_id, v_line.variant_id, -v_line.quantity, 'sale', o.channel, o.id);
  end loop;
  update public.orders set status = 'paid', paid_direct_at = now(), paid_amount_kobo = o.subtotal_kobo, hold_expires_at = null
   where id = o.id returning * into o;
  insert into public.order_events (order_id, merchant_id, status, note, created_by)
  values (o.id, o.merchant_id, 'paid', left('Paid to the store directly' || coalesce(' · ' || nullif(trim(p_note), ''), ''), 300), auth.uid());
  return o;
end $$;

-- The store cannot take it (sold elsewhere, no answer…): the pieces go back on sale at once.
create function public.decline_direct_order(p_order_id uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or not public.is_member(o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if o.pay_route <> 'direct' or o.status <> 'pending_payment' then raise exception 'invalid_status_change' using errcode = '22023'; end if;
  update public.product_variants pv set stock_reserved = pv.stock_reserved - oi.quantity
    from public.order_items oi where oi.order_id = o.id and pv.id = oi.variant_id;
  update public.orders set status = 'cancelled', hold_expires_at = null where id = o.id;
  insert into public.order_events (order_id, merchant_id, status, note, created_by)
  values (o.id, o.merchant_id, 'cancelled', left('The store could not take this order' || coalesce(': ' || nullif(trim(p_reason), ''), ''), 300), auth.uid());
end $$;

revoke all on function public.make_direct_order(text), public.confirm_direct_payment(uuid, text), public.decline_direct_order(uuid, text) from public, anon, authenticated;
grant execute on function public.make_direct_order(text) to service_role;
grant execute on function public.confirm_direct_payment(uuid, text), public.decline_direct_order(uuid, text) to authenticated;

create or replace function public.throne_eligibility(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.merchants where id = p_merchant),
  -- Only orders paid through Woriki count: a store cannot tick its own orders to the Throne.
  d as (select count(distinct e.order_id) n from public.order_events e join public.orders o on o.id = e.order_id
         where e.merchant_id = p_merchant and e.status = 'delivered' and o.paid_at is not null)
  select jsonb_build_object(
    'verified', public.store_verified(p_merchant),
    'open', public.store_ready(p_merchant),
    'delivered', (select n from d),
    'enough_deliveries', (select n >= 5 from d),
    'rested', (select count(*) from public.throne_bids b where b.merchant_id = p_merchant and b.status = 'paid'
                  and b.week_start in (public.lagos_week(), public.lagos_week() - 7)) < 2,
    'markets', (select to_jsonb(array_remove(array[public.market_key(m.market), public.market_key(m.city)], null)) from m),
    'min_bid_kobo', (select (value #>> '{}')::bigint from public.platform_settings where key = 'throne_min_bid_kobo'),
    'week', public.lagos_week() + 7,
    'closes', public.throne_bidding_closes(public.lagos_week() + 7),
    'clean', not public.store_fraud_hold(p_merchant)
  ) || jsonb_build_object('ok', public.store_verified(p_merchant) and public.store_ready(p_merchant)
                                 and not public.store_fraud_hold(p_merchant)
                                 and (select n >= 5 from d)
                                 and (select count(*) from public.throne_bids b where b.merchant_id = p_merchant and b.status = 'paid'
                  and b.week_start in (public.lagos_week(), public.lagos_week() - 7)) < 2)
  -- Only the store's own team (and Woriki's scheduler and admins) can see this.
  where public.is_member(p_merchant) or public.plan_exempt()
$$;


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
    'customer_first_name', split_part(coalesce(o.buyer_name, c.name), ' ', 1),
    'subtotal_kobo', o.subtotal_kobo,
    'delivery_fee_kobo', o.delivery_fee_kobo,
    'total_kobo', o.subtotal_kobo + o.delivery_fee_kobo,
    'hold_expires_at', o.hold_expires_at,
    -- Paid to the store directly (agreed on WhatsApp), never through Woriki.
    'direct', o.pay_route = 'direct',
    'merchant_whatsapp', case when o.pay_route = 'direct' then m.whatsapp_phone end,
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


select 'migration 57 ok' as done;
