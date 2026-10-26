-- H1: money Woriki holds for a store, and paying it out.
--
-- Until a store's own Bachs account is ready (Connect), buyers pay into
-- Woriki's Bachs account. This keeps the ledger of what Woriki owes each
-- store and lets the owner withdraw it to their bank:
--   * each order records whose account it was paid into (null = Woriki's)
--     and any Woriki fee taken from it;
--   * an order's money is ready to withdraw 2 days after it is delivered
--     (time for a buyer to say it never came); refunds never count;
--   * the owner adds a bank account; any change waits 48 hours before a
--     withdrawal and every owner is emailed (a stolen login cannot quietly
--     move the money);
--   * the owner asks for a withdrawal; Woriki sends the bank transfer and
--     records its reference, or declines with a reason. Both are emailed.

alter table public.orders
  add column paid_into text,                                   -- the store's own Bachs account; null = Woriki's account
  add column platform_fee_kobo bigint not null default 0 check (platform_fee_kobo >= 0);

create table public.store_payout_banks (
  merchant_id    uuid primary key references public.merchants (id),
  bank           text not null check (length(trim(bank)) between 2 and 60),
  account_number text not null check (account_number ~ '^[0-9]{10}$'),
  account_name   text not null check (length(trim(account_name)) between 2 and 100),
  changed_at     timestamptz not null default now(),
  changed_by     uuid
);
alter table public.store_payout_banks enable row level security;  -- no policies: through the functions below only

create table public.store_payouts (
  id            bigint generated always as identity primary key,
  merchant_id   uuid not null references public.merchants (id),
  reference     text not null unique,
  amount_kobo   bigint not null check (amount_kobo > 0),
  bank          jsonb not null,                                -- where it was sent: kept as the payment record
  status        text not null default 'requested' check (status in ('requested', 'paid', 'declined', 'cancelled')),
  requested_by  uuid,
  requested_at  timestamptz not null default now(),
  decided_by    uuid,
  decided_at    timestamptz,
  transfer_ref  text check (transfer_ref is null or length(transfer_ref) between 3 and 80),
  note          text check (note is null or length(note) <= 500)
);
create index store_payouts_merchant_idx on public.store_payouts (merchant_id, requested_at desc);
create unique index store_payouts_one_open on public.store_payouts (merchant_id) where status = 'requested';
alter table public.store_payouts enable row level security;     -- no policies: through the functions below only

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed'));

-- The rules, in one place (the dashboard shows them too).
create function public.payout_rules() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('min_kobo', 100000, 'clear_days', 2, 'bank_wait_hours', 48)
$$;

-- Service role: link a Bachs checkout to its order, and say whose account it pays into.
drop function public.attach_checkout(text, text, text);
create function public.attach_checkout(p_order_reference text, p_checkout_id text, p_url text,
                                       p_account text default null, p_fee_kobo bigint default 0)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.orders
     set payment_provider = 'bachs', payment_checkout_id = p_checkout_id, payment_url = p_url,
         paid_into = nullif(p_account, ''), platform_fee_kobo = greatest(coalesce(p_fee_kobo, 0), 0)
   where reference = p_order_reference and status = 'pending_payment';
  if not found then
    raise exception 'order_not_payable' using errcode = 'P0002';
  end if;
end $$;

-- What Woriki holds for a store. Not a permission check: callers check.
create function public.store_balance(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with held as (
    select o.status, o.subtotal_kobo - o.platform_fee_kobo as net,
           coalesce((select max(e.created_at) from public.order_events e where e.order_id = o.id and e.status = 'delivered'), o.updated_at) as delivered_at
      from public.orders o
     where o.merchant_id = p_merchant and o.paid_at is not null and o.paid_into is null
       and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered')
  ), sums as (
    select coalesce(sum(net) filter (where status <> 'delivered'), 0) as on_the_way,
           coalesce(sum(net) filter (where status = 'delivered' and delivered_at > now() - make_interval(days => (public.payout_rules() ->> 'clear_days')::int)), 0) as clearing,
           coalesce(sum(net) filter (where status = 'delivered' and delivered_at <= now() - make_interval(days => (public.payout_rules() ->> 'clear_days')::int)), 0) as cleared
      from held
  ), outs as (
    select coalesce(sum(amount_kobo) filter (where status = 'paid'), 0) as paid,
           coalesce(sum(amount_kobo) filter (where status = 'requested'), 0) as requested
      from public.store_payouts where merchant_id = p_merchant
  )
  select jsonb_build_object(
    'on_the_way_kobo', s.on_the_way, 'clearing_kobo', s.clearing, 'cleared_kobo', s.cleared,
    'paid_out_kobo', o.paid, 'requested_kobo', o.requested,
    'available_kobo', greatest(s.cleared - o.paid - o.requested, 0),
    -- Below zero when an order was refunded after its money was asked for.
    'spare_kobo', s.cleared - o.paid - o.requested,
    -- Still owed once everything delivered clears (negative only if a paid-out order was refunded later).
    'held_kobo', s.clearing + s.cleared - o.paid - o.requested)
  from sums s, outs o
$$;

-- The owner's view.
create function public.payout_overview(p_merchant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.store_payout_banks; v_wait timestamptz;
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select * into b from public.store_payout_banks where merchant_id = p_merchant;
  v_wait := b.changed_at + make_interval(hours => (public.payout_rules() ->> 'bank_wait_hours')::int);
  return public.store_balance(p_merchant) || public.payout_rules() || jsonb_build_object(
    'bank', case when b.merchant_id is null then null else jsonb_build_object(
      'bank', b.bank, 'last4', right(b.account_number, 4), 'account_name', b.account_name, 'changed_at', b.changed_at) end,
    'bank_ready_at', case when v_wait > now() then v_wait end,
    'on_hold', public.store_fraud_hold(p_merchant),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'reference', p.reference, 'amount_kobo', p.amount_kobo, 'status', p.status,
        'requested_at', p.requested_at, 'decided_at', p.decided_at, 'transfer_ref', p.transfer_ref,
        'note', case when p.status = 'declined' then p.note end,
        'bank', (p.bank ->> 'bank') || ' ••••' || right(p.bank ->> 'account_number', 4)) order by p.requested_at desc)
      from (select * from public.store_payouts where merchant_id = p_merchant order by requested_at desc limit 50) p), '[]'::jsonb));
