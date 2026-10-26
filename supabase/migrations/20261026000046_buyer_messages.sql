-- F4: a store writes to a buyer, and the buyer can answer, inside Woriki.
--
-- One conversation per store and buyer email (the email the buyer paid
-- with; the same one their account signs in with), so guest buyers are
-- reached too. A store can only start one with someone who ordered from it.
-- The buyer reads and answers in My orders, gets an email (at most one every
-- 15 minutes per conversation), and can report a message to Woriki in one
-- tap. Limits stop a store or a buyer flooding anyone.

create table public.buyer_threads (
  id            uuid primary key default gen_random_uuid(),
  merchant_id   uuid not null references public.merchants (id),
  buyer_email   text not null check (buyer_email = lower(buyer_email) and length(buyer_email) <= 120),
  buyer_name    text,
  last_at       timestamptz not null default now(),
  last_preview  text,
  store_unread  int not null default 0,
  buyer_unread  int not null default 0,
  created_at    timestamptz not null default now(),
  unique (merchant_id, buyer_email)
);
create index buyer_threads_merchant_idx on public.buyer_threads (merchant_id, last_at desc);
create index buyer_threads_buyer_idx on public.buyer_threads (buyer_email, last_at desc);
alter table public.buyer_threads enable row level security;  -- no policies: through the functions below

create table public.buyer_messages (
  id          bigint generated always as identity primary key,
  thread_id   uuid not null references public.buyer_threads (id) on delete cascade,
  sender      text not null check (sender in ('store', 'buyer')),
  sender_user uuid,
  body        text not null check (length(body) between 1 and 1000),
  order_ref   text,
  created_at  timestamptz not null default now()
);
create index buyer_messages_thread_idx on public.buyer_messages (thread_id, created_at);
alter table public.buyer_messages enable row level security;  -- no policies

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'buyer_message', 'store_message'));

create function public.clean_message(p text) returns text language sql immutable set search_path = '' as $$
  select nullif(left(regexp_replace(trim(coalesce(p, '')), '\n{3,}', E'\n\n', 'g'), 1000), '')
$$;

-- The store writes to the buyer of one of its orders.
create function public.send_buyer_message(p_merchant uuid, p_order uuid, p_body text) returns uuid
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

-- The store's conversations, newest first.
create function public.store_threads(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'buyer_email', t.buyer_email, 'buyer_name', t.buyer_name, 'last_at', t.last_at,
           'preview', t.last_preview, 'unread', t.store_unread) order by t.last_at desc), '[]'::jsonb)
    from (select * from public.buyer_threads where merchant_id = p_merchant and public.is_member(p_merchant) order by last_at desc limit 200) t
$$;

-- One conversation; opening it marks the buyer's messages read for the store.
create function public.store_thread(p_merchant uuid, p_thread uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.buyer_threads;
begin
  if not public.is_member(p_merchant) then raise exception 'not_member' using errcode = '42501'; end if;
  select * into t from public.buyer_threads where id = p_thread and merchant_id = p_merchant;
  if not found then raise exception 'thread_not_found' using errcode = 'P0002'; end if;
  update public.buyer_threads set store_unread = 0 where id = t.id;
  return jsonb_build_object('id', t.id, 'buyer_email', t.buyer_email, 'buyer_name', t.buyer_name,
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', bm.id, 'sender', bm.sender, 'body', bm.body, 'order_ref', bm.order_ref, 'at', bm.created_at) order by bm.created_at)
                           from (select * from public.buyer_messages where thread_id = t.id order by created_at desc limit 200) bm), '[]'::jsonb));
end $$;

