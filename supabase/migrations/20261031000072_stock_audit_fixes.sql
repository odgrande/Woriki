-- Audit fixes (31 Oct).
-- 1. Stuck reservations: an order can hold one product twice (on its own and inside
--    a bundle). Releasing a hold subtracted only one of the two lines, so the rest
--    stayed "reserved" for ever and could not be sold. Every release now subtracts
--    the total per product, and today's reservations are recounted from open orders.
-- 2. Deleting a bundle failed when an order also had the same product on its own.
--    Orders keep the bundle's id as a record; the bundle itself can go.
-- 3. Invoice sales cannot be "undone" as a WhatsApp payment (the invoice says paid).
-- 4. A courier booking in progress blocks Undo payment; a courier is only linked to
--    an order that is still paid or packed.
-- 5. Changing where buyers pay on an invoice needs the authenticator code, like the
--    store's own "pay to" details (migration 70).

-- 1. Release the total per product.
do $$
declare r record; def text; fixed text; total int := 0;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.prokind = 'f'
              and p.proname in ('release_expired_holds', 'cancel_pending_order', 'admin_order_action', 'confirm_payment', 'unwind_order_stock', 'decline_direct_order') loop
    def := pg_get_functiondef(r.oid);
    fixed := regexp_replace(def, '(-\s*oi\.quantity(\s*,\s*0\))?)\s+from\s+public\.order_items\s+oi\M',
      '\1 from (select x.order_id, x.variant_id, sum(x.quantity)::int as quantity from public.order_items x group by x.order_id, x.variant_id) oi', 'gi');
    if fixed = def then raise exception 'no stock release found in %', r.proname; end if;
    execute fixed;
    total := total + 1;
  end loop;
  if total < 6 then raise exception 'expected 6 functions, changed %', total; end if;
end $$;

-- Recount reservations from the orders still waiting for payment.
update public.product_variants v
   set stock_reserved = coalesce((select sum(oi.quantity) from public.order_items oi join public.orders o on o.id = oi.order_id
                                   where oi.variant_id = v.id and o.status = 'pending_payment'), 0)
 where v.stock_reserved <> coalesce((select sum(oi.quantity) from public.order_items oi join public.orders o on o.id = oi.order_id
                                      where oi.variant_id = v.id and o.status = 'pending_payment'), 0);

-- 2. A deleted bundle stays named on the order (order_bundles) and in the line's bundle_id.
alter table public.order_items drop constraint order_items_bundle_id_fkey;

-- 3 and 4. Undo payment: not for invoice sales, not while a courier is being booked.
do $$
declare r record; def text; fixed text;
begin
  for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'undo_direct_payment' loop
    def := pg_get_functiondef(r.oid);
    fixed := replace(def, $x$  if o.status not in ('paid', 'packaged') then raise exception 'too_late_to_undo' using errcode = '22023'; end if;$x$,
      $x$  if o.status not in ('paid', 'packaged') then raise exception 'too_late_to_undo' using errcode = '22023'; end if;
  if exists (select 1 from public.invoices i where i.order_id = o.id) then raise exception 'invoice_sale' using errcode = '22023'; end if;
  if o.courier_order_id is null and o.booking_started_at > now() - interval '3 minutes' then raise exception 'courier_booking' using errcode = '22023'; end if;$x$);
    if fixed = def then raise exception 'undo_direct_payment check not found'; end if;
    execute fixed;
  end loop;
end $$;

create or replace function public.link_courier_order(p_order_id uuid, p_courier_order_id text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.orders set courier_order_id = p_courier_order_id
   where id = p_order_id and courier_order_id is null and status in ('paid', 'packaged');
end $$;

-- 5. Invoices: a "pay to" different from the store's needs the authenticator code.
create function public.lock_invoice_pay_note() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if new.pay_note is not null
     and (tg_op = 'INSERT' or new.pay_note is distinct from old.pay_note)
     and new.pay_note is distinct from (select m.pay_note from public.merchants m where m.id = new.merchant_id) then
    perform public.need_strong_sign_in();
  end if;
  return new;
end $$;
create trigger lock_invoice_pay_note before insert or update of pay_note on public.invoices
  for each row execute function public.lock_invoice_pay_note();
