-- Founder's test round (3 Nov).
-- 1. Review requests: a buyer with two delivered orders got two emails at once, and orders
--    delivered last month (before reviews existed) were asked too. Now: timed from the moment
--    the order was really delivered (a day after, within two weeks), at most one email per buyer per store a week (about their latest order; the
--    others can still be reviewed from their own tracking links).
-- 2. Phone alerts: "Send a test alert" in Settings sends one to this phone only, so a seller
--    can see at once that alerts reach it.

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

-- A test alert to this phone only.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'buyer_message', 'store_message', 'tester_feedback', 'seller_invite', 'partner_application',
  'invoice_sent', 'invoice_reminder', 'seller_birthday', 'affiliate_application', 'affiliate_decision', 'affiliate_paid',
  'new_sign_in', 'authenticator_added', 'authenticator_removed',
  'unpaid_reminder', 'review_request', 'price_list_ready', 'monthly_records', 'cart_reminder', 'push_test'));

create function public.push_test(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from public.push_subscriptions s where s.user_id = auth.uid() and s.endpoint = p_endpoint) then
    raise exception 'not_on_here' using errcode = 'P0002';
  end if;
  if (select count(*) from public.notifications n where n.kind = 'push_test' and n.data ->> 'user_id' = auth.uid()::text
        and n.created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'too_many_tests' using errcode = 'P0001';
  end if;
  perform public.enqueue_notification('push_test', 'push-test:' || auth.uid() || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
    null, null, null, null, jsonb_build_object('user_id', auth.uid(), 'endpoint', p_endpoint));
end $$;
revoke all on function public.push_test(text) from public, anon;
grant execute on function public.push_test(text) to authenticated;

create or replace function public.push_targets(p_notification bigint) returns table (endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with n as (
    update public.notifications x set pushed_at = now()
     where x.id = p_notification and x.pushed_at is null
       and x.kind in ('new_order', 'order_update', 'low_stock', 'wholesale_request', 'store_message', 'new_sign_in', 'authenticator_added', 'authenticator_removed', 'push_test')
    returning x.kind, x.merchant_id, x.order_id, x.data
  )
  select distinct s.endpoint, s.p256dh, s.auth
    from n join public.push_subscriptions s on
      (n.kind = 'push_test' and s.user_id = (n.data ->> 'user_id')::uuid and s.endpoint = n.data ->> 'endpoint')
      or (n.kind in ('new_sign_in', 'authenticator_added', 'authenticator_removed') and s.user_id = (n.data ->> 'user_id')::uuid)
      or (n.kind = 'order_update' and s.order_id = n.order_id and public.is_pro(n.merchant_id))
      or (n.kind not in ('order_update', 'new_sign_in', 'authenticator_added', 'authenticator_removed', 'push_test')
          and (n.kind = 'new_order' or public.is_pro(n.merchant_id)) and s.user_id in (
        select mm.user_id from public.merchant_members mm
         where mm.merchant_id = n.merchant_id
           and (mm.role = 'owner'
             or (public.is_pro(n.merchant_id) and mm.role = 'staff'
                 and (case n.kind when 'new_order' then 'orders' when 'low_stock' then 'stock' else 'buyers' end) = any(mm.permissions)))));
end $$;

-- 3. Own web address: founders switch a store's address live (or back) from Woriki Control,
--    after adding it in Cloudflare Pages and to the "I am human" check; the store is told.
create function public.admin_set_domain(p_merchant uuid, p_live boolean) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; v_before text;
begin
  perform public.admin_guard();
  select * into m from public.merchants where id = p_merchant for update;
  if not found or m.custom_domain is null then raise exception 'no_domain' using errcode = 'P0002'; end if;
  v_before := m.domain_status;
  update public.merchants set domain_status = case when p_live then 'active' else 'pending' end where id = p_merchant;
  if p_live then
    perform public.notify_store(p_merchant, 'Your own web address is live',
      'Buyers can now open your store at https://' || m.custom_domain || '. Same stock, same checkout, same tracking.', 'success', 'https://' || m.custom_domain, 'Open it');
  end if;
  return public.admin_log('store.domain', 'store', p_merchant::text,
    m.custom_domain || ': ' || v_before || ' → ' || case when p_live then 'active' else 'pending' end,
    jsonb_build_object('domain_status', v_before), jsonb_build_object('domain_status', case when p_live then 'active' else 'pending' end), null, false);
end $$;
revoke all on function public.admin_set_domain(uuid, boolean) from public, anon;
grant execute on function public.admin_set_domain(uuid, boolean) to authenticated;
