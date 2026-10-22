-- Deleting orders.
-- * A store owner can delete orders that were never paid (waiting for
--   payment, cancelled, expired). Held pieces go back on sale. Paid orders stay:
--   they are the store's sales record.
-- * A Woriki admin can delete any order (test orders, mistakes). Pieces that
--   were sold come back into stock as a "return" movement, so stock and its
--   history stay correct. Every admin delete is in the audit log.

-- Puts back what the order took: its hold, or the pieces it sold.
create function public.unwind_order_stock(p_order public.orders, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if p_order.status = 'pending_payment' then
    update public.product_variants pv set stock_reserved = greatest(pv.stock_reserved - oi.quantity, 0)
      from public.order_items oi where oi.order_id = p_order.id and pv.id = oi.variant_id;
  end if;
  for r in select m.variant_id, -sum(m.delta) as sold from public.stock_movements m
            where m.order_id = p_order.id and m.reason in ('sale', 'return') group by m.variant_id having -sum(m.delta) > 0 loop
    update public.product_variants set stock_on_hand = stock_on_hand + r.sold where id = r.variant_id;
    insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, order_id, note, created_by)
    values (p_order.merchant_id, r.variant_id, r.sold, 'return', p_order.channel, p_order.id, left(p_note, 200), auth.uid());
  end loop;
end $$;

create function public.delete_order(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or not public.is_owner(o.merchant_id) then
    raise exception 'order_not_found' using errcode = 'P0002';
  end if;
  if o.status not in ('pending_payment', 'cancelled', 'expired') then
    raise exception 'only_unpaid_orders' using errcode = '22023';
  end if;
  perform public.unwind_order_stock(o, 'Order ' || o.reference || ' deleted');
  delete from public.orders where id = o.id;
end $$;

create function public.admin_delete_order(p_order_id uuid, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_store text;
begin
  perform public.admin_guard();
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  select name into v_store from public.merchants where id = o.merchant_id;
  perform public.unwind_order_stock(o, 'Order ' || o.reference || ' deleted by Woriki');
  delete from public.orders where id = o.id;
  return public.admin_log('order.delete', 'order', p_order_id::text,
    o.reference || ' at ' || coalesce(v_store, 'a store') || ' deleted (was ' || o.status || ', ₦' || to_char((o.subtotal_kobo + o.delivery_fee_kobo) / 100, 'FM999,999,990') || ')',
    to_jsonb(o) - 'tracking_token', null, p_reason, false);
end $$;

revoke all on function public.unwind_order_stock(public.orders, text), public.delete_order(uuid), public.admin_delete_order(uuid, text)
  from public, anon, authenticated;
grant execute on function public.delete_order(uuid), public.admin_delete_order(uuid, text) to authenticated;
