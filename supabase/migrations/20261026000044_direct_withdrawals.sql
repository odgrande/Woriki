-- H1 for verified stores: withdraw from the store's own Bachs balance.
--
-- A store paid directly holds its money in its own Bachs account, which
-- needs a bank account (a Bachs "payout destination") before it can leave.
-- The same rules as Woriki-held money apply: a business account in the
-- store's name, named by the bank, approved by Woriki, 48 hours, and a code
-- emailed to the owner for every withdrawal. The payout-bank and
-- connect-payouts functions register the account with Bachs and send it.

alter table public.store_payouts
  add column via text not null default 'woriki' check (via in ('woriki', 'bachs')),
  add column bachs_payout_id text unique,
  add column fee_kobo bigint check (fee_kobo >= 0);
alter table public.store_payouts drop constraint store_payouts_status_check;
alter table public.store_payouts add constraint store_payouts_status_check
  check (status in ('requested', 'processing', 'paid', 'declined', 'cancelled', 'failed'));
-- One withdrawal in flight per store, whichever way it goes.
drop index public.store_payouts_one_open;
create unique index store_payouts_one_open on public.store_payouts (merchant_id) where status in ('requested', 'processing');

alter table public.store_payout_banks
  add column bachs_destination_id text,
  add column bachs_account_number text;   -- the number that destination was made for

-- Woriki-held money only counts Woriki's own payouts.
create or replace function public.store_balance(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with held as (
    select o.status, o.subtotal_kobo - o.platform_fee_kobo - public.order_fee_kobo(o) as net, public.order_fee_kobo(o) as fee,
           o.processing_fee_kobo is null as estimated,
           coalesce((select max(e.created_at) from public.order_events e where e.order_id = o.id and e.status = 'delivered'), o.updated_at) as delivered_at
      from public.orders o
     where o.merchant_id = p_merchant and o.paid_at is not null and o.paid_into is null
       and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered')
  ), sums as (
    select coalesce(sum(net) filter (where status <> 'delivered'), 0) as on_the_way,
           coalesce(sum(net) filter (where status = 'delivered' and delivered_at > now() - make_interval(days => (public.payout_rules() ->> 'clear_days')::int)), 0) as clearing,
           coalesce(sum(net) filter (where status = 'delivered' and delivered_at <= now() - make_interval(days => (public.payout_rules() ->> 'clear_days')::int)), 0) as cleared,
           coalesce(sum(fee), 0) as fees, coalesce(sum(fee) filter (where estimated), 0) as fees_estimated
      from held
  ), outs as (
    select coalesce(sum(amount_kobo) filter (where status = 'paid'), 0) as paid,
           coalesce(sum(amount_kobo) filter (where status = 'requested'), 0) as requested
      from public.store_payouts where merchant_id = p_merchant and via = 'woriki'
  )
  select jsonb_build_object(
    'on_the_way_kobo', s.on_the_way, 'clearing_kobo', s.clearing, 'cleared_kobo', s.cleared,
    'paid_out_kobo', o.paid, 'requested_kobo', o.requested,
    'fees_kobo', s.fees, 'fees_estimated_kobo', s.fees_estimated,
    'available_kobo', greatest(s.cleared - o.paid - o.requested, 0),
    -- Below zero when an order was refunded after its money was asked for.
    'spare_kobo', s.cleared - o.paid - o.requested,
    -- Still owed once everything delivered clears (negative only if a paid-out order was refunded later).
    'held_kobo', s.clearing + s.cleared - o.paid - o.requested)
  from sums s, outs o
$$;

-- What a withdrawal to this store's bank must pass, either way it goes. Raises the reason.
create function public.payout_bank_ready(p_merchant uuid) returns public.store_payout_banks
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; b public.store_payout_banks;
begin
  select * into m from public.merchants where id = p_merchant for update;
  if not found or m.deleted_at is not null then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if m.status <> 'active' or public.store_fraud_hold(p_merchant) then raise exception 'payout_on_hold' using errcode = 'P0001'; end if;
  select * into b from public.store_payout_banks where merchant_id = p_merchant;
  if b.merchant_id is null then raise exception 'no_bank' using errcode = 'P0001'; end if;
  if b.status <> 'approved' then raise exception 'bank_not_approved' using errcode = 'P0001'; end if;
  if b.changed_at > now() - make_interval(hours => (public.payout_rules() ->> 'bank_wait_hours')::int) then
    raise exception 'bank_waiting' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.store_payouts where merchant_id = p_merchant and status in ('requested', 'processing')) then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
  return b;
