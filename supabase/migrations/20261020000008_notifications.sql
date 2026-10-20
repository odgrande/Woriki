-- Email notifications. Events are queued here by triggers; the
-- send-notifications edge function sends them (via Resend) every minute.
-- Recipients are resolved at send time, so a buyer's email that arrives with
-- the payment webhook a moment later is still used.

create table public.notifications (
  id          bigint generated always as identity primary key,
  kind        text not null check (kind in ('welcome_merchant', 'new_order', 'order_update', 'wholesale_request',
                                            'wholesale_approved', 'staff_invite', 'early_access')),
  dedupe_key  text not null unique,           -- the same event is never emailed twice
  merchant_id uuid references public.merchants (id) on delete cascade,
  order_id    uuid references public.orders (id) on delete cascade,
  customer_id uuid references public.customers (id) on delete cascade,
  to_email    text,                           -- set for invites; resolved otherwise
  data        jsonb not null default '{}'::jsonb,
  status      text not null default 'queued' check (status in ('queued', 'sent', 'failed', 'skipped')),
  attempts    int not null default 0,
  last_error  text,
  created_at  timestamptz not null default now(),
  sent_at     timestamptz
);
create index on public.notifications (status, created_at) where status = 'queued';
alter table public.notifications enable row level security;
grant all on public.notifications to service_role;

create function public.enqueue_notification(p_kind text, p_key text, p_merchant uuid, p_order uuid, p_customer uuid, p_to text, p_data jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (kind, dedupe_key, merchant_id, order_id, customer_id, to_email, data)
  values (p_kind, p_key, p_merchant, p_order, p_customer, p_to, coalesce(p_data, '{}'::jsonb))
  on conflict (dedupe_key) do nothing
$$;

-- New store owner: welcome email.
create function public.notify_member() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'owner' then
    perform public.enqueue_notification('welcome_merchant', 'welcome:' || new.merchant_id || ':' || new.user_id,
      new.merchant_id, null, null, (select u.email from auth.users u where u.id = new.user_id), '{}');
  end if;
  return new;
end $$;
create trigger notify_member after insert on public.merchant_members for each row execute function public.notify_member();

-- Order steps: the buyer hears about each one; the store hears about new paid orders.
create function public.notify_order_event() returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_order public.orders;
begin
  if new.status not in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered', 'refund_due') then return new; end if;
  select * into v_order from public.orders where id = new.order_id;
  perform public.enqueue_notification('order_update', 'order:' || new.order_id || ':' || new.status,
    new.merchant_id, new.order_id, v_order.customer_id, null,
    jsonb_build_object('status', new.status, 'courier', new.courier, 'waybill', new.waybill_number));
  if new.status = 'paid' then
    perform public.enqueue_notification('new_order', 'new_order:' || new.order_id,
      new.merchant_id, new.order_id, v_order.customer_id, null, '{}');
  end if;
  return new;
end $$;
create trigger notify_order_event after insert on public.order_events for each row execute function public.notify_order_event();

-- Wholesaler asked: tell the store. Approved: tell the buyer.
create function public.notify_wholesale() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.wholesale_status = 'pending' and (tg_op = 'INSERT' or old.wholesale_status is distinct from 'pending') then
    perform public.enqueue_notification('wholesale_request', 'wh_req:' || new.id || ':' || extract(epoch from now())::bigint,
      new.merchant_id, null, new.id, null, '{}');
  elsif new.wholesale_status = 'approved' and tg_op = 'UPDATE' and old.wholesale_status is distinct from 'approved' then
    perform public.enqueue_notification('wholesale_approved', 'wh_ok:' || new.id || ':' || extract(epoch from now())::bigint,
      new.merchant_id, null, new.id, null, '{}');
  end if;
  return new;
end $$;
create trigger notify_wholesale after insert or update of wholesale_status on public.customers
  for each row execute function public.notify_wholesale();

-- Staff invite: email the invited address.
create function public.notify_invite() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.enqueue_notification('staff_invite', 'invite:' || new.merchant_id || ':' || new.email,
    new.merchant_id, null, null, new.email, '{}');
  return new;
end $$;
create trigger notify_invite after insert on public.merchant_invites for each row execute function public.notify_invite();

-- Early-access sign-up: tell the Woriki team (address set in the sender).
create function public.notify_early_access() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.enqueue_notification('early_access', 'early:' || new.id, null, null, null, null,
    jsonb_build_object('business', new.business_name, 'phone', new.phone, 'sells', new.sells, 'market', new.market));
  return new;
end $$;
create trigger notify_early_access after insert on public.early_access for each row execute function public.notify_early_access();

-- For the sender: queued notifications with everything needed to write them.
-- Recipients: explicit to_email, else the buyer (their account email, or the
-- email the payment provider collected), else the store's owners and staff.
create function public.claim_notifications(p_limit int default 20)
returns table (id bigint, kind text, recipients text[], data jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with picked as (
    select n.* from public.notifications n
     where n.status = 'queued' and n.attempts < 5
     order by n.created_at
     limit p_limit
     for update skip locked
  ), bumped as (
    update public.notifications n set attempts = n.attempts + 1 from picked where n.id = picked.id returning n.id
  )
  select p.id, p.kind,
    case
      when p.to_email is not null then array[p.to_email]
      when p.kind in ('order_update', 'wholesale_approved') then
        array_remove(array[(select coalesce(c.email, u.email) from public.customers c left join auth.users u on u.id = c.user_id where c.id = p.customer_id)], null)
      when p.kind in ('new_order', 'wholesale_request') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and u.email is not null)
      else array[]::text[]
    end,
    p.data || jsonb_build_object(
      'store', (select jsonb_build_object('name', m.name, 'slug', m.slug) from public.merchants m where m.id = p.merchant_id),
      'customer', (select jsonb_build_object('name', c.name, 'business', c.business_name, 'phone', c.phone) from public.customers c where c.id = p.customer_id),
      'order', (select jsonb_build_object(
          'reference', o.reference, 'tracking_token', o.tracking_token, 'subtotal_kobo', o.subtotal_kobo, 'channel', o.channel,
          'items', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.name, 'label', v.label, 'quantity', oi.quantity, 'unit_price_kobo', oi.unit_price_kobo) order by pr.name), '[]'::jsonb)
                      from public.order_items oi join public.product_variants v on v.id = oi.variant_id join public.products pr on pr.id = v.product_id
                     where oi.order_id = o.id))
        from public.orders o where o.id = p.order_id)
    )
  from picked p;
end $$;

create function public.finish_notification(p_id bigint, p_status text, p_error text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.notifications
     set status = case when p_status = 'failed' and attempts < 5 then 'queued' else p_status end,
         last_error = p_error,
         sent_at = case when p_status = 'sent' then now() end
   where id = p_id;
end $$;

-- The payment provider tells us the buyer's email; keep it for order updates.
create function public.set_buyer_email(p_order_reference text, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return; end if;
  update public.customers c set email = lower(p_email)
    from public.orders o where o.reference = p_order_reference and c.id = o.customer_id and c.email is null;
end $$;

revoke all on function public.enqueue_notification(text, text, uuid, uuid, uuid, text, jsonb), public.claim_notifications(int),
  public.finish_notification(bigint, text, text), public.set_buyer_email(text, text),
  public.notify_member(), public.notify_order_event(), public.notify_wholesale(), public.notify_invite(), public.notify_early_access()
  from public, anon, authenticated;
grant execute on function public.claim_notifications(int), public.finish_notification(bigint, text, text), public.set_buyer_email(text, text) to service_role;
