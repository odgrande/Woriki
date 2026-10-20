-- Provider-neutral wording on the order timeline ("Paid by Paystack" was a
-- leftover from before payments moved to Bachs). Logic is unchanged.
create or replace function public.confirm_payment(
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
    values (v_order.id, v_order.merchant_id, 'paid', 'Payment confirmed · ' || p_payment_reference);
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