-- The store answers inside a conversation (no order needed once it exists).
create function public.store_reply(p_merchant uuid, p_thread uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.buyer_threads; m public.merchants; v_body text := public.clean_message(p_body);
begin
  if not public.is_member(p_merchant) then raise exception 'not_member' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant;
  if m.status <> 'active' or m.deleted_at is not null then raise exception 'store_on_hold' using errcode = 'P0001'; end if;
  if v_body is null then raise exception 'say_more' using errcode = '22023'; end if;
  select * into t from public.buyer_threads where id = p_thread and merchant_id = p_merchant for update;
  if not found then raise exception 'thread_not_found' using errcode = 'P0002'; end if;
  if (select count(*) from public.buyer_messages where thread_id = t.id and sender = 'store' and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'too_many_messages' using errcode = 'P0001';
  end if;
  insert into public.buyer_messages (thread_id, sender, sender_user, body) values (t.id, 'store', auth.uid(), v_body);
  update public.buyer_threads set last_at = now(), last_preview = left(v_body, 140), buyer_unread = buyer_unread + 1, store_unread = 0 where id = t.id;
  perform public.enqueue_notification('buyer_message', 'buyer-msg:' || t.id || ':' || floor(extract(epoch from now()) / 900)::bigint, null, null, null, t.buyer_email,
    jsonb_build_object('store_name', m.name, 'store_slug', m.slug, 'preview', left(v_body, 300), 'buyer_name', t.buyer_name));
end $$;

-- Unread conversations, for the dashboard menu.
create function public.store_unread_messages(p_merchant uuid) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.buyer_threads where merchant_id = p_merchant and store_unread > 0 and public.is_member(p_merchant)
$$;

-- The buyer's side: conversations on their verified email.
create function public.my_threads() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'store', m.name, 'store_slug', m.slug, 'last_at', t.last_at,
           'preview', t.last_preview, 'unread', t.buyer_unread) order by t.last_at desc), '[]'::jsonb)
    from public.buyer_threads t join public.merchants m on m.id = t.merchant_id
   where public.my_verified_email() is not null and t.buyer_email = public.my_verified_email() and m.deleted_at is null
$$;