end $$;

-- Woriki-held withdrawals: the bank checks, then the amount against what Woriki holds.
create or replace function public.payout_check(p_merchant uuid, p_amount_kobo bigint) returns public.store_payout_banks
language plpgsql security definer set search_path = '' as $$
declare b public.store_payout_banks; v_bal jsonb;
begin
  b := public.payout_bank_ready(p_merchant);
  v_bal := public.store_balance(p_merchant);
  if p_amount_kobo is null or p_amount_kobo % 100 <> 0 or p_amount_kobo < (public.payout_rules() ->> 'min_kobo')::bigint
     or p_amount_kobo > (v_bal ->> 'available_kobo')::bigint then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  return b;
end $$;

-- Service role: the Bachs destination made for this store's approved account.
create function public.set_bachs_destination(p_merchant uuid, p_destination text, p_account_number text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.store_payout_banks set bachs_destination_id = p_destination, bachs_account_number = p_account_number where merchant_id = p_merchant;
end $$;

-- Service role (connect-payouts), step 1 for a verified store: checks, then a code to the owner.
-- The function has already checked the amount (plus Bachs's fee) against the Bachs balance.
create function public.direct_withdraw_begin(p_user uuid, p_merchant uuid, p_amount_kobo bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.store_payout_banks; m public.merchants;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.payout_owner(p_user, p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant;
  if m.bachs_account_id is null or not coalesce(public.payments_ready(m.payments), false) then raise exception 'not_direct' using errcode = 'P0001'; end if;
  b := public.payout_bank_ready(p_merchant);
  if p_amount_kobo is null or p_amount_kobo % 100 <> 0 or p_amount_kobo < (public.payout_rules() ->> 'min_kobo')::bigint then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  return public.new_payout_code(p_merchant, p_user, 'withdraw', jsonb_build_object('amount_kobo', p_amount_kobo, 'via', 'bachs'),
    jsonb_build_object('store_name', m.name, 'amount_kobo', p_amount_kobo, 'bank', b.bank, 'last4', right(b.account_number, 4), 'account_name', b.account_name));
end $$;

-- Service role, step 2: the right code records the withdrawal; the function then sends it through Bachs.
create function public.direct_withdraw_confirm(p_user uuid, p_merchant uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_amount bigint; b public.store_payout_banks; v_ref text; v_id bigint;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.payout_owner(p_user, p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  r := public.use_payout_code(p_merchant, p_user, 'withdraw', p_code);
  if not (r ->> 'ok')::boolean then return r; end if;
  if coalesce(r -> 'payload' ->> 'via', '') <> 'bachs' then return jsonb_build_object('ok', false, 'why', 'no_code'); end if;
  v_amount := (r -> 'payload' ->> 'amount_kobo')::bigint;
  b := public.payout_bank_ready(p_merchant);
  if b.bachs_destination_id is null or b.bachs_account_number is distinct from b.account_number then
    raise exception 'destination_missing' using errcode = 'P0001';
  end if;
  v_ref := 'PAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.store_payouts (merchant_id, reference, amount_kobo, bank, requested_by, via, status)
  values (p_merchant, v_ref, v_amount,
          jsonb_build_object('bank', b.bank, 'bank_code', b.bank_code, 'account_number', b.account_number, 'account_name', b.account_name), p_user, 'bachs', 'requested')
  returning id into v_id;
  return jsonb_build_object('ok', true, 'id', v_id, 'reference', v_ref, 'amount_kobo', v_amount, 'destination', b.bachs_destination_id);
end $$;

-- Service role: what Bachs says happened to a withdrawal. Owners hear when it lands or fails.
create function public.direct_payout_update(p_reference text, p_status text, p_bachs_id text default null, p_fee_kobo bigint default null, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.store_payouts; m public.merchants;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_status not in ('processing', 'paid', 'failed') then raise exception 'bad_status' using errcode = '22023'; end if;
  select * into p from public.store_payouts where reference = p_reference and via = 'bachs' for update;
  if not found or p.status in ('paid', 'failed', 'cancelled', 'declined') then return; end if;
  update public.store_payouts set status = p_status, bachs_payout_id = coalesce(p_bachs_id, bachs_payout_id), fee_kobo = coalesce(p_fee_kobo, fee_kobo),
         decided_at = case when p_status in ('paid', 'failed') then now() else decided_at end,
         transfer_ref = case when p_status = 'paid' then coalesce(p_bachs_id, bachs_payout_id) else transfer_ref end,
         note = coalesce(left(p_note, 500), note)
   where id = p.id;
  if p_status in ('paid', 'failed') then
    select * into m from public.merchants where id = p.merchant_id;
    perform public.email_store_owners(p.merchant_id, case when p_status = 'paid' then 'payout_sent' else 'payout_declined' end, 'payout:' || p.reference,
      jsonb_build_object('store_name', m.name, 'reference', p.reference, 'amount_kobo', p.amount_kobo, 'bank', p.bank ->> 'bank',
                         'last4', right(p.bank ->> 'account_number', 4), 'transfer_ref', coalesce(p_bachs_id, p.bachs_payout_id),
                         'note', case when p_status = 'failed' then coalesce(p_note, 'The bank transfer did not go through. The money is back in your balance.') end));
  end if;
end $$;

-- The owner's view gains the Bachs-side details the functions need.
create or replace function public.payout_overview(p_merchant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare b public.store_payout_banks; v_wait timestamptz;
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select * into b from public.store_payout_banks where merchant_id = p_merchant;
  v_wait := b.changed_at + make_interval(hours => (public.payout_rules() ->> 'bank_wait_hours')::int);
  return public.store_balance(p_merchant) || public.payout_rules() || jsonb_build_object(
    'store_name', (select name from public.merchants where id = p_merchant),
    'bank', case when b.merchant_id is null then null else jsonb_build_object(
      'bank', b.bank, 'last4', right(b.account_number, 4), 'account_name', b.account_name, 'changed_at', b.changed_at,
      'status', b.status, 'review_note', b.review_note, 'match', b.match, 'business_name', b.business_name,
      'with_bachs', b.bachs_destination_id is not null and b.bachs_account_number = b.account_number) end,
    'direct', (select m.bachs_account_id is not null and public.payments_ready(m.payments) from public.merchants m where m.id = p_merchant),
    'bank_ready_at', case when v_wait > now() then v_wait end,
    'on_hold', public.store_fraud_hold(p_merchant) or exists (select 1 from public.merchants where id = p_merchant and status <> 'active'),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'reference', p.reference, 'amount_kobo', p.amount_kobo, 'status', p.status, 'via', p.via, 'fee_kobo', p.fee_kobo,
        'requested_at', p.requested_at, 'decided_at', p.decided_at, 'transfer_ref', p.transfer_ref,
        'note', case when p.status = 'declined' then p.note end,
        'bank', (p.bank ->> 'bank') || ' ••••' || right(p.bank ->> 'account_number', 4)) order by p.requested_at desc)
      from (select * from public.store_payouts where merchant_id = p_merchant order by requested_at desc limit 50) p), '[]'::jsonb));
end $$;

-- Woriki Control lists Bachs withdrawals too (they need no action from Woriki).
create or replace function public.admin_payouts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'banks', coalesce((select jsonb_agg(x.j order by x.at) from (
      select b.changed_at as at, jsonb_build_object(
          'store', jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug, 'created_at', m.created_at, 'status', m.status),
          'owners', (select coalesce(jsonb_agg(u.email order by u.email), '[]'::jsonb) from public.merchant_members mm join auth.users u on u.id = mm.user_id
                      where mm.merchant_id = m.id and mm.role = 'owner'),
          'bank', b.bank, 'bank_code', b.bank_code, 'account_number', b.account_number, 'account_name', b.account_name,
          'match', b.match, 'business_name', b.business_name, 'business_number', b.business_number, 'changed_at', b.changed_at,
          'looks_personal', public.payout_name_looks_personal(b.account_name),
          'renamed', exists (select 1 from public.store_payout_bank_history h where h.merchant_id = m.id and h.event = 'store_renamed' and h.created_at >= b.changed_at),
          'changes_30_days', (select count(*) from public.store_payout_bank_history h where h.merchant_id = m.id and h.event = 'saved' and h.created_at > now() - interval '30 days'),
          'other_stores', (select coalesce(jsonb_agg(o.name), '[]'::jsonb) from public.store_payout_banks ob join public.merchants o on o.id = ob.merchant_id
                            where ob.account_number = b.account_number and ob.merchant_id <> m.id),
          'fraud_hold', public.store_fraud_hold(m.id)) as j
        from public.store_payout_banks b join public.merchants m on m.id = b.merchant_id
       where b.status = 'pending') x), '[]'::jsonb),
    'requests', coalesce((select jsonb_agg(r.j order by r.open desc, r.at desc) from (
      select (p.status = 'requested' and p.via = 'woriki') as open, p.requested_at as at,
             jsonb_build_object('id', p.id, 'reference', p.reference, 'amount_kobo', p.amount_kobo, 'status', p.status, 'bank', p.bank, 'via', p.via,
               'requested_at', p.requested_at, 'decided_at', p.decided_at, 'transfer_ref', p.transfer_ref, 'note', p.note,
               'store', jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug),
               'spare_kobo', case when p.status = 'requested' then (public.store_balance(m.id) ->> 'spare_kobo')::bigint end,
               'bank_now', case when p.status = 'requested' then (select jsonb_build_object('status', b.status, 'same', b.account_number = p.bank ->> 'account_number')
                                                                   from public.store_payout_banks b where b.merchant_id = m.id) end,
               'on_hold', p.status = 'requested' and (public.store_fraud_hold(m.id) or m.status <> 'active')) as j
        from public.store_payouts p join public.merchants m on m.id = p.merchant_id
       order by (p.status = 'requested' and p.via = 'woriki') desc, p.requested_at desc limit 200) r), '[]'::jsonb),
    'stores', coalesce((select jsonb_agg(q.s order by (q.s ->> 'held_kobo')::bigint desc) from (
      select jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug) || public.store_balance(m.id)
             || jsonb_build_object('bank_status', (select b.status from public.store_payout_banks b where b.merchant_id = m.id)) as s
        from public.merchants m
       where exists (select 1 from public.orders o where o.merchant_id = m.id and o.paid_at is not null and o.paid_into is null)) q
     where (q.s ->> 'held_kobo')::bigint <> 0 or (q.s ->> 'on_the_way_kobo')::bigint > 0), '[]'::jsonb));