end $$;

-- Every owner hears about money changes on their store.
create function public.email_store_owners(p_merchant uuid, p_kind text, p_key text, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare ow record;
begin
  for ow in select au.email from public.merchant_members mm join auth.users au on au.id = mm.user_id
            where mm.merchant_id = p_merchant and mm.role = 'owner' and au.email is not null loop
    perform public.enqueue_notification(p_kind, p_key || ':' || md5(ow.email), p_merchant, null, null, ow.email, p_data);
  end loop;
end $$;

create function public.set_payout_bank(p_merchant uuid, p_bank text, p_account_number text, p_account_name text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_num text := regexp_replace(coalesce(p_account_number, ''), '[^0-9]', '', 'g');
        v_bank text := trim(coalesce(p_bank, '')); v_name text := regexp_replace(trim(coalesce(p_account_name, '')), '\s+', ' ', 'g');
        old public.store_payout_banks; m public.merchants;
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant;
  if m.deleted_at is not null then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if length(v_num) <> 10 then raise exception 'bad_account_number' using errcode = '22023'; end if;
  if length(v_bank) < 2 or length(v_bank) > 60 then raise exception 'bad_bank' using errcode = '22023'; end if;
  if length(v_name) < 2 or length(v_name) > 100 then raise exception 'bad_account_name' using errcode = '22023'; end if;
  if exists (select 1 from public.store_payouts where merchant_id = p_merchant and status = 'requested') then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
  select * into old from public.store_payout_banks where merchant_id = p_merchant;
  if old.merchant_id is not null and old.bank = v_bank and old.account_number = v_num and old.account_name = v_name then
    return old.changed_at;
  end if;
  insert into public.store_payout_banks (merchant_id, bank, account_number, account_name, changed_at, changed_by)
  values (p_merchant, v_bank, v_num, v_name, now(), auth.uid())
  on conflict (merchant_id) do update set bank = excluded.bank, account_number = excluded.account_number,
         account_name = excluded.account_name, changed_at = now(), changed_by = auth.uid();
  perform public.email_store_owners(p_merchant, 'payout_bank_changed', 'bank:' || p_merchant || ':' || extract(epoch from now())::bigint,
    jsonb_build_object('store_name', m.name, 'bank', v_bank, 'last4', right(v_num, 4), 'account_name', v_name, 'first', old.merchant_id is null,
                       'ready_at', now() + make_interval(hours => (public.payout_rules() ->> 'bank_wait_hours')::int)));
  return now();
end $$;

create function public.request_payout(p_merchant uuid, p_amount_kobo bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; b public.store_payout_banks; v_bal jsonb; v_ref text; a record;
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant for update;
  if not found or m.deleted_at is not null then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if m.status = 'banned' or public.store_fraud_hold(p_merchant) then raise exception 'payout_on_hold' using errcode = 'P0001'; end if;
  select * into b from public.store_payout_banks where merchant_id = p_merchant;
  if b.merchant_id is null then raise exception 'no_bank' using errcode = 'P0001'; end if;
  if b.changed_at > now() - make_interval(hours => (public.payout_rules() ->> 'bank_wait_hours')::int) then
    raise exception 'bank_waiting' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.store_payouts where merchant_id = p_merchant and status = 'requested') then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
  v_bal := public.store_balance(p_merchant);
  if p_amount_kobo is null or p_amount_kobo % 100 <> 0 or p_amount_kobo < (public.payout_rules() ->> 'min_kobo')::bigint
     or p_amount_kobo > (v_bal ->> 'available_kobo')::bigint then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  v_ref := 'PAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.store_payouts (merchant_id, reference, amount_kobo, bank, requested_by)
  values (p_merchant, v_ref, p_amount_kobo,
          jsonb_build_object('bank', b.bank, 'account_number', b.account_number, 'account_name', b.account_name), auth.uid());
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('payout_requested', 'payout-req:' || v_ref || ':' || a.id, null, null, null, a.email,
      jsonb_build_object('store_name', m.name, 'store_id', m.id, 'reference', v_ref, 'amount_kobo', p_amount_kobo, 'bank', b.bank, 'account_name', b.account_name));
  end loop;
  return v_ref;
end $$;

create function public.cancel_payout(p_merchant uuid, p_id bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  update public.store_payouts set status = 'cancelled', decided_at = now(), decided_by = auth.uid()
   where id = p_id and merchant_id = p_merchant and status = 'requested';
  if not found then raise exception 'not_open' using errcode = 'P0001'; end if;
end $$;

-- Woriki Control: every store Woriki holds money for, and the withdrawals to send.
create function public.admin_payouts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'requests', coalesce((select jsonb_agg(r.j order by r.open desc, r.at desc) from (
      select p.status = 'requested' as open, p.requested_at as at,
             jsonb_build_object('id', p.id, 'reference', p.reference, 'amount_kobo', p.amount_kobo, 'status', p.status, 'bank', p.bank,
               'requested_at', p.requested_at, 'decided_at', p.decided_at, 'transfer_ref', p.transfer_ref, 'note', p.note,
               'store', jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug),
               'spare_kobo', case when p.status = 'requested' then (public.store_balance(m.id) ->> 'spare_kobo')::bigint end,
               'on_hold', p.status = 'requested' and public.store_fraud_hold(m.id)) as j
        from public.store_payouts p join public.merchants m on m.id = p.merchant_id
       order by (p.status = 'requested') desc, p.requested_at desc limit 200) r), '[]'::jsonb),
    'stores', coalesce((select jsonb_agg(q.s order by (q.s ->> 'held_kobo')::bigint desc) from (
      select jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug) || public.store_balance(m.id)
             || jsonb_build_object('has_bank', exists (select 1 from public.store_payout_banks b where b.merchant_id = m.id)) as s
        from public.merchants m
       where exists (select 1 from public.orders o where o.merchant_id = m.id and o.paid_at is not null and o.paid_into is null)) q
     where (q.s ->> 'held_kobo')::bigint <> 0 or (q.s ->> 'on_the_way_kobo')::bigint > 0), '[]'::jsonb));
