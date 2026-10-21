-- Woriki Delivery (plan 2): Woriki books couriers from its own Shipbubble
-- account, so a store needs no courier account, key or wallet.
--
-- Off until an admin turns on the 'woriki_delivery' setting AND sets a store's
-- delivery_mode to 'woriki' (see 20261022000018_platform_admin.sql).
--
-- Money: the buyer pays goods + delivery fee in one payment. The delivery fee
-- is the courier's price plus Woriki's markup ('delivery_markup'), worked out
-- on the server from a quote the server saved, never from the browser.
-- confirm_payment now expects goods + delivery fee.

-- The store's pickup address, registered with Woriki's courier account.
create table public.woriki_pickups (
  merchant_id         uuid primary key references public.merchants (id) on delete cascade,
  sender_address_code bigint not null,
  sender              jsonb not null check (jsonb_typeof(sender) = 'object' and length(sender::text) < 2000),
  category_id         bigint,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
alter table public.woriki_pickups enable row level security;
revoke all on public.woriki_pickups from anon, authenticated;
grant select on public.woriki_pickups to authenticated;
create policy woriki_pickups_member_read on public.woriki_pickups for select to authenticated
  using (public.is_member(merchant_id));

-- Quotes shown to buyers at checkout. The order takes its fee from here.
create table public.delivery_quotes (
  id            uuid primary key default gen_random_uuid(),
  merchant_id   uuid not null references public.merchants (id) on delete cascade,
  ip_hash       text,
  request_token text not null check (length(request_token) <= 300),
  couriers      jsonb not null check (jsonb_typeof(couriers) = 'array' and length(couriers::text) < 20000),
  address       jsonb not null check (jsonb_typeof(address) = 'object' and length(address::text) < 1500),
  created_at    timestamptz not null default now()
);
create index on public.delivery_quotes (ip_hash, created_at);
create index on public.delivery_quotes (created_at);
alter table public.delivery_quotes enable row level security;  -- no policies: server only
revoke all on public.delivery_quotes from anon, authenticated;

alter table public.orders
  add column delivery_by       text not null default 'store' check (delivery_by in ('store', 'woriki')),
  add column delivery_fee_kobo bigint not null default 0 check (delivery_fee_kobo >= 0),
  add column courier_cost_kobo bigint check (courier_cost_kobo >= 0),
  add column courier_choice    jsonb check (courier_choice is null or (jsonb_typeof(courier_choice) = 'object' and length(courier_choice::text) < 2000));

-- Is Woriki Delivery live for this store right now?
create function public.woriki_delivery_on(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select value = 'true'::jsonb from public.platform_settings where key = 'woriki_delivery'), false)
     and exists (select 1 from public.merchants m where m.id = p_merchant and m.delivery_mode = 'woriki' and m.status = 'active')
     and exists (select 1 from public.woriki_pickups p where p.merchant_id = p_merchant)
$$;

-- Quotes per connection: a bot cannot run up courier lookups.
create function public.allow_delivery_quote(p_merchant_slug text, p_ip_hash text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into v_id from public.merchants where slug = p_merchant_slug;
  if v_id is null or not public.woriki_delivery_on(v_id) or not public.store_ready(v_id) then
    raise exception 'delivery_not_available' using errcode = 'P0001';
  end if;
  if p_ip_hash is not null and (select count(*) from public.delivery_quotes
       where ip_hash = p_ip_hash and created_at > now() - interval '30 minutes') >= 30 then
    raise exception 'too_many_quotes' using errcode = 'P0001';
  end if;
  delete from public.delivery_quotes where created_at < now() - interval '2 days'
     and id in (select id from public.delivery_quotes order by created_at limit 50);
  return v_id;
end $$;

-- Puts the buyer's chosen courier on their unpaid order and returns the fee.
create function public.set_order_courier(p_order_reference text, p_quote_id uuid, p_courier_id text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare o public.orders; q public.delivery_quotes; c jsonb;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.orders where reference = p_order_reference for update;
  if not found or o.status <> 'pending_payment' then raise exception 'order_not_open' using errcode = 'P0001'; end if;
  if coalesce(o.delivery ->> 'method', '') <> 'delivery' then raise exception 'not_a_delivery' using errcode = 'P0001'; end if;
  select * into q from public.delivery_quotes where id = p_quote_id;
  if not found or q.merchant_id <> o.merchant_id or q.created_at < now() - interval '30 minutes' then
    raise exception 'quote_expired' using errcode = 'P0001';
  end if;
  select x into c from jsonb_array_elements(q.couriers) x where x ->> 'courier_id' = p_courier_id limit 1;
  if c is null then raise exception 'courier_not_offered' using errcode = 'P0001'; end if;
  update public.orders
     set delivery_by = 'woriki',
         delivery_fee_kobo = (c ->> 'fee_kobo')::bigint,
         courier_cost_kobo = (c ->> 'cost_kobo')::bigint,
         courier_choice = jsonb_build_object('courier_id', c ->> 'courier_id', 'service_code', c ->> 'service_code',
                            'name', c ->> 'name', 'request_token', q.request_token, 'quote_id', q.id, 'quoted_at', q.created_at),
         delivery = o.delivery || jsonb_build_object('courier', c ->> 'name')
   where id = o.id;
  return (c ->> 'fee_kobo')::bigint;
end $$;

-- Payments: the amount due is the goods plus any delivery fee.
create or replace function public.confirm_payment(
  p_order_reference text, p_payment_reference text, p_amount_kobo bigint
) returns public.orders
language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
  v_line  record;
  v_rows  int;
  v_due   bigint;
begin
  if not public.is_service_role() then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_order from public.orders where reference = p_order_reference for update;
  if not found then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  v_due := v_order.subtotal_kobo + v_order.delivery_fee_kobo;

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

  if v_order.status = 'pending_payment' and p_amount_kobo = v_due then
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
    values (v_order.id, v_order.merchant_id, 'paid', 'Payment confirmed · ' || p_payment_reference);
    return v_order;
  end if;

  if v_order.status = 'expired' and p_amount_kobo = v_due then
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

-- Admin overview: what Woriki Delivery earned (fee collected minus courier cost).
create function public.admin_delivery_summary(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return (select jsonb_build_object(
      'orders', count(*),
      'fees_kobo', coalesce(sum(delivery_fee_kobo), 0),
      'courier_cost_kobo', coalesce(sum(courier_cost_kobo), 0),
      'margin_kobo', coalesce(sum(delivery_fee_kobo - coalesce(courier_cost_kobo, 0)), 0),
      'stores', (select count(*) from public.merchants where delivery_mode = 'woriki'),
      'pickups', (select count(*) from public.woriki_pickups))
    from public.orders
   where delivery_by = 'woriki' and paid_at >= now() - make_interval(days => least(greatest(p_days, 1), 365))
     and status not in ('refund_due', 'refunded'));
end $$;

revoke all on function public.woriki_delivery_on(uuid), public.allow_delivery_quote(text, text),
  public.set_order_courier(text, uuid, text), public.admin_delivery_summary(int)
  from public, anon, authenticated;
grant execute on function public.woriki_delivery_on(uuid) to authenticated, service_role;
grant execute on function public.allow_delivery_quote(text, text), public.set_order_courier(text, uuid, text) to service_role;
grant execute on function public.admin_delivery_summary(int) to authenticated;
