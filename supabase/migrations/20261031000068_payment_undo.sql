-- Protecting sellers from fake payments (asked 31 Oct). A buyer can send a fake
-- "transfer successful" screenshot and push a seller to tap Payment received.
-- * A 15-minute safety window: on a WhatsApp order paid to the store, the
--   automatic courier booking waits 15 minutes (orders.auto_book_at), so a
--   seller who was tricked can undo before anything leaves.
-- * Undo payment received ("I was tricked"): the pieces come back to stock and
--   are held again, the order waits for payment again, the planned booking is
--   cancelled. If a courier was already booked, the seller confirms they
--   cancelled it with the courier first.
-- * Undo packed: a mistaken tap, as long as no courier is booked.

alter table public.orders add column auto_book_at timestamptz;
create index on public.orders (auto_book_at) where auto_book_at is not null;

create function public.undo_direct_payment(p_order_id uuid, p_reason text, p_courier_cancelled boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_line record; v_hours int;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or not public.member_can('orders', o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if o.pay_route <> 'direct' then raise exception 'not_a_direct_order' using errcode = '22023'; end if;
  if o.status not in ('paid', 'packaged') then raise exception 'too_late_to_undo' using errcode = '22023'; end if;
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
  insert into public.order_events (order_id, merchant_id, status, note, created_by)
  values (o.id, o.merchant_id, 'pending_payment',
          left('Payment undone by the store: the money was not in its account' || coalesce(' · ' || nullif(trim(p_reason), ''), '')
               || case when o.courier_order_id is not null then ' · courier cancelled by the store' else '' end, 300), auth.uid());
end $$;

create function public.undo_packed(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or not public.member_can('orders', o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if o.status <> 'packaged' then raise exception 'invalid_status_change' using errcode = '22023'; end if;
  if o.courier_order_id is not null then raise exception 'courier_booked' using errcode = '22023'; end if;
  update public.orders set status = 'paid' where id = o.id;
  insert into public.order_events (order_id, merchant_id, status, note, created_by)
  values (o.id, o.merchant_id, 'paid', 'Packed undone by the store', auth.uid());
end $$;

-- The courier service books what is due (called by Woriki's own job only).
create function public.claim_due_auto_bookings() returns setof uuid
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  update public.orders o set auto_book_at = null
   where o.id in (select x.id from public.orders x
                   where x.auto_book_at is not null and x.auto_book_at <= now()
                   order by x.auto_book_at limit 20 for update skip locked)
     and o.status in ('paid', 'packaged') and o.courier_order_id is null
  returning o.id;
  -- Anything no longer bookable (undone, cancelled, booked by hand) just drops its time.
  update public.orders o set auto_book_at = null
   where o.auto_book_at is not null and o.auto_book_at <= now() and (o.status not in ('paid', 'packaged') or o.courier_order_id is not null);
end $$;

revoke all on function public.undo_direct_payment(uuid, text, boolean), public.undo_packed(uuid), public.claim_due_auto_bookings() from public, anon;
grant execute on function public.undo_direct_payment(uuid, text, boolean), public.undo_packed(uuid) to authenticated;
grant execute on function public.claim_due_auto_bookings() to service_role;

-- Woriki Control order search: a WRK- reference (it has letters) is not a phone
-- number, so its digits no longer match unrelated buyers' phones.
do $$
declare r record; def text; fixed text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'admin_orders' loop
    def := pg_get_functiondef(r.oid);
    fixed := replace(def, '(length(d) >= 4 and c.phone like', '(length(d) >= 4 and q !~ ''[A-Za-z]'' and c.phone like');
    if fixed = def then raise exception 'admin_orders phone match not found'; end if;
    execute fixed;
  end loop;
end $$;
