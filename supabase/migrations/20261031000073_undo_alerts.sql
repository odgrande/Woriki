-- Review fix (31 Oct): after "Undo payment received" (or "Undo packed"), confirming the
-- real payment (or packing again) sent no email or phone alert, because each step is
-- only ever sent once per order. The undone step's record is renamed, so the next real
-- step is sent. Same checks as migrations 68 and 72.
create or replace function public.undo_direct_payment(p_order_id uuid, p_reason text, p_courier_cancelled boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_line record; v_hours int;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or not public.member_can('orders', o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if o.pay_route <> 'direct' then raise exception 'not_a_direct_order' using errcode = '22023'; end if;
  if o.status not in ('paid', 'packaged') then raise exception 'too_late_to_undo' using errcode = '22023'; end if;
  if exists (select 1 from public.invoices i where i.order_id = o.id) then raise exception 'invoice_sale' using errcode = '22023'; end if;
  if o.courier_order_id is null and o.booking_started_at > now() - interval '3 minutes' then raise exception 'courier_booking' using errcode = '22023'; end if;
  if o.courier_order_id is not null and not coalesce(p_courier_cancelled, false) then raise exception 'courier_booked' using errcode = '22023'; end if;
  for v_line in select variant_id, quantity from public.order_items where order_id = o.id order by variant_id loop
    update public.product_variants
       set stock_on_hand = stock_on_hand + v_line.quantity, stock_reserved = stock_reserved + v_line.quantity
     where id = v_line.variant_id;
    insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, order_id)
    values (o.merchant_id, v_line.variant_id, v_line.quantity, 'return', o.channel, o.id);
  end loop;
  select m.direct_hold_hours into v_hours from public.merchants m where m.id = o.merchant_id;
  update public.orders
     set status = 'pending_payment', paid_direct_at = null, paid_amount_kobo = null, auto_book_at = null,
         courier_order_id = case when coalesce(p_courier_cancelled, false) then null else courier_order_id end,
         hold_expires_at = now() + make_interval(hours => coalesce(v_hours, 24))
   where id = o.id;
  -- The real payment later is a new step: its email and phone alert go out again.
  update public.notifications set dedupe_key = dedupe_key || ':undone:' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
   where dedupe_key in ('order:' || o.id || ':paid', 'order:' || o.id || ':packaged');
  insert into public.order_events (order_id, merchant_id, status, note, created_by)
  values (o.id, o.merchant_id, 'pending_payment',
          left('Payment undone by the store: the money was not in its account' || coalesce(' · ' || nullif(trim(p_reason), ''), '')
               || case when o.courier_order_id is not null then ' · courier cancelled by the store' else '' end, 300), auth.uid());
end $$;

create or replace function public.undo_packed(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or not public.member_can('orders', o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if o.status <> 'packaged' then raise exception 'invalid_status_change' using errcode = '22023'; end if;
  if o.courier_order_id is not null then raise exception 'courier_booked' using errcode = '22023'; end if;
  update public.orders set status = 'paid' where id = o.id;
  update public.notifications set dedupe_key = dedupe_key || ':undone:' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
   where dedupe_key = 'order:' || o.id || ':packaged';
  insert into public.order_events (order_id, merchant_id, status, note, created_by)
  values (o.id, o.merchant_id, 'paid', 'Packed undone by the store', auth.uid());
end $$;
