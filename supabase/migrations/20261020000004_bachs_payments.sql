-- Payments through Bachs (bachs.io).
--
-- Flow: the create-checkout edge function holds stock with public.checkout(),
-- opens a Bachs hosted checkout for exactly the order's subtotal, and stores
-- the Bachs checkout id here. The bachs-webhook edge function verifies the
-- signature, records the event once, and calls public.confirm_payment().

alter table public.orders
  add column payment_provider    text check (payment_provider in ('bachs')),
  add column payment_checkout_id text unique,
  add column payment_url         text;

-- Every webhook delivery we accepted, keyed by Bachs's event id, so a
-- redelivered event is recognised and skipped.
create table public.payment_events (
  id           text primary key,              -- evt_...
  provider     text not null default 'bachs',
  type         text not null,
  order_ref    text,
  payload      jsonb not null,
  received_at  timestamptz not null default now()
);
alter table public.payment_events enable row level security;
grant all on public.payment_events to service_role;

-- Service role only: link a Bachs checkout to the order it pays for.
create function public.attach_checkout(p_order_reference text, p_checkout_id text, p_url text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.orders
     set payment_provider = 'bachs', payment_checkout_id = p_checkout_id, payment_url = p_url
   where reference = p_order_reference and status = 'pending_payment';
  if not found then
    raise exception 'order_not_payable' using errcode = 'P0002';
  end if;
end $$;

-- Service role only: give the stock back when a checkout could not be opened,
-- so a provider outage never leaves pieces locked for 15 minutes.
create function public.cancel_pending_order(p_order_reference text, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
begin
  if not public.is_service_role() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v_order from public.orders where reference = p_order_reference for update;
  if not found or v_order.status <> 'pending_payment' then
    return;
  end if;
  update public.product_variants pv
     set stock_reserved = pv.stock_reserved - oi.quantity
    from public.order_items oi
   where oi.order_id = v_order.id and pv.id = oi.variant_id;
  update public.orders set status = 'cancelled', hold_expires_at = null where id = v_order.id;
  insert into public.order_events (order_id, merchant_id, status, note)
  values (v_order.id, v_order.merchant_id, 'cancelled', p_note);
end $$;

-- Hold length for the checkout's own expiry, so the Bachs page closes when
-- our hold does.
create function public.order_hold_minutes(p_order_reference text) returns int
language sql stable security definer set search_path = '' as $$
  select greatest(1, ceil(extract(epoch from (o.hold_expires_at - now())) / 60)::int)
    from public.orders o where o.reference = p_order_reference and o.status = 'pending_payment'
$$;

revoke all on function public.attach_checkout(text, text, text) from public, anon, authenticated;
revoke all on function public.cancel_pending_order(text, text) from public, anon, authenticated;
revoke all on function public.order_hold_minutes(text) from public, anon, authenticated;
grant execute on function public.attach_checkout(text, text, text) to service_role;
grant execute on function public.cancel_pending_order(text, text) to service_role;
grant execute on function public.order_hold_minutes(text) to service_role;

-- Service role only: leave a note on an order's timeline (for example an
-- overpayment the merchant must refund) without changing its status.
create function public.add_order_note(p_order_reference text, p_note text)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.order_events (order_id, merchant_id, status, note)
  select o.id, o.merchant_id, o.status, p_note from public.orders o where o.reference = p_order_reference;
end $$;
revoke all on function public.add_order_note(text, text) from public, anon, authenticated;
grant execute on function public.add_order_note(text, text) to service_role;

-- The tracking page now also returns the payment link while an order is
-- still waiting for payment, so a buyer who closed the tab can finish.
create or replace function public.order_tracking(p_tracking_token text)
returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'reference', o.reference,
    'merchant', m.name,
    'merchant_slug', m.slug,
    'status', o.status,
    'customer_first_name', split_part(c.name, ' ', 1),
    'subtotal_kobo', o.subtotal_kobo,
    'hold_expires_at', o.hold_expires_at,
    'payment_url', case when o.status = 'pending_payment' and o.hold_expires_at > now() then o.payment_url end,
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'name', p.name, 'label', v.label, 'quantity', oi.quantity,
                'unit_price_kobo', oi.unit_price_kobo, 'price_tier', oi.price_tier) order by p.name, v.label), '[]'::jsonb)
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
