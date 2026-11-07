-- A courier price is only good for what was priced: the same address and the same pieces.
-- Before, a quote could be reused for another address or a bigger cart within its 30 minutes,
-- so a heavy, far delivery could be paid at a light, near price. The checkout now asks for
-- fresh prices when the address or cart has changed.

alter table public.delivery_quotes add column items jsonb check (items is null or (jsonb_typeof(items) = 'array' and length(items::text) < 20000));

create or replace function public.set_order_courier(p_order_reference text, p_quote_id uuid, p_courier_id text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare o public.orders; q public.delivery_quotes; c jsonb; v_items jsonb;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.orders where reference = p_order_reference for update;
  if not found or o.status <> 'pending_payment' then raise exception 'order_not_open' using errcode = 'P0001'; end if;
  if coalesce(o.delivery ->> 'method', '') <> 'delivery' then raise exception 'not_a_delivery' using errcode = 'P0001'; end if;
  select * into q from public.delivery_quotes where id = p_quote_id;
  if not found or q.merchant_id <> o.merchant_id or q.created_at < now() - interval '30 minutes' then
    raise exception 'quote_expired' using errcode = 'P0001';
  end if;
  -- The address the price was worked out for must be this order's address.
  if lower(coalesce(trim(q.address ->> 'address'), '')) <> lower(coalesce(trim(o.delivery ->> 'address'), ''))
     or lower(coalesce(trim(q.address ->> 'city'), '')) <> lower(coalesce(trim(o.delivery ->> 'city'), ''))
     or lower(coalesce(trim(q.address ->> 'state'), '')) <> lower(coalesce(trim(o.delivery ->> 'state'), '')) then
    raise exception 'quote_expired' using errcode = 'P0001';
  end if;
  -- And the pieces priced must be this order's pieces (bundles counted piece by piece).
  select coalesce(jsonb_agg(jsonb_build_object('variant_id', x.variant_id::text, 'quantity', x.qty) order by x.variant_id::text collate "C"), '[]'::jsonb)
    into v_items
    from (select oi.variant_id, sum(oi.quantity)::int as qty from public.order_items oi where oi.order_id = o.id group by oi.variant_id) x;
  if q.items is null or q.items <> v_items then raise exception 'quote_expired' using errcode = 'P0001'; end if;
  select x into c from jsonb_array_elements(q.couriers) x where x ->> 'courier_id' = p_courier_id limit 1;
  if c is null then raise exception 'courier_not_offered' using errcode = 'P0001'; end if;
  update public.orders
     set delivery_by = q.account,
         delivery_fee_kobo = (c ->> 'fee_kobo')::bigint,
         courier_cost_kobo = (c ->> 'cost_kobo')::bigint,
         courier_choice = jsonb_build_object('courier_id', c ->> 'courier_id', 'service_code', c ->> 'service_code',
                            'name', c ->> 'name', 'request_token', q.request_token, 'quote_id', q.id, 'quoted_at', q.created_at),
         delivery = o.delivery || jsonb_build_object('courier', c ->> 'name')
   where id = o.id;
  return (c ->> 'fee_kobo')::bigint;
end $$;
