-- Messages on Free and Pro: replying is always free and unlimited, for the
-- store and the buyer. Free stores can start up to 20 new conversations a
-- month (Lagos time); Pro starts as many as it needs.

-- This month's new conversations, and the Free limit (null on Pro).
create or replace function public.message_allowance(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pro', public.is_pro(p_merchant),
    'limit', case when public.is_pro(p_merchant) then null else 20 end,
    'used', (select count(*) from public.buyer_threads t where t.merchant_id = p_merchant
              and t.created_at >= (date_trunc('month', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos')),
    'resets', (date_trunc('month', now() at time zone 'Africa/Lagos') + interval '1 month') at time zone 'Africa/Lagos')
  where public.is_member(p_merchant) or public.is_service_role() or public.plan_exempt()
$$;

create or replace function public.send_buyer_message(p_merchant uuid, p_order uuid, p_body text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.orders; c public.customers; m public.merchants; t public.buyer_threads; v_body text := public.clean_message(p_body); v_email text;
begin
  if not public.is_member(p_merchant) then raise exception 'not_member' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant;
  if m.status <> 'active' or m.deleted_at is not null then raise exception 'store_on_hold' using errcode = 'P0001'; end if;
  if v_body is null then raise exception 'say_more' using errcode = '22023'; end if;
  select * into o from public.orders where id = p_order and merchant_id = p_merchant;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  select * into c from public.customers where id = o.customer_id;
  v_email := lower(coalesce(o.buyer_email, c.email));
  if v_email is null then raise exception 'no_buyer_email' using errcode = 'P0001'; end if;
  -- No flooding: 60 an hour from a store, 10 an hour to one buyer.
  if (select count(*) from public.buyer_messages bm join public.buyer_threads bt on bt.id = bm.thread_id
       where bt.merchant_id = p_merchant and bm.sender = 'store' and bm.created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too_many_messages' using errcode = 'P0001';
  end if;
  -- Free starts up to 20 new conversations a month; replies and Pro are unlimited.
  if not exists (select 1 from public.buyer_threads where merchant_id = p_merchant and buyer_email = v_email)
     and not public.is_pro(p_merchant) and not public.plan_exempt()
     and (public.message_allowance(p_merchant) ->> 'used')::int >= (public.message_allowance(p_merchant) ->> 'limit')::int then
    raise exception 'free_message_limit' using errcode = 'P0001';
  end if;
  insert into public.buyer_threads (merchant_id, buyer_email, buyer_name) values (p_merchant, v_email, c.name)
  on conflict (merchant_id, buyer_email) do update set buyer_name = coalesce(excluded.buyer_name, public.buyer_threads.buyer_name)
  returning * into t;
  if (select count(*) from public.buyer_messages where thread_id = t.id and sender = 'store' and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too_many_messages' using errcode = 'P0001';
  end if;
  insert into public.buyer_messages (thread_id, sender, sender_user, body, order_ref) values (t.id, 'store', auth.uid(), v_body, o.reference);
  update public.buyer_threads set last_at = now(), last_preview = left(v_body, 140), buyer_unread = buyer_unread + 1, store_unread = 0 where id = t.id;
  perform public.enqueue_notification('buyer_message', 'buyer-msg:' || t.id || ':' || floor(extract(epoch from now()) / 900)::bigint, null, null, null, v_email,
    jsonb_build_object('store_name', m.name, 'store_slug', m.slug, 'preview', left(v_body, 300), 'order_ref', o.reference, 'buyer_name', c.name));
  return t.id;
end $$;

revoke all on function public.message_allowance(uuid) from public, anon, authenticated;
grant execute on function public.message_allowance(uuid) to authenticated;

select 'migration 47 ok' as done;