end $$;

create function public.admin_set_payout(p_id bigint, p_status text, p_transfer_ref text default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p public.store_payouts; m public.merchants;
        v_ref text := nullif(trim(coalesce(p_transfer_ref, '')), ''); v_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
begin
  perform public.admin_guard();
  select * into p from public.store_payouts where id = p_id for update;
  if not found or p.status <> 'requested' then raise exception 'not_open' using errcode = 'P0001'; end if;
  if p_status = 'paid' and (v_ref is null or length(v_ref) < 3 or length(v_ref) > 80) then raise exception 'transfer_ref_required' using errcode = '22023'; end if;
  if p_status = 'declined' and (v_note is null or length(v_note) < 3) then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_status not in ('paid', 'declined') then raise exception 'bad_status' using errcode = '22023'; end if;
  select * into m from public.merchants where id = p.merchant_id;
  update public.store_payouts set status = p_status, decided_at = now(), decided_by = auth.uid(),
         transfer_ref = case when p_status = 'paid' then v_ref end, note = v_note
   where id = p_id;
  perform public.email_store_owners(p.merchant_id, case when p_status = 'paid' then 'payout_sent' else 'payout_declined' end, 'payout:' || p.reference,
    jsonb_build_object('store_name', m.name, 'reference', p.reference, 'amount_kobo', p.amount_kobo, 'bank', p.bank ->> 'bank',
                       'last4', right(p.bank ->> 'account_number', 4), 'transfer_ref', v_ref, 'note', case when p_status = 'declined' then v_note end));
  perform public.notify_store(p.merchant_id,
    case when p_status = 'paid' then 'Money sent to your bank' else 'Withdrawal declined' end,
    case when p_status = 'paid' then '₦' || to_char(p.amount_kobo / 100, 'FM999,999,999,990') || ' was sent to ' || (p.bank ->> 'bank') || ' ••••' || right(p.bank ->> 'account_number', 4) || '. Transfer reference ' || v_ref || '.'
         else 'Woriki did not send ' || p.reference || ': ' || v_note end,
    case when p_status = 'paid' then 'success' else 'warning' end, '/app/payouts', 'Verify & get paid');
  return public.admin_log('payout.' || p_status, 'store', p.merchant_id::text,
    m.name || ': ' || p.reference || ' ₦' || to_char(p.amount_kobo / 100, 'FM999,999,999,990') || case when p_status = 'paid' then ' sent (' || v_ref || ')' else ' declined' end,
    jsonb_build_object('status', 'requested'), jsonb_build_object('status', p_status, 'transfer_ref', v_ref), v_note, false);
end $$;

-- Woriki Control: a store's full bank details, to send the transfer.
create function public.admin_payout_bank(p_merchant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return (select jsonb_build_object('bank', b.bank, 'account_number', b.account_number, 'account_name', b.account_name, 'changed_at', b.changed_at)
            from public.store_payout_banks b where b.merchant_id = p_merchant);
end $$;

-- A store cannot be deleted while Woriki still holds its money.
create or replace function public.store_open_obligations(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open_orders', (select count(*) from public.orders o where o.merchant_id = p_merchant and o.status in ('paid', 'packaged', 'dispatched', 'arrived')),
    'refunds_due', (select count(*) from public.orders o where o.merchant_id = p_merchant and o.status = 'refund_due'),
    'held_kobo', greatest(((public.store_balance(p_merchant) ->> 'held_kobo')::bigint), 0))
$$;

-- The owner deletes their store: not while Woriki still holds its money.
create or replace function public.request_store_deletion(p_merchant uuid, p_confirm text, p_reason text, p_note text default null) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_ob jsonb;
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select name into v_name from public.merchants where id = p_merchant;
  if lower(trim(coalesce(p_confirm, ''))) <> lower(trim(v_name)) then raise exception 'confirm_mismatch' using errcode = '22023'; end if;
  if p_reason not in ('not_selling', 'too_expensive', 'missing_features', 'hard_to_use', 'switching', 'other') then raise exception 'bad_reason' using errcode = '22023'; end if;
  v_ob := public.store_open_obligations(p_merchant);
  if (v_ob ->> 'open_orders')::int > 0 or (v_ob ->> 'refunds_due')::int > 0 then raise exception 'open_orders' using errcode = 'P0001'; end if;
  if (v_ob ->> 'held_kobo')::bigint > 0 then raise exception 'money_held' using errcode = 'P0001'; end if;
  return public.schedule_store_deletion(p_merchant, auth.uid(), p_reason, p_note);
end $$;

-- Erasing a store also drops its bank details (the payout records keep where money went).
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

-- The daily digest counts withdrawals waiting.
create or replace function public.enqueue_admin_digest() returns int
language plpgsql security definer set search_path = '' as $$
declare v_data jsonb; a record; v_n int := 0; v_day text := to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD');
begin
  v_data := jsonb_build_object(
    'day', v_day,
    'pending', (select count(*) from public.merchants where approval = 'pending' and status <> 'banned'),
    'pending_finished', (select count(*) from public.merchants m where m.approval = 'pending' and m.status <> 'banned' and public.store_finished(m.id)),
    'oldest_waiting_hours', (select floor(extract(epoch from now() - min(m.created_at)) / 3600)::int from public.merchants m
                              where m.approval = 'pending' and m.status <> 'banned' and public.store_finished(m.id)),
    'new_stores', (select count(*) from public.merchants where created_at > now() - interval '1 day'),
    'paid_orders', (select count(*) from public.orders where paid_at > now() - interval '1 day'),
    'paid_kobo', (select coalesce(sum(subtotal_kobo), 0) from public.orders where paid_at > now() - interval '1 day'),
    'new_accounts', (select count(*) from auth.users where created_at > now() - interval '1 day'),
    'on_hold', (select count(*) from public.merchants where status = 'suspended'),
    'open_reports', (select count(*) from public.reports where status in ('open', 'reviewing')),
    'new_reports', (select count(*) from public.reports where created_at > now() - interval '1 day'),
    'payouts_waiting', (select count(*) from public.store_payouts where status = 'requested'),
    'payouts_waiting_kobo', (select coalesce(sum(amount_kobo), 0) from public.store_payouts where status = 'requested'));
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('admin_digest', 'digest:' || v_day || ':' || a.id, null, null, null, a.email, v_data);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.payout_rules(), public.attach_checkout(text, text, text, text, bigint), public.store_balance(uuid),
  public.payout_overview(uuid), public.email_store_owners(uuid, text, text, jsonb), public.set_payout_bank(uuid, text, text, text),
  public.request_payout(uuid, bigint), public.cancel_payout(uuid, bigint), public.admin_payouts(), public.admin_set_payout(bigint, text, text, text),
  public.admin_payout_bank(uuid)
  from public, anon, authenticated;
grant execute on function public.attach_checkout(text, text, text, text, bigint) to service_role;
grant execute on function public.payout_rules(), public.payout_overview(uuid), public.set_payout_bank(uuid, text, text, text),
  public.request_payout(uuid, bigint), public.cancel_payout(uuid, bigint), public.admin_payouts(), public.admin_set_payout(bigint, text, text, text),
  public.admin_payout_bank(uuid) to authenticated;

select 'migration 42 ok' as done;
