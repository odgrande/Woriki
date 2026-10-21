-- Woriki Delivery at checkout and on the tracking page.
-- * storefront_merchant tells the checkout whether this store uses Woriki
--   Delivery right now, so it can show the courier choice.
-- * order_tracking shows the delivery fee and courier, so the buyer's total
--   matches what they paid.
drop function public.storefront_merchant(text);
create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int,
               qty_unlocks_wholesale boolean, socials jsonb, storefront jsonb, banner_path text,
               plan text, kind text, city text, tagline text, locations jsonb, ready boolean, is_member boolean, status text,
               woriki_delivery boolean)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, m.logo_path, m.market, m.whatsapp_phone, m.hold_minutes, m.qty_unlocks_wholesale,
         m.socials, m.storefront, m.banner_path, m.plan, m.kind, m.city, m.tagline,
         coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'area', l.area, 'address', l.address,
                    'phone', l.phone, 'hours', l.hours, 'pickup', l.pickup) order by l.sort_order, l.created_at)
                     from public.merchant_locations l where l.merchant_id = m.id), '[]'::jsonb),
         public.store_ready(m.id),
         auth.uid() is not null and public.is_member(m.id),
         m.status,
         public.woriki_delivery_on(m.id)
    from public.merchants m
   where m.slug = p_merchant_slug and (m.status <> 'banned' or public.is_platform_admin())
$$;
revoke all on function public.storefront_merchant(text) from public;
grant execute on function public.storefront_merchant(text) to anon, authenticated, service_role;
-- The storefront asks for this as a guest too.
grant execute on function public.woriki_delivery_on(uuid) to anon;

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
