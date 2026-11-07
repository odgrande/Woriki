-- Review requests: the hourly job read every delivered order ever made (and its events) only to
-- throw away those outside the 1 to 14 day window. It now reads recent orders only, so it stays
-- fast as a store's history grows (an index on recent delivered orders not yet asked). Same emails as before.

create index if not exists orders_review_due_idx on public.orders (updated_at)
  where status = 'delivered' and review_requested_at is null;

create or replace function public.request_reviews() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in
    with due as (
      select o.id, o.merchant_id, o.customer_id, o.reference, o.tracking_token, o.buyer_email, o.buyer_name,
             coalesce((select max(e.created_at) from public.order_events e where e.order_id = o.id and e.status = 'delivered'), o.updated_at) as delivered_at
        from public.orders o
       where o.status = 'delivered' and o.buyer_email is not null and o.review_requested_at is null
         -- Every change to an order moves updated_at, so an order untouched for 15 days was delivered
         -- more than 14 days ago: skipped here, the job only reads recent orders however big the history.
         and o.updated_at > now() - interval '15 days'
         and not exists (select 1 from public.reviews x where x.order_id = o.id)
    ), ready as (
      select d.*, row_number() over (partition by d.merchant_id, lower(d.buyer_email) order by d.delivered_at desc) as nth
        from due d
       where d.delivered_at < now() - interval '1 day' and d.delivered_at > now() - interval '14 days'
    )
    select ready.*, m.name as store_name from ready join public.merchants m on m.id = ready.merchant_id
  loop
    if r.nth = 1 and not exists (
         select 1 from public.notifications x where x.kind = 'review_request' and x.merchant_id = r.merchant_id
            and lower(x.to_email) = lower(r.buyer_email) and x.created_at > now() - interval '7 days') then
      perform public.enqueue_notification('review_request', 'review:' || r.id, r.merchant_id, r.id, r.customer_id, r.buyer_email,
        jsonb_build_object('store_name', r.store_name, 'reference', r.reference, 'tracking_token', r.tracking_token, 'buyer', r.buyer_name));
      v_n := v_n + 1;
    end if;
    -- Asked (or covered by the email about their latest order): never asked again for this one.
    update public.orders set review_requested_at = now() where id = r.id;
  end loop;
  return v_n;
end $$;
