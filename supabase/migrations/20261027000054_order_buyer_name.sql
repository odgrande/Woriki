-- Each order keeps the buyer's name as it was typed for that order.
--
-- A buyer is saved once per phone number, so an order logged for "Chioma Eze"
-- on a number already saved as someone else used to show the saved name on
-- the pay and tracking page, in emails and in WhatsApp updates. Now the order
-- carries its own name; older orders (no name of their own) keep the saved one.

alter table public.orders add column buyer_name text check (char_length(buyer_name) <= 80);

create or replace function public.checkout(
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

  if p_channel <> 'web' then
    if not public.is_member(v_merchant_id) then
      raise exception 'channel_not_allowed' using errcode = '42501';
    end if;
    insert into public.customers (merchant_id, name, phone)
    values (v_merchant_id, trim(p_name), v_phone)
    on conflict (merchant_id, phone) do nothing;
    select * into v_customer from public.customers where merchant_id = v_merchant_id and phone = v_phone;
    v_wholesaler := v_customer.wholesale_status = 'approved';
  else
    if auth.uid() is not null then
      select * into v_customer from public.customers
       where merchant_id = v_merchant_id and user_id = auth.uid();
    end if;
    if v_customer.id is null then
      insert into public.customers (merchant_id, name, phone)
      values (v_merchant_id, trim(p_name), v_phone)
      on conflict (merchant_id, phone) do nothing;
      select * into v_customer from public.customers where merchant_id = v_merchant_id and phone = v_phone;
      -- A signed-in buyer's first order here links this phone to their
      -- account, so the order shows under "My orders". Orders placed with the
      -- phone before this moment stay hidden from the account (linked_at).
      if auth.uid() is not null and v_customer.user_id is null then
        update public.customers set user_id = auth.uid(), linked_at = now()
         where id = v_customer.id returning * into v_customer;
      end if;
    else
      v_wholesaler := v_customer.wholesale_status = 'approved';
    end if;
  end if;

  v_order := public.place_order(v_merchant_id, v_customer.id, p_items, p_channel, v_wholesaler);
  -- The name typed for this order is the order's own, even when the phone
  -- is already saved under another name.
  update public.orders set buyer_name = left(nullif(trim(p_name), ''), 80) where id = v_order.id;
  return query select v_order.reference, v_order.tracking_token, v_order.subtotal_kobo, v_order.hold_expires_at;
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
    'customer_first_name', split_part(coalesce(o.buyer_name, c.name), ' ', 1),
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
      'customer', (select jsonb_build_object('name', coalesce((select o.buyer_name from public.orders o where o.id = p.order_id), c.name), 'business', c.business_name, 'phone', c.phone) from public.customers c where c.id = p.customer_id),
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

