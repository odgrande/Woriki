-- Fixes from the founders' live phone test, 14 Nov 2026.
--
-- 1. Free has no product limit: a wholesaler puts the whole catalogue on Woriki for free.
-- 2. Pro is what a growing wholesaler pays for: the 7pm daily business report is a Pro report.
-- 3. Card checkout (Bachs) waits behind "Coming soon": every buyer pays the store directly by
--    transfer until Woriki switches the setting 'card_checkout_open' on.
-- 4. Credit sales: the buyer's details, pay day, note and bank details stay editable after the
--    goods have left (items and amounts stay fixed); the invoice always shows how to pay.
-- 5. "I have paid": the buyer tells the store from the invoice or tracking page. It never marks
--    anything paid; the store is alerted to check its own bank app.
-- 6. Snap waybill: a note about the vehicle or driver, the buyer's email for credit goods, and
--    undo for a "sent" tapped by mistake (store: 48 hours; Woriki Control: any fulfilment step).
-- 7. Bus fee by where the buyer is: zones of states, each with its own fee.
-- 8. Add-ons coming later: sellers can say which they want.

-- Patches a live function in place, so checks added by earlier migrations stay.
create or replace function pg_temp.patch(p_fn text, p_from text, p_to text) returns void
language plpgsql as $$
declare def text; fixed text;
begin
  def := pg_get_functiondef(p_fn::regprocedure);
  fixed := replace(def, p_from, p_to);
  if fixed = def then raise exception 'patch did not apply to %: %', p_fn, left(p_from, 80); end if;
  execute fixed;
end $$;