end $$;

-- Bachs sends a verified store's withdrawals itself: Woriki Control only marks its own.
create or replace function public.admin_set_payout(p_id bigint, p_status text, p_transfer_ref text default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p public.store_payouts; m public.merchants; b public.store_payout_banks;
        v_ref text := nullif(trim(coalesce(p_transfer_ref, '')), ''); v_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
begin
  perform public.admin_guard();
  select * into p from public.store_payouts where id = p_id for update;
  if not found or p.status <> 'requested' or p.via <> 'woriki' then raise exception 'not_open' using errcode = 'P0001'; end if;
  if p_status not in ('paid', 'declined') then raise exception 'bad_status' using errcode = '22023'; end if;
  if p_status = 'paid' and (v_ref is null or length(v_ref) < 3 or length(v_ref) > 80) then raise exception 'transfer_ref_required' using errcode = '22023'; end if;
  if p_status = 'declined' and (v_note is null or length(v_note) < 3) then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_status = 'paid' then
    select * into b from public.store_payout_banks where merchant_id = p.merchant_id;
    if b.merchant_id is null or b.status <> 'approved' or b.account_number <> p.bank ->> 'account_number' then
      raise exception 'bank_changed' using errcode = 'P0001';
    end if;
  end if;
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

revoke all on function public.payout_bank_ready(uuid), public.set_bachs_destination(uuid, text, text),
  public.direct_withdraw_begin(uuid, uuid, bigint), public.direct_withdraw_confirm(uuid, uuid, text),
  public.direct_payout_update(text, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.set_bachs_destination(uuid, text, text), public.direct_withdraw_begin(uuid, uuid, bigint),
  public.direct_withdraw_confirm(uuid, uuid, text), public.direct_payout_update(text, text, text, bigint, text) to service_role;

select 'migration 44 ok' as done;