create function public.my_thread(p_thread uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.buyer_threads; m public.merchants;
begin
  select * into t from public.buyer_threads where id = p_thread and buyer_email = public.my_verified_email();
  if not found or public.my_verified_email() is null then raise exception 'thread_not_found' using errcode = 'P0002'; end if;
  select * into m from public.merchants where id = t.merchant_id;
  update public.buyer_threads set buyer_unread = 0 where id = t.id;
  return jsonb_build_object('id', t.id, 'store', m.name, 'store_slug', m.slug, 'verified', public.store_verified(m.id),
    'messages', coalesce((select jsonb_agg(jsonb_build_object('id', bm.id, 'sender', bm.sender, 'body', bm.body, 'order_ref', bm.order_ref, 'at', bm.created_at) order by bm.created_at)
                           from (select * from public.buyer_messages where thread_id = t.id order by created_at desc limit 200) bm), '[]'::jsonb));
end $$;

-- The buyer answers. 20 an hour; owners hear by email (at most every 15 minutes per conversation).
create function public.buyer_reply(p_thread uuid, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.buyer_threads; m public.merchants; v_body text := public.clean_message(p_body); ow record;
begin
  if public.is_blocked() then raise exception 'account_blocked' using errcode = '42501'; end if;
  select * into t from public.buyer_threads where id = p_thread and buyer_email = public.my_verified_email() for update;
  if not found or public.my_verified_email() is null then raise exception 'thread_not_found' using errcode = 'P0002'; end if;
  if v_body is null then raise exception 'say_more' using errcode = '22023'; end if;
  if (select count(*) from public.buyer_messages where thread_id = t.id and sender = 'buyer' and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'too_many_messages' using errcode = 'P0001';
  end if;
  select * into m from public.merchants where id = t.merchant_id;
  insert into public.buyer_messages (thread_id, sender, sender_user, body) values (t.id, 'buyer', auth.uid(), v_body);
  update public.buyer_threads set last_at = now(), last_preview = left(v_body, 140), store_unread = store_unread + 1, buyer_unread = 0 where id = t.id;
  for ow in select au.email from public.merchant_members mm join auth.users au on au.id = mm.user_id
            where mm.merchant_id = m.id and mm.role = 'owner' and au.email is not null loop
    perform public.enqueue_notification('store_message', 'store-msg:' || t.id || ':' || md5(ow.email) || ':' || floor(extract(epoch from now()) / 900)::bigint, m.id, null, null, ow.email,
      jsonb_build_object('store_name', m.name, 'buyer_name', coalesce(t.buyer_name, 'A buyer'), 'preview', left(v_body, 300)));
  end loop;
end $$;

-- The buyer reports a conversation to Woriki: the store's last messages go with it.
create function public.report_thread(p_thread uuid, p_details text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare t public.buyer_threads; v_id uuid; v_log text;
begin
  select * into t from public.buyer_threads where id = p_thread and buyer_email = public.my_verified_email();
  if not found or public.my_verified_email() is null then raise exception 'thread_not_found' using errcode = 'P0002'; end if;
  if exists (select 1 from public.reports where merchant_id = t.merchant_id and reporter_email = t.buyer_email and kind = 'store'
              and status in ('open', 'reviewing') and created_at > now() - interval '1 day') then
    raise exception 'already_flagged' using errcode = 'P0001';
  end if;
  select string_agg(to_char(x.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') || ' ' || x.sender || ': ' || x.body, E'\n' order by x.created_at)
    into v_log from (select * from public.buyer_messages where thread_id = t.id order by created_at desc limit 10) x;
  insert into public.reports (kind, reason, merchant_id, reporter_user, reporter_email, buyer_email, details)
  values ('store', 'fraud', t.merchant_id, auth.uid(), t.buyer_email, t.buyer_email,
          left(coalesce(nullif(trim(p_details), '') || E'\n\n', '') || 'Reported from Woriki messages:' || E'\n' || coalesce(v_log, ''), 2000))
  returning id into v_id;
  perform public.alert_admins_report(v_id);
  return v_id;
end $$;

-- Erasing a store erases its conversations too (buyers' messages are personal data).
create or replace function public.erase_store(p_merchant uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; ow record;
begin
  select * into m from public.merchants where id = p_merchant for update;
  if not found or m.deleted_at is not null then return; end if;
  for ow in select au.email from public.merchant_members mm join auth.users au on au.id = mm.user_id
            where mm.merchant_id = p_merchant and mm.role = 'owner' and au.email is not null loop
    perform public.enqueue_notification('store_deleted', 'deleted:' || p_merchant || ':' || md5(ow.email), null, null, null, ow.email,
      jsonb_build_object('store_name', m.name));
  end loop;
  delete from public.merchant_members where merchant_id = p_merchant;
  delete from public.store_payout_banks where merchant_id = p_merchant;
  delete from public.buyer_threads where merchant_id = p_merchant;
  delete from public.merchant_invites where merchant_id = p_merchant;
  delete from public.merchant_locations where merchant_id = p_merchant;
  delete from public.merchant_shipping where merchant_id = p_merchant;
  delete from public.bundles where merchant_id = p_merchant;
  delete from public.announcements where merchant_id = p_merchant;
  delete from public.delivery_quotes where merchant_id = p_merchant;
  delete from public.coupons where merchant_id = p_merchant;
  delete from public.notifications where merchant_id = p_merchant and status = 'queued';
  update public.throne_bids set status = 'cancelled', updated_at = now() where merchant_id = p_merchant and status in ('open', 'won');
  update public.products set is_active = false, featured = false, archived_at = coalesce(archived_at, now()), description = null, digital_url = null
   where merchant_id = p_merchant;
  update public.product_variants set image_path = null where merchant_id = p_merchant;
  -- Buyers: no names, phones or emails left behind (each gets a placeholder number, so the records still add up).
  update public.customers c set name = 'Removed', email = null, user_id = null, business_name = null,
         phone = '000' || lpad(x.n::text, 8, '0')
    from (select id, row_number() over (order by created_at, id) n from public.customers where merchant_id = p_merchant) x
   where c.id = x.id;
  update public.orders set buyer_email = null, ship_to = null, ship_from = null, last_location = null,
         delivery = case when delivery is null then null else delivery - 'address' - 'phone' - 'note' - 'name' - 'email' - 'landmark' - 'pickup' end
   where merchant_id = p_merchant;
  update public.merchants set
    name = 'Deleted store', slug = 'deleted-' || left(replace(id::text, '-', ''), 12),
    whatsapp_phone = null, logo_path = null, banner_path = null, socials = '{}'::jsonb, storefront = '{}'::jsonb,
    tagline = null, custom_domain = null, domain_status = 'none', market = null, city = null, category = null,
    listed = false, featured_until = null, status = 'deleted', status_reason = 'Deleted', status_changed_at = now(),
    deleted_at = now(), delete_after = coalesce(delete_after, now())
   where id = p_merchant;
  insert into public.storage_purges (prefix) values (p_merchant::text);
end $$;

revoke all on function public.clean_message(text), public.send_buyer_message(uuid, uuid, text), public.store_threads(uuid), public.store_thread(uuid, uuid),
  public.store_reply(uuid, uuid, text), public.store_unread_messages(uuid), public.my_threads(), public.my_thread(uuid), public.buyer_reply(uuid, text),
  public.report_thread(uuid, text)
  from public, anon, authenticated;
grant execute on function public.send_buyer_message(uuid, uuid, text), public.store_threads(uuid), public.store_thread(uuid, uuid),
  public.store_reply(uuid, uuid, text), public.store_unread_messages(uuid), public.my_threads(), public.my_thread(uuid), public.buyer_reply(uuid, text),
  public.report_thread(uuid, text) to authenticated;

select 'migration 46 ok' as done;
