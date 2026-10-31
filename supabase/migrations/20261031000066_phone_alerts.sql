-- Phone alerts (web push), asked 31 Oct. The same events as the emails, sent by
-- send-notifications through the browser's own push service: no paid service,
-- no Meta approval.
-- * Free: the owner's phone gets every new order.
-- * Pro (and Enterprise): also low stock, wholesaler requests and buyer replies;
--   staff phones (only what their ticks allow); and the store's buyers can turn
--   on alerts from their tracking link for that order: paid, packed, on the way,
--   at the park, delivered.
-- Each alert is sent once, whatever happens to the email.

create table public.push_subscriptions (
  id         bigint generated always as identity primary key,
  endpoint   text not null check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh     text not null check (length(p256dh) between 80 and 100),
  auth       text not null check (length(auth) between 16 and 32),
  user_id    uuid references auth.users (id) on delete cascade,
  order_id   uuid references public.orders (id) on delete cascade,
  created_at timestamptz not null default now(),
  check ((user_id is null) <> (order_id is null))
);
-- One browser has one endpoint, used for its seller alerts and for any orders it follows.
create unique index push_subscriptions_one on public.push_subscriptions (endpoint, coalesce(user_id::text, ''), coalesce(order_id::text, ''));
create index on public.push_subscriptions (user_id) where user_id is not null;
create index on public.push_subscriptions (order_id) where order_id is not null;
alter table public.push_subscriptions enable row level security;
grant all on public.push_subscriptions to service_role;

alter table public.notifications add column pushed_at timestamptz;

-- A signed-in seller's phone. At most 10 phones per person (the oldest goes).
create function public.push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
  insert into public.push_subscriptions (endpoint, p256dh, auth, user_id) values (p_endpoint, p_p256dh, p_auth, auth.uid());
  delete from public.push_subscriptions where id in (
    select id from public.push_subscriptions where user_id = auth.uid() order by created_at desc offset 10);
end $$;

-- A buyer's phone, for the order behind this tracking link. At most 5 phones per order.
create function public.push_subscribe_order(p_tracking_token text, p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
declare v uuid;
begin
  select o.id into v from public.orders o where o.tracking_token = p_tracking_token and public.is_pro(o.merchant_id);
  if v is null then raise exception 'not available for this order' using errcode = 'P0002'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and order_id = v;
  insert into public.push_subscriptions (endpoint, p256dh, auth, order_id) values (p_endpoint, p_p256dh, p_auth, v);
  delete from public.push_subscriptions where id in (
    select id from public.push_subscriptions where order_id = v order by created_at desc offset 5);
end $$;

-- Turn alerts off on this phone: the seller's own, or one order's.
create function public.push_unsubscribe(p_endpoint text, p_tracking_token text default null) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions s
   where s.endpoint = p_endpoint
     and ((p_tracking_token is null and s.user_id = auth.uid())
       or (p_tracking_token is not null and s.order_id = (select o.id from public.orders o where o.tracking_token = p_tracking_token)))
$$;

-- Which phones get the alert for this notification. Claims it, so it is sent once.
create function public.push_targets(p_notification bigint) returns table (endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with n as (
    update public.notifications x set pushed_at = now()
     where x.id = p_notification and x.pushed_at is null
       and x.kind in ('new_order', 'order_update', 'low_stock', 'wholesale_request', 'store_message')
    returning x.kind, x.merchant_id, x.order_id
  )
  select distinct s.endpoint, s.p256dh, s.auth
    from n join public.push_subscriptions s on
      (n.kind = 'order_update' and s.order_id = n.order_id and public.is_pro(n.merchant_id))
      or (n.kind <> 'order_update' and (n.kind = 'new_order' or public.is_pro(n.merchant_id)) and s.user_id in (
        select mm.user_id from public.merchant_members mm
         where mm.merchant_id = n.merchant_id
           and (mm.role = 'owner'
             or (public.is_pro(n.merchant_id) and mm.role = 'staff'
                 and (case n.kind when 'new_order' then 'orders' when 'low_stock' then 'stock' else 'buyers' end) = any(mm.permissions)))));
end $$;

-- Can the buyer behind this tracking link turn on phone alerts? (The store is on Pro.)
create function public.push_order_available(p_tracking_token text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orders o where o.tracking_token = p_tracking_token and public.is_pro(o.merchant_id))
$$;

-- The push service says this phone is gone (unsubscribed, app removed): forget it.
create function public.push_gone(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
end $$;

revoke all on function public.push_subscribe(text, text, text), public.push_subscribe_order(text, text, text, text),
  public.push_unsubscribe(text, text), public.push_order_available(text), public.push_targets(bigint), public.push_gone(text) from public, anon;
grant execute on function public.push_subscribe(text, text, text) to authenticated;
grant execute on function public.push_subscribe_order(text, text, text, text), public.push_unsubscribe(text, text), public.push_order_available(text) to anon, authenticated;
grant execute on function public.push_targets(bigint), public.push_gone(text) to service_role;