-- Two new kinds of notice: the buyer's "I have paid" (to the store) and goods sent on credit (to the buyer).
do $$
declare d text;
begin
  select pg_get_constraintdef(oid) into d from pg_constraint where conname = 'notifications_kind_check';
  if position('''buyer_says_paid''' in d) > 0 then return; end if;
  if position('''daily_summary''::text' in d) = 0 then raise exception 'notifications_kind_check: daily_summary not found'; end if;
  alter table public.notifications drop constraint notifications_kind_check;
  execute 'alter table public.notifications add constraint notifications_kind_check '
    || replace(d, '''daily_summary''::text', '''daily_summary''::text, ''buyer_says_paid''::text, ''goods_sent''::text');
end $$;

-- ------------------------------------------------------------------ 1. Free: no product limit
create or replace function public.limit_free_products() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.plan_exempt() or public.is_pro(new.merchant_id) then return new; end if;
  -- Products on sale: no limit on any plan. Featured: Free 1, Pro 8.
  if new.featured and (tg_op = 'INSERT' or not old.featured) then
    if (select count(*) from public.products p
         where p.merchant_id = new.merchant_id and p.featured and p.archived_at is null and p.id <> new.id) >= 1 then
      raise exception 'free_featured_limit' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

create or replace function public.fit_free_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_bundles int;
begin
  if (old.plan = 'pro' or old.enterprise) and not (new.plan = 'pro' or new.enterprise) then
    -- Every product stays on sale. One featured product and one bundle on Free.
    with keep as (select p.id from public.products p where p.merchant_id = new.id and p.featured order by p.created_at desc limit 1)
    update public.products p set featured = false where p.merchant_id = new.id and p.featured and p.id not in (select id from keep);
    with keep as (select b.id from public.bundles b where b.merchant_id = new.id and b.is_active order by b.created_at limit 1)
    update public.bundles b set is_active = false where b.merchant_id = new.id and b.is_active and b.id not in (select id from keep);
    get diagnostics v_bundles = row_count;
    if v_bundles > 0 then
      perform public.notify_store(new.id, 'Back on Free: some things are switched off',
        v_bundles || ' bundles are switched off (Free has 1). Your products all stay on sale. Go Pro to switch them on again.',
        'warning', '/app/grow', 'Go Pro');
    end if;
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ 2. The daily report is Pro
select pg_temp.patch('public.enqueue_daily_summaries()',
  'where m.status = ''active'' and coalesce((m.alerts->>''daily_summary'')::boolean, true)',
  'where m.status = ''active'' and public.is_pro(m.id) and coalesce((m.alerts->>''daily_summary'')::boolean, true)');

-- ------------------------------------------------------------------ 3. Card checkout: coming soon
-- Woriki opens it later with: insert into platform_settings (key, value) values ('card_checkout_open', 'true').
alter table public.platform_settings drop constraint platform_settings_key_check;
alter table public.platform_settings add constraint platform_settings_key_check check (key = any (array['signups_open', 'checkout_open', 'market_open',
  'woriki_delivery', 'delivery_markup', 'site_banner', 'throne_open', 'throne_min_bid_kobo', 'featured_week_kobo', 'featured_max', 'connect_only',
  'test_mode', 'payments_live', 'card_checkout_open']));
create or replace function public.store_pays_online(p_merchant_slug text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.setting_true('card_checkout_open')
     and (public.test_mode_on() or public.setting_true('payments_live'))
     and public.checkout_account(p_merchant_slug) is not null
$$;

-- ------------------------------------------------------------------ 4. Credit sales stay editable
alter table public.invoices add column if not exists buyer_says_paid_at timestamptz;
alter table public.invoices add column if not exists goods_note text;
alter table public.orders add column if not exists buyer_says_paid_at timestamptz;

-- The buyer's details, pay day, note and how to pay, on any invoice that is not cancelled.
-- Items and amounts are not touched: once goods or money have moved they stay as recorded.
create or replace function public.update_invoice_details(p_id uuid, p jsonb) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  i public.invoices;
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'buyer_phone', ''), '[\s().-]', '', 'g'), '');
  v_email text := nullif(lower(trim(coalesce(p ->> 'buyer_email', ''))), '');
  v_due date;
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.member_can('invoices', i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.status = 'cancelled' then raise exception 'invoice_locked' using errcode = 'P0001'; end if;
  if p ? 'buyer_name' and length(trim(coalesce(p ->> 'buyer_name', ''))) < 1 then raise exception 'buyer_required' using errcode = '22023'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email' using errcode = '22023'; end if;
  if nullif(p ->> 'due_date', '') is not null then
    begin v_due := (p ->> 'due_date')::date; exception when others then raise exception 'bad_date' using errcode = '22023'; end;
    if v_due < i.issue_date then raise exception 'bad_date' using errcode = '22023'; end if;
  end if;
  update public.invoices set
    buyer_name = case when p ? 'buyer_name' then left(trim(p ->> 'buyer_name'), 120) else buyer_name end,
    buyer_business = case when p ? 'buyer_business' then nullif(left(trim(coalesce(p ->> 'buyer_business', '')), 120), '') else buyer_business end,
    buyer_phone = case when p ? 'buyer_phone' then v_phone else buyer_phone end,
    buyer_email = case when p ? 'buyer_email' then v_email else buyer_email end,
    buyer_address = case when p ? 'buyer_address' then nullif(left(trim(coalesce(p ->> 'buyer_address', '')), 300), '') else buyer_address end,
    due_date = case when p ? 'due_date' then v_due else due_date end,
    notes = case when p ? 'notes' then nullif(left(trim(coalesce(p ->> 'notes', '')), 1000), '') else notes end,
    pay_note = case when p ? 'pay_note' then nullif(left(trim(coalesce(p ->> 'pay_note', '')), 300), '') else pay_note end,
    updated_at = now()
  where id = i.id returning * into i;
  return i;
end $$;
revoke all on function public.update_invoice_details(uuid, jsonb) from public, anon;
grant execute on function public.update_invoice_details(uuid, jsonb) to authenticated;

-- The invoice page always says how to pay: the invoice's own words, else the store's bank details.
select pg_temp.patch('public.invoice_public(text)',
  '''pay_note'', i.pay_note,',
  '''pay_note'', coalesce(nullif(trim(i.pay_note), ''''), m.pay_note), ''buyer_says_paid_at'', i.buyer_says_paid_at,');
select pg_temp.patch('public.invoice_public(text)',
  '''driver_phone'', i.goods_driver_phone)',
  '''driver_phone'', i.goods_driver_phone, ''note'', i.goods_note)');

-- The tracking page of an order paid to the store directly shows where to pay while it waits.
select pg_temp.patch('public.order_tracking(text)',
  '''merchant_whatsapp'', case when o.pay_route = ''direct'' then m.whatsapp_phone end,',
  '''merchant_whatsapp'', case when o.pay_route = ''direct'' then m.whatsapp_phone end,
    ''pay_note'', case when o.pay_route = ''direct'' and o.status = ''pending_payment'' then m.pay_note end,
    ''buyer_says_paid_at'', case when o.status = ''pending_payment'' then o.buyer_says_paid_at end,');

-- ------------------------------------------------------------------ 5. "I have paid"
-- Anyone with the invoice or tracking link may say it; it alerts the store once per 10 minutes and
-- changes nothing else. Only the store marks money as received, after checking its own bank app.
create or replace function public.buyer_says_paid(p_kind text, p_token text) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.orders; i public.invoices; v_bucket bigint := floor(extract(epoch from now()) / 600)::bigint;
begin
  if p_kind = 'order' then
    select * into o from public.orders where tracking_token = p_token for update;
    if not found or o.pay_route is distinct from 'direct' or o.status <> 'pending_payment' then return 'not_waiting'; end if;
    if o.buyer_says_paid_at > now() - interval '10 minutes' then return 'already'; end if;
    update public.orders set buyer_says_paid_at = now() where id = o.id;
    perform public.enqueue_notification('buyer_says_paid', 'says_paid:order:' || o.id || ':' || v_bucket, o.merchant_id, o.id, o.customer_id, null,
      jsonb_build_object('kind', 'order', 'reference', o.reference, 'amount_kobo', o.subtotal_kobo + coalesce(o.delivery_fee_kobo, 0), 'buyer_name', o.buyer_name));
    return 'ok';
  elsif p_kind = 'invoice' then
    select * into i from public.invoices where token = p_token for update;
    if not found or i.status <> 'sent' or i.total_kobo <= i.paid_kobo then return 'not_waiting'; end if;
    if i.buyer_says_paid_at > now() - interval '10 minutes' then return 'already'; end if;
    update public.invoices set buyer_says_paid_at = now() where id = i.id;
    perform public.enqueue_notification('buyer_says_paid', 'says_paid:invoice:' || i.id || ':' || v_bucket, i.merchant_id, null, null, null,
      jsonb_build_object('kind', 'invoice', 'reference', i.number, 'amount_kobo', i.total_kobo - i.paid_kobo, 'buyer_name', i.buyer_name, 'invoice_id', i.id));
    return 'ok';
  end if;
  return 'not_waiting';
end $$;
revoke all on function public.buyer_says_paid(text, text) from public;
grant execute on function public.buyer_says_paid(text, text) to anon, authenticated, service_role;

-- Emailed to the store's people, and a phone alert (every plan: it is about money coming in).
select pg_temp.patch('public.claim_notifications(integer)',
  'when p.kind in (''new_order'', ''wholesale_request'', ''low_stock'', ''daily_summary'', ''pro_ending'', ''pro_ended'') then',
  'when p.kind in (''new_order'', ''wholesale_request'', ''low_stock'', ''daily_summary'', ''pro_ending'', ''pro_ended'', ''buyer_says_paid'') then');
select pg_temp.patch('public.push_targets(bigint)',
  '''store_message'', ''new_sign_in'', ''authenticator_added'', ''authenticator_removed'', ''push_test'', ''daily_summary'')',
  '''store_message'', ''new_sign_in'', ''authenticator_added'', ''authenticator_removed'', ''push_test'', ''daily_summary'', ''buyer_says_paid'')');
select pg_temp.patch('public.push_targets(bigint)',
  '(n.kind = ''new_order'' or public.is_pro(n.merchant_id))',
  '(n.kind in (''new_order'', ''buyer_says_paid'') or public.is_pro(n.merchant_id))');
select pg_temp.patch('public.push_targets(bigint)',
  'case n.kind when ''new_order'' then ''orders''',
  'case n.kind when ''new_order'' then ''orders'' when ''buyer_says_paid'' then ''orders''');

-- ------------------------------------------------------------------ 6. Snap waybill
-- Order emails carry the store's note about the vehicle or driver.
select pg_temp.patch('public.notify_order_event()',
  'jsonb_build_object(''status'', new.status, ''courier'', new.courier, ''waybill'', new.waybill_number)',
  'jsonb_build_object(''status'', new.status, ''courier'', new.courier, ''waybill'', new.waybill_number, ''note'', new.note)');

drop function if exists public.send_with_photo(uuid, text, text, text, text);
create function public.send_with_photo(p_order_id uuid, p_courier text, p_waybill text, p_photo_path text, p_driver_phone text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  v_phone text := nullif(regexp_replace(coalesce(p_driver_phone, ''), '[\s().-]', '', 'g'), '');
  v_note text := nullif(left(trim(coalesce(p_note, '')), 200), '');
begin
  select * into o from public.orders where id = p_order_id;
  if not found or not public.is_member(o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if p_photo_path is null or p_photo_path not like o.merchant_id::text || '/%' or length(p_photo_path) > 200 then
    raise exception 'bad_photo' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  perform public.update_order_status(p_order_id, 'dispatched', v_note,
    nullif(left(trim(coalesce(p_courier, '')), 80), ''), nullif(left(trim(coalesce(p_waybill, '')), 80), ''));
  update public.order_events set photo_path = p_photo_path, driver_phone = v_phone
   where id = (select id from public.order_events where order_id = p_order_id and status = 'dispatched' order by created_at desc, id desc limit 1);
  -- The buyer's "on the way" email (queued a moment ago, not sent yet) also gets the driver's number.
  update public.notifications set data = data || jsonb_build_object('driver_phone', v_phone, 'photo', true)
   where dedupe_key = 'order:' || p_order_id || ':dispatched' and status = 'queued';
end $$;
revoke all on function public.send_with_photo(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.send_with_photo(uuid, text, text, text, text, text) to authenticated;

drop function if exists public.invoice_goods_sent(uuid, text, text, text, text);
create function public.invoice_goods_sent(p_id uuid, p_courier text, p_waybill text, p_photo_path text, p_driver_phone text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  i public.invoices;
  v_phone text := nullif(regexp_replace(coalesce(p_driver_phone, ''), '[\s().-]', '', 'g'), '');
  v_note text := nullif(left(trim(coalesce(p_note, '')), 200), '');
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.member_can('invoices', i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.status not in ('sent', 'paid') or not i.take_stock then raise exception 'invalid_status_change' using errcode = '22023'; end if;
  if p_photo_path is null or p_photo_path not like i.merchant_id::text || '/%' or length(p_photo_path) > 200 then
    raise exception 'bad_photo' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  update public.invoices
     set goods_sent_at = now(), goods_courier = nullif(left(trim(coalesce(p_courier, '')), 80), ''),
         goods_waybill = nullif(left(trim(coalesce(p_waybill, '')), 80), ''), goods_photo_path = p_photo_path, goods_driver_phone = v_phone,
         goods_note = v_note, updated_at = now()
   where id = i.id returning * into i;
  -- A buyer with an email on the invoice is told by email too.
  if i.buyer_email is not null then
    perform public.enqueue_notification('goods_sent', 'goods_sent:' || i.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
      i.merchant_id, null, null, i.buyer_email,
      jsonb_build_object('number', i.number, 'link', public.invoice_link(i.token), 'buyer', i.buyer_name,
        'store_name', (select m.name from public.merchants m where m.id = i.merchant_id),
        'courier', i.goods_courier, 'waybill', i.goods_waybill, 'driver_phone', v_phone, 'note', v_note));
  end if;
  return jsonb_build_object('link', public.invoice_link(i.token), 'number', i.number);
end $$;
revoke all on function public.invoice_goods_sent(uuid, text, text, text, text, text) from public, anon;
grant execute on function public.invoice_goods_sent(uuid, text, text, text, text, text) to authenticated;

-- "Sent" tapped by mistake: back to waiting to be sent, within 48 hours, for an order the store
-- sends itself (a booked courier's own updates move those). The photo leaves the buyer's page.
create or replace function public.undo_sent(p_order_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_at timestamptz; v_back public.order_status;
begin
  select * into o from public.orders where id = p_order_id for update;
  if not found or not public.member_can('orders', o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if o.status <> 'dispatched' then raise exception 'invalid_status_change' using errcode = '22023'; end if;
  if o.courier_order_id is not null then raise exception 'courier_booked' using errcode = '22023'; end if;
  select max(created_at) into v_at from public.order_events where order_id = o.id and status = 'dispatched';
  if v_at is not null and v_at < now() - interval '48 hours' then raise exception 'too_late_to_undo' using errcode = '22023'; end if;
  v_back := case when exists (select 1 from public.order_events where order_id = o.id and status = 'packaged') then 'packaged' else 'paid' end;
  update public.orders set status = v_back where id = o.id;
  delete from public.order_events where order_id = o.id and status = 'dispatched';
  -- Sending it again later tells the buyer again.
  update public.notifications set dedupe_key = dedupe_key || ':undone:' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
   where dedupe_key = 'order:' || o.id || ':dispatched';
  insert into public.order_events (order_id, merchant_id, status, note, created_by)
  values (o.id, o.merchant_id, v_back, 'Sent undone by the store', auth.uid());
  return v_back::text;
end $$;
revoke all on function public.undo_sent(uuid) from public, anon;
grant execute on function public.undo_sent(uuid) to authenticated;

create or replace function public.invoice_goods_unsent(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.member_can('invoices', i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.goods_sent_at is null then raise exception 'invalid_status_change' using errcode = '22023'; end if;
  if i.goods_sent_at < now() - interval '48 hours' then raise exception 'too_late_to_undo' using errcode = '22023'; end if;
  update public.invoices set goods_sent_at = null, goods_courier = null, goods_waybill = null, goods_photo_path = null,
         goods_driver_phone = null, goods_note = null, updated_at = now()
   where id = i.id;
end $$;
revoke all on function public.invoice_goods_unsent(uuid) from public, anon;
grant execute on function public.invoice_goods_unsent(uuid) to authenticated;

-- Woriki Control: set any fulfilment step (paid, packed, sent, at the park, delivered), with a
-- reason, logged. Stock is already taken in all of these, so nothing else moves.
create or replace function public.admin_set_order_status(p_id uuid, p_status public.order_status, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders;
  v_reason text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
  v_steps text[] := array['paid', 'packaged', 'dispatched', 'arrived', 'delivered'];
begin
  perform public.admin_guard();
  if v_reason is null or length(v_reason) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into o from public.orders where id = p_id for update;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if not (o.status::text = any(v_steps)) or not (p_status::text = any(v_steps)) then raise exception 'not_a_fulfilment_step' using errcode = '22023'; end if;
  if o.status = p_status then raise exception 'no_change' using errcode = '22023'; end if;
  -- Going back: the later steps can be announced again when they really happen.
  if array_position(v_steps, p_status::text) < array_position(v_steps, o.status::text) then
    update public.notifications set dedupe_key = dedupe_key || ':reset:' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint
     where dedupe_key in (select 'order:' || o.id || ':' || s from unnest(v_steps[array_position(v_steps, p_status::text) + 1:]) s);
  end if;
  update public.orders set status = p_status where id = o.id;
  insert into public.order_events (order_id, merchant_id, status, note, created_by)
  values (o.id, o.merchant_id, p_status, 'Woriki: ' || v_reason, auth.uid());
  return public.admin_log('order.status', 'order', p_id::text, o.reference || ': ' || o.status || ' → ' || p_status,
    jsonb_build_object('status', o.status), jsonb_build_object('status', p_status), v_reason, false);
end $$;
revoke all on function public.admin_set_order_status(uuid, public.order_status, text) from public, anon;
grant execute on function public.admin_set_order_status(uuid, public.order_status, text) to authenticated;

-- ------------------------------------------------------------------ 7. Bus fee by zone
alter table public.merchants add column if not exists park_zones jsonb not null default '[]'::jsonb;

create or replace function public.park_zones_ok(z jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(z) = 'array' and jsonb_array_length(z) <= 12
     and not exists (
       select 1 from jsonb_array_elements(z) e
        where jsonb_typeof(e) <> 'object'
           or length(coalesce(e ->> 'name', '')) not between 1 and 40
           or jsonb_typeof(e -> 'states') is distinct from 'array'
           or jsonb_array_length(e -> 'states') not between 1 and 37
           or jsonb_typeof(e -> 'fee_kobo') is distinct from 'number'
           or (e ->> 'fee_kobo')::numeric not between 0 and 10000000
           or (e ->> 'fee_kobo')::numeric <> floor((e ->> 'fee_kobo')::numeric)
           or exists (select 1 from jsonb_array_elements(e -> 'states') s where jsonb_typeof(s) <> 'string' or length(s #>> '{}') not between 2 and 40))
$$;
alter table public.merchants drop constraint if exists park_zones_ok;
alter table public.merchants add constraint park_zones_ok check (public.park_zones_ok(park_zones));
grant update (park_zones) on public.merchants to authenticated;

-- The bus fee for a buyer in this state: the first zone that names it, else the store's one fee.
create or replace function public.park_fee_for(p_merchant uuid, p_state text) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select (z ->> 'fee_kobo')::bigint
       from public.merchants m, jsonb_array_elements(m.park_zones) with ordinality as x(z, n)
      where m.id = p_merchant
        and exists (select 1 from jsonb_array_elements_text(z -> 'states') s where lower(s) = lower(trim(coalesce(p_state, ''))))
      order by x.n limit 1),
    (select m.park_fee_kobo from public.merchants m where m.id = p_merchant),
    0)
$$;
revoke all on function public.park_fee_for(uuid, text) from public;
grant execute on function public.park_fee_for(uuid, text) to anon, authenticated, service_role;

select pg_temp.patch('public.set_order_delivery(text,jsonb)',
  'delivery_fee_kobo = m.park_fee_kobo',
  'delivery_fee_kobo = public.park_fee_for(m.id, v ->> ''state'')');
select pg_temp.patch('public.store_delivery_options(text)',
  '''park'', m.park_sending, ''park_fee_kobo'', m.park_fee_kobo)',
  '''park'', m.park_sending, ''park_fee_kobo'', m.park_fee_kobo, ''park_zones'', m.park_zones)');

-- ------------------------------------------------------------------ 8. Add-ons: who wants which
create table if not exists public.addon_interest (
  merchant_id uuid not null references public.merchants(id) on delete cascade,
  addon text not null check (addon in ('debt_reminders', 'trust_badge', 'concierge_setup', 'market_boost')),
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (merchant_id, addon)
);
alter table public.addon_interest enable row level security;
drop policy if exists addon_interest_members on public.addon_interest;
create policy addon_interest_members on public.addon_interest for select to authenticated using (public.is_member(merchant_id));
grant select on public.addon_interest to authenticated;
grant select, insert, update, delete on public.addon_interest to service_role;

create or replace function public.want_addon(p_merchant uuid, p_addon text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_member(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.addon_interest (merchant_id, addon) values (p_merchant, p_addon) on conflict do nothing;
end $$;
revoke all on function public.want_addon(uuid, text) from public, anon;
grant execute on function public.want_addon(uuid, text) to authenticated;
