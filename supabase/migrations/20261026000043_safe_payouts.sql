-- H1, made safe for Nigeria: payouts go only to a business account in the
-- store's own name, checked with the bank and approved by Woriki.
--
--   * The account name comes from the bank (Bachs name enquiry), never typed.
--   * It must carry the store's name, or the business name registered with
--     CAC (with its BN/RC number); personal accounts are refused.
--   * Saving a bank account and every withdrawal need a 6-digit code sent to
--     the owner's email: a stolen login alone moves nothing.
--   * Woriki approves each new bank account before any money goes to it, then
--     48 hours pass; every owner is emailed. Renaming the store sends it back
--     for approval. One account cannot serve stores with different owners.
--     At most 3 bank changes in 30 days.
--   * Suspended, banned and fraud-review stores cannot withdraw.
--   * Bachs's processing fee on each order comes off the store's balance (the
--     real fee from the payment; 2% until it is known).

-- ---------------------------------------------------------------- fees
alter table public.orders add column processing_fee_kobo bigint check (processing_fee_kobo >= 0);

-- Service role (bachs-webhook): the processing fee Bachs took on this order's
-- payment. The store pays its share; Woriki pays the Woriki Delivery share.
create function public.set_order_processing_fee(p_order_reference text, p_fee_kobo bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_fee_kobo is null or p_fee_kobo < 0 then return; end if;
  update public.orders
     set processing_fee_kobo = round(p_fee_kobo::numeric * subtotal_kobo / greatest(subtotal_kobo + delivery_fee_kobo, 1))::bigint
   where reference = p_order_reference and paid_into is null;
end $$;

-- The store's share of the fee, or 2% (the highest NGN rate) until Bachs tells us.
create function public.order_fee_kobo(o public.orders) returns bigint language sql immutable set search_path = '' as $$
  select coalesce(o.processing_fee_kobo, (o.subtotal_kobo * 200 + 9999) / 10000)
$$;

-- ---------------------------------------------------------------- names
-- Words that say what kind of business it is, not whose.
create function public.payout_business_words() returns text[] language sql immutable set search_path = '' as $$
  select array['LTD','LIMITED','ENT','ENTS','ENTERPRISE','ENTERPRISES','VENTURE','VENTURES','NIG','NIGERIA','NIGERIAN','GLOBAL',
               'SERVICE','SERVICES','CO','COMPANY','INT','INTL','INTERNATIONAL','RESOURCE','RESOURCES','CONCEPT','CONCEPTS',
               'STORE','STORES','SHOP','SHOPS','PLC','INC','LLC','LLP','INVESTMENT','INVESTMENTS','TRADING','MERCHANT','MERCHANTS',
               'INDUSTRY','INDUSTRIES','HOLDING','HOLDINGS','GROUP','BUSINESS','BIZ','HUB','MART','COLLECTION','COLLECTIONS',
               'SUPPLY','SUPPLIES','EMPORIUM','BOUTIQUE','WORLD','AND','THE','OF']
$$;

-- "Ada-Beads Enterprises Ltd." -> {ADA, BEADS}
create function public.payout_name_words(p text) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct w order by w), '{}')
    from regexp_split_to_table(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]+', ' ', 'g')), ' ') w
   where w <> '' and not (w = any (public.payout_business_words()))
$$;

-- "Ada-Beads Enterprises" -> ADABEADS (for names written joined up)
create function public.payout_name_compact(p text) returns text language sql immutable set search_path = '' as $$
  select coalesce(string_agg(w, '' order by n), '')
    from regexp_split_to_table(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]+', ' ', 'g')), ' ') with ordinality t(w, n)
   where w <> '' and not (w = any (public.payout_business_words()))
$$;

-- Does the bank's account name carry this name? Same name words, ignoring
-- Ltd, Enterprises, Nigeria and the like, and spacing.
create function public.payout_name_same(p_account text, p_name text) returns boolean language sql immutable set search_path = '' as $$
  select cardinality(public.payout_name_words(p_name)) > 0
     and (public.payout_name_words(p_account) = public.payout_name_words(p_name)
          or public.payout_name_compact(p_account) = public.payout_name_compact(p_name))
$$;

-- 'store', 'business' or null.
create function public.payout_name_match(p_account text, p_store text, p_business text) returns text language sql immutable set search_path = '' as $$
  select case when public.payout_name_same(p_account, p_store) then 'store'
              when nullif(trim(coalesce(p_business, '')), '') is not null and public.payout_name_same(p_account, p_business) then 'business' end
$$;

-- A name with no business word in it ("CHIDI OKAFOR") is probably a person's account.
create function public.payout_name_looks_personal(p text) returns boolean language sql immutable set search_path = '' as $$
  select not exists (select 1 from regexp_split_to_table(upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]+', ' ', 'g')), ' ') w
                      where w = any (public.payout_business_words()) and w not in ('AND', 'THE', 'OF'))
$$;

-- ---------------------------------------------------------------- tables
alter table public.store_payout_banks
  add column bank_code text check (bank_code is null or bank_code ~ '^[0-9A-Za-z]{2,12}$'),
  add column match text not null default 'store' check (match in ('store', 'business')),
  add column business_name text check (business_name is null or length(business_name) between 2 and 120),
  add column business_number text check (business_number is null or business_number ~ '^(BN|RC|IT|LP|LLP)?[0-9]{4,9}$'),
  add column status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  add column reviewed_by uuid,
  add column reviewed_at timestamptz,
  add column review_note text check (review_note is null or length(review_note) <= 500),
  add column approved_store_name text;
-- Nothing was saved the old way (no store could reach it), but be sure.
delete from public.store_payout_banks where bank_code is null;
alter table public.store_payout_banks alter column bank_code set not null;
create index store_payout_banks_number_idx on public.store_payout_banks (account_number);

-- Every version of every store's bank details, for fraud reviews.
create table public.store_payout_bank_history (
  id             bigint generated always as identity primary key,
  merchant_id    uuid not null references public.merchants (id),
  event          text not null check (event in ('saved', 'approved', 'rejected', 'store_renamed')),
  bank           text, bank_code text, account_number text, account_name text,
  business_name  text, business_number text, note text,
  by_user        uuid,
  created_at     timestamptz not null default now()
);
create index store_payout_bank_history_idx on public.store_payout_bank_history (merchant_id, created_at desc);
alter table public.store_payout_bank_history enable row level security;  -- no policies

-- One-time codes emailed to an owner. Only a hash is kept.
create table public.payout_codes (
  id          bigint generated always as identity primary key,
  merchant_id uuid not null references public.merchants (id),
  user_id     uuid not null,
  purpose     text not null check (purpose in ('bank', 'withdraw')),
  payload     jsonb not null,
  code_hash   text not null,
  attempts    int not null default 0,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create index payout_codes_idx on public.payout_codes (merchant_id, user_id, purpose, created_at desc);
alter table public.payout_codes enable row level security;  -- no policies

-- Bank name lookups, to keep within the bank network's limits and stop fishing.
create table public.payout_lookups (
  id          bigint generated always as identity primary key,
  merchant_id uuid not null,
  user_id     uuid not null,
  at          timestamptz not null default now()
);
create index payout_lookups_idx on public.payout_lookups (merchant_id, at desc);
alter table public.payout_lookups enable row level security;  -- no policies

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed'));

create or replace function public.payout_rules() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('min_kobo', 100000, 'clear_days', 2, 'bank_wait_hours', 48, 'code_minutes', 10, 'bank_changes_per_30_days', 3,
                            'estimated_fee_bps', 200)
$$;

-- ---------------------------------------------------------------- balance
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
      from public.store_payouts where merchant_id = p_merchant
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

-- ---------------------------------------------------------------- codes
-- An owner of this store, not blocked, store not banned or deleted. For calls made for a user by the service role.
create function public.payout_owner(p_user uuid, p_merchant uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_user is not null
     and exists (select 1 from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id
                  where mm.merchant_id = p_merchant and mm.user_id = p_user and mm.role = 'owner'
                    and m.status <> 'banned' and m.deleted_at is null)
     and not exists (select 1 from public.user_flags f where f.user_id = p_user and f.status <> 'active' and (f.until is null or f.until > now()))
$$;

create function public.mask_email(p text) returns text language sql immutable set search_path = '' as $$
  select left(split_part(p, '@', 1), 2) || '•••@' || split_part(p, '@', 2)
$$;

-- Emails a fresh 6-digit code to this owner; earlier codes for the same thing stop working.
create function public.new_payout_code(p_merchant uuid, p_user uuid, p_purpose text, p_payload jsonb, p_mail jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_email text; v_id bigint; v_exp timestamptz := now() + make_interval(mins => (public.payout_rules() ->> 'code_minutes')::int);
begin
  select email into v_email from auth.users where id = p_user;
  if v_email is null then raise exception 'no_email' using errcode = 'P0001'; end if;
  if (select count(*) from public.payout_codes where user_id = p_user and created_at > now() - interval '1 hour') >= 6 then
    raise exception 'too_many_codes' using errcode = 'P0001';
  end if;
  update public.payout_codes set used_at = now()
   where merchant_id = p_merchant and user_id = p_user and purpose = p_purpose and used_at is null;
  -- gen_random_uuid is cryptographically random; 32 bits of it make the code.
  v_code := lpad(((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::bigint) % 1000000)::text, 6, '0');
  insert into public.payout_codes (merchant_id, user_id, purpose, payload, code_hash, expires_at)
  values (p_merchant, p_user, p_purpose, p_payload, 'pending', v_exp) returning id into v_id;
  update public.payout_codes set code_hash = encode(sha256(convert_to(v_id || ':' || v_code, 'UTF8')), 'hex') where id = v_id;
  -- No merchant_id on the email: nobody but the owner and the sender sees the code.
  perform public.enqueue_notification('payout_code', 'payout-code:' || v_id, null, null, null, v_email,
    p_mail || jsonb_build_object('code', v_code, 'purpose', p_purpose, 'minutes', (public.payout_rules() ->> 'code_minutes')::int));
  return jsonb_build_object('sent_to', public.mask_email(v_email), 'expires_at', v_exp);
end $$;

-- {ok, payload} for the right code; {ok: false, why, left} otherwise. Never raises, so a wrong try still counts.
create function public.use_payout_code(p_merchant uuid, p_user uuid, p_purpose text, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare c public.payout_codes;
begin
  select * into c from public.payout_codes
   where merchant_id = p_merchant and user_id = p_user and purpose = p_purpose and used_at is null
   order by created_at desc limit 1 for update;
  if not found then return jsonb_build_object('ok', false, 'why', 'no_code'); end if;
  if c.expires_at < now() then return jsonb_build_object('ok', false, 'why', 'code_expired'); end if;
  if c.attempts >= 5 then return jsonb_build_object('ok', false, 'why', 'code_locked'); end if;
  update public.payout_codes set attempts = attempts + 1 where id = c.id;
  if encode(sha256(convert_to(c.id || ':' || regexp_replace(coalesce(p_code, ''), '\s', '', 'g'), 'UTF8')), 'hex') <> c.code_hash then
    return jsonb_build_object('ok', false, 'why', case when c.attempts + 1 >= 5 then 'code_locked' else 'bad_code' end, 'left', greatest(4 - c.attempts, 0));
  end if;
  update public.payout_codes set used_at = now() where id = c.id;
  return jsonb_build_object('ok', true, 'payload', c.payload);
end $$;

-- ---------------------------------------------------------------- bank account
-- Service role (payout-bank function): count a name lookup; false once the store has done 15 in an hour.
create function public.payout_lookup_allowed(p_user uuid, p_merchant uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.payout_owner(p_user, p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  if (select count(*) from public.payout_lookups where merchant_id = p_merchant and at > now() - interval '1 hour') >= 15 then return false; end if;
  insert into public.payout_lookups (merchant_id, user_id) values (p_merchant, p_user);
  return true;
end $$;

-- Service role: does the name the bank gave fit this store?
create function public.payout_name_check(p_merchant uuid, p_account_name text, p_business_name text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('match', public.payout_name_match(p_account_name, m.name, p_business_name), 'store_name', m.name,
                            'looks_personal', public.payout_name_looks_personal(p_account_name))
    from public.merchants m where m.id = p_merchant and public.is_service_role()
$$;

-- Service role, after the bank confirmed the name: check it all, then email the owner a code.
create function public.payout_bank_begin(p_user uuid, p_merchant uuid, p_bank text, p_bank_code text, p_account_number text,
                                         p_account_name text, p_business_name text default null, p_business_number text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; v_match text; v_bn text := nullif(trim(coalesce(p_business_name, '')), '');
        v_no text := nullif(upper(regexp_replace(coalesce(p_business_number, ''), '[^A-Za-z0-9]', '', 'g')), '');
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not public.payout_owner(p_user, p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant;
  if p_account_number !~ '^[0-9]{10}$' then raise exception 'bad_account_number' using errcode = '22023'; end if;
  if length(trim(coalesce(p_bank, ''))) < 2 or coalesce(p_bank_code, '') !~ '^[0-9A-Za-z]{2,12}$' then raise exception 'bad_bank' using errcode = '22023'; end if;
  if length(trim(coalesce(p_account_name, ''))) < 2 then raise exception 'bank_name_unknown' using errcode = 'P0001'; end if;
  if v_no is not null and v_no !~ '^(BN|RC|IT|LP|LLP)?[0-9]{4,9}$' then raise exception 'bad_business_number' using errcode = '22023'; end if;
  if v_bn is not null and v_no is null then raise exception 'business_number_required' using errcode = '22023'; end if;
  v_match := public.payout_name_match(p_account_name, m.name, v_bn);
  if v_match is null then raise exception 'name_mismatch' using errcode = 'P0001'; end if;
  -- A name with no business word in it may be a person's own account: the CAC number shows it is a registered business.
  if public.payout_name_looks_personal(p_account_name) and v_no is null then raise exception 'cac_required' using errcode = 'P0001'; end if;
  -- One account, one owner: a number already on a store none of this store's owners own is refused.
  if exists (select 1 from public.store_payout_banks b where b.account_number = p_account_number and b.merchant_id <> p_merchant
              and not exists (select 1 from public.merchant_members x join public.merchant_members y on y.user_id = x.user_id
                               where x.merchant_id = b.merchant_id and x.role = 'owner' and y.merchant_id = p_merchant and y.role = 'owner')) then
    raise exception 'bank_in_use' using errcode = 'P0001';
  end if;
  if (select count(*) from public.store_payout_bank_history where merchant_id = p_merchant and event = 'saved' and created_at > now() - interval '30 days')
     >= (public.payout_rules() ->> 'bank_changes_per_30_days')::int then
    raise exception 'too_many_bank_changes' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.store_payouts where merchant_id = p_merchant and status = 'requested') then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
  return public.new_payout_code(p_merchant, p_user, 'bank',
    jsonb_build_object('bank', trim(p_bank), 'bank_code', p_bank_code, 'account_number', p_account_number, 'account_name', trim(p_account_name),
                       'match', v_match, 'business_name', case when v_match = 'business' then v_bn end, 'business_number', v_no),
    jsonb_build_object('store_name', m.name, 'bank', trim(p_bank), 'last4', right(p_account_number, 4), 'account_name', trim(p_account_name)));
end $$;

-- The owner types the emailed code: the bank account is saved and goes to Woriki for approval.
create function public.payout_bank_confirm(p_merchant uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; p jsonb; m public.merchants; a record; v_first boolean;
begin
  if not public.is_owner(p_merchant) or not public.payout_owner(auth.uid(), p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  r := public.use_payout_code(p_merchant, auth.uid(), 'bank', p_code);
  if not (r ->> 'ok')::boolean then return r; end if;
  p := r -> 'payload';
  if exists (select 1 from public.store_payouts where merchant_id = p_merchant and status = 'requested') then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
  select * into m from public.merchants where id = p_merchant;
  v_first := not exists (select 1 from public.store_payout_banks where merchant_id = p_merchant);
  insert into public.store_payout_banks (merchant_id, bank, bank_code, account_number, account_name, match, business_name, business_number,
                                         status, changed_at, changed_by, reviewed_by, reviewed_at, review_note, approved_store_name)
  values (p_merchant, p ->> 'bank', p ->> 'bank_code', p ->> 'account_number', p ->> 'account_name', p ->> 'match', p ->> 'business_name', p ->> 'business_number',
          'pending', now(), auth.uid(), null, null, null, null)
  on conflict (merchant_id) do update set bank = excluded.bank, bank_code = excluded.bank_code, account_number = excluded.account_number,
         account_name = excluded.account_name, match = excluded.match, business_name = excluded.business_name, business_number = excluded.business_number,
         status = 'pending', changed_at = now(), changed_by = auth.uid(), reviewed_by = null, reviewed_at = null, review_note = null, approved_store_name = null;
  insert into public.store_payout_bank_history (merchant_id, event, bank, bank_code, account_number, account_name, business_name, business_number, by_user)
  values (p_merchant, 'saved', p ->> 'bank', p ->> 'bank_code', p ->> 'account_number', p ->> 'account_name', p ->> 'business_name', p ->> 'business_number', auth.uid());
  perform public.email_store_owners(p_merchant, 'payout_bank_changed', 'bank:' || p_merchant || ':' || extract(epoch from clock_timestamp())::bigint,
    jsonb_build_object('store_name', m.name, 'bank', p ->> 'bank', 'last4', right(p ->> 'account_number', 4), 'account_name', p ->> 'account_name', 'first', v_first,
                       'ready_at', now() + make_interval(hours => (public.payout_rules() ->> 'bank_wait_hours')::int)));
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('admin_payout_bank', 'admin-bank:' || p_merchant || ':' || a.id || ':' || extract(epoch from clock_timestamp())::bigint, null, null, null, a.email,
      jsonb_build_object('store_name', m.name, 'store_id', m.id, 'bank', p ->> 'bank', 'account_name', p ->> 'account_name', 'match', p ->> 'match',
                         'business_name', p ->> 'business_name', 'business_number', p ->> 'business_number', 'first', v_first));
  end loop;
  return jsonb_build_object('ok', true);
end $$;

-- Woriki Control: approve or reject a store's bank account.
create function public.admin_review_payout_bank(p_merchant uuid, p_decision text, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b public.store_payout_banks; m public.merchants; v_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
begin
  perform public.admin_guard();
  if p_decision not in ('approved', 'rejected') then raise exception 'bad_decision' using errcode = '22023'; end if;
  select * into b from public.store_payout_banks where merchant_id = p_merchant for update;
  if not found or b.status <> 'pending' then raise exception 'not_open' using errcode = 'P0001'; end if;
  if p_decision = 'rejected' and (v_note is null or length(v_note) < 3) then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into m from public.merchants where id = p_merchant;
  update public.store_payout_banks set status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = v_note,
         approved_store_name = case when p_decision = 'approved' then m.name end
   where merchant_id = p_merchant;
  insert into public.store_payout_bank_history (merchant_id, event, bank, bank_code, account_number, account_name, business_name, business_number, note, by_user)
  values (p_merchant, p_decision, b.bank, b.bank_code, b.account_number, b.account_name, b.business_name, b.business_number, v_note, auth.uid());
  perform public.email_store_owners(p_merchant, 'payout_bank_reviewed', 'bank-review:' || p_merchant || ':' || extract(epoch from clock_timestamp())::bigint,
    jsonb_build_object('store_name', m.name, 'bank', b.bank, 'last4', right(b.account_number, 4), 'account_name', b.account_name,
                       'approved', p_decision = 'approved', 'note', v_note,
                       'ready_at', greatest(now(), b.changed_at + make_interval(hours => (public.payout_rules() ->> 'bank_wait_hours')::int))));
  perform public.notify_store(p_merchant,
    case when p_decision = 'approved' then 'Bank account approved' else 'Bank account not approved' end,
    case when p_decision = 'approved' then 'Woriki checked ' || b.account_name || ' (' || b.bank || ' ••••' || right(b.account_number, 4) || '). You can withdraw to it once its 48 hours are up.'
         else 'Woriki did not approve ' || b.account_name || ': ' || v_note end,
    case when p_decision = 'approved' then 'success' else 'warning' end, '/app/payouts', 'Verify & get paid');
  return public.admin_log('payout_bank.' || p_decision, 'store', p_merchant::text,
    m.name || ': bank ' || b.bank || ' ••••' || right(b.account_number, 4) || ' (' || b.account_name || ') ' || p_decision,
    jsonb_build_object('status', 'pending'), jsonb_build_object('status', p_decision), v_note, false);
end $$;

-- A new store name no longer matches an approved account in the old name: Woriki looks again.
create function public.payout_bank_on_rename() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b public.store_payout_banks;
begin
  if new.name is not distinct from old.name or new.deleted_at is not null then return new; end if;
  select * into b from public.store_payout_banks where merchant_id = new.id and status = 'approved' and match = 'store';
  if not found or public.payout_name_same(b.account_name, new.name) then return new; end if;
  update public.store_payout_banks set status = 'pending', reviewed_by = null, reviewed_at = null, review_note = null where merchant_id = new.id;
  insert into public.store_payout_bank_history (merchant_id, event, bank, bank_code, account_number, account_name, note)
  values (new.id, 'store_renamed', b.bank, b.bank_code, b.account_number, b.account_name, old.name || ' → ' || new.name);
  perform public.notify_store(new.id, 'Your bank account needs approval again',
    'The store’s name changed, and ' || b.account_name || ' is in the old name. Woriki checks it again before your next withdrawal.', 'warning', '/app/payouts', 'Verify & get paid');
  return new;
end $$;
create trigger merchants_payout_bank_rename after update of name on public.merchants
  for each row execute function public.payout_bank_on_rename();

-- ---------------------------------------------------------------- withdrawals
-- Everything a withdrawal must pass. Raises the reason.
create function public.payout_check(p_merchant uuid, p_amount_kobo bigint) returns public.store_payout_banks
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; b public.store_payout_banks; v_bal jsonb;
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
  if exists (select 1 from public.store_payouts where merchant_id = p_merchant and status = 'requested') then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
  v_bal := public.store_balance(p_merchant);
  if p_amount_kobo is null or p_amount_kobo % 100 <> 0 or p_amount_kobo < (public.payout_rules() ->> 'min_kobo')::bigint
     or p_amount_kobo > (v_bal ->> 'available_kobo')::bigint then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  return b;
end $$;

drop function public.request_payout(uuid, bigint);
drop function public.set_payout_bank(uuid, text, text, text);

-- Step 1: the owner asks; a code goes to their email.
create function public.payout_withdraw_begin(p_merchant uuid, p_amount_kobo bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare b public.store_payout_banks; m public.merchants;
begin
  if not public.is_owner(p_merchant) or not public.payout_owner(auth.uid(), p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  b := public.payout_check(p_merchant, p_amount_kobo);
  select * into m from public.merchants where id = p_merchant;
  return public.new_payout_code(p_merchant, auth.uid(), 'withdraw', jsonb_build_object('amount_kobo', p_amount_kobo),
    jsonb_build_object('store_name', m.name, 'amount_kobo', p_amount_kobo, 'bank', b.bank, 'last4', right(b.account_number, 4), 'account_name', b.account_name));
end $$;

-- Step 2: the right code sends the request to Woriki.
create function public.payout_withdraw_confirm(p_merchant uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r jsonb; v_amount bigint; b public.store_payout_banks; m public.merchants; v_ref text; a record;
begin
  if not public.is_owner(p_merchant) or not public.payout_owner(auth.uid(), p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  r := public.use_payout_code(p_merchant, auth.uid(), 'withdraw', p_code);
  if not (r ->> 'ok')::boolean then return r; end if;
  v_amount := (r -> 'payload' ->> 'amount_kobo')::bigint;
  b := public.payout_check(p_merchant, v_amount);
  select * into m from public.merchants where id = p_merchant;
  v_ref := 'PAY-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.store_payouts (merchant_id, reference, amount_kobo, bank, requested_by)
  values (p_merchant, v_ref, v_amount,
          jsonb_build_object('bank', b.bank, 'bank_code', b.bank_code, 'account_number', b.account_number, 'account_name', b.account_name), auth.uid());
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('payout_requested', 'payout-req:' || v_ref || ':' || a.id, null, null, null, a.email,
      jsonb_build_object('store_name', m.name, 'store_id', m.id, 'reference', v_ref, 'amount_kobo', v_amount, 'bank', b.bank, 'account_name', b.account_name));
  end loop;
  return jsonb_build_object('ok', true, 'reference', v_ref, 'amount_kobo', v_amount);
end $$;

-- ---------------------------------------------------------------- views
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
      'status', b.status, 'review_note', b.review_note, 'match', b.match, 'business_name', b.business_name) end,
    'bank_ready_at', case when v_wait > now() then v_wait end,
    'on_hold', public.store_fraud_hold(p_merchant) or exists (select 1 from public.merchants where id = p_merchant and status <> 'active'),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object(
        'id', p.id, 'reference', p.reference, 'amount_kobo', p.amount_kobo, 'status', p.status,
        'requested_at', p.requested_at, 'decided_at', p.decided_at, 'transfer_ref', p.transfer_ref,
        'note', case when p.status = 'declined' then p.note end,
        'bank', (p.bank ->> 'bank') || ' ••••' || right(p.bank ->> 'account_number', 4)) order by p.requested_at desc)
      from (select * from public.store_payouts where merchant_id = p_merchant order by requested_at desc limit 50) p), '[]'::jsonb));
end $$;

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
      select p.status = 'requested' as open, p.requested_at as at,
             jsonb_build_object('id', p.id, 'reference', p.reference, 'amount_kobo', p.amount_kobo, 'status', p.status, 'bank', p.bank,
               'requested_at', p.requested_at, 'decided_at', p.decided_at, 'transfer_ref', p.transfer_ref, 'note', p.note,
               'store', jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug),
               'spare_kobo', case when p.status = 'requested' then (public.store_balance(m.id) ->> 'spare_kobo')::bigint end,
               'bank_now', case when p.status = 'requested' then (select jsonb_build_object('status', b.status, 'same', b.account_number = p.bank ->> 'account_number')
                                                                   from public.store_payout_banks b where b.merchant_id = m.id) end,
               'on_hold', p.status = 'requested' and (public.store_fraud_hold(m.id) or m.status <> 'active')) as j
        from public.store_payouts p join public.merchants m on m.id = p.merchant_id
       order by (p.status = 'requested') desc, p.requested_at desc limit 200) r), '[]'::jsonb),
    'stores', coalesce((select jsonb_agg(q.s order by (q.s ->> 'held_kobo')::bigint desc) from (
      select jsonb_build_object('id', m.id, 'name', m.name, 'slug', m.slug) || public.store_balance(m.id)
             || jsonb_build_object('bank_status', (select b.status from public.store_payout_banks b where b.merchant_id = m.id)) as s
        from public.merchants m
       where exists (select 1 from public.orders o where o.merchant_id = m.id and o.paid_at is not null and o.paid_into is null)) q
     where (q.s ->> 'held_kobo')::bigint <> 0 or (q.s ->> 'on_the_way_kobo')::bigint > 0), '[]'::jsonb));
end $$;

-- The admin may only mark sent a withdrawal whose bank account is still the approved one.
create or replace function public.admin_set_payout(p_id bigint, p_status text, p_transfer_ref text default null, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare p public.store_payouts; m public.merchants; b public.store_payout_banks;
        v_ref text := nullif(trim(coalesce(p_transfer_ref, '')), ''); v_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
begin
  perform public.admin_guard();
  select * into p from public.store_payouts where id = p_id for update;
  if not found or p.status <> 'requested' then raise exception 'not_open' using errcode = 'P0001'; end if;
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

-- Woriki Control: every version of a store's bank details.
create function public.admin_payout_bank_history(p_merchant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return coalesce((select jsonb_agg(to_jsonb(h) - 'merchant_id' order by h.created_at desc) from public.store_payout_bank_history h where h.merchant_id = p_merchant), '[]'::jsonb);
end $$;

-- The daily digest counts bank accounts to check.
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
    'payouts_waiting_kobo', (select coalesce(sum(amount_kobo), 0) from public.store_payouts where status = 'requested'),
    'banks_to_review', (select count(*) from public.store_payout_banks where status = 'pending'));
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('admin_digest', 'digest:' || v_day || ':' || a.id, null, null, null, a.email, v_data);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.set_order_processing_fee(text, bigint), public.order_fee_kobo(public.orders), public.payout_business_words(),
  public.payout_name_words(text), public.payout_name_compact(text), public.payout_name_same(text, text), public.payout_name_match(text, text, text),
  public.payout_name_looks_personal(text), public.payout_owner(uuid, uuid), public.mask_email(text),
  public.new_payout_code(uuid, uuid, text, jsonb, jsonb), public.use_payout_code(uuid, uuid, text, text),
  public.payout_lookup_allowed(uuid, uuid), public.payout_name_check(uuid, text, text),
  public.payout_bank_begin(uuid, uuid, text, text, text, text, text, text), public.payout_bank_confirm(uuid, text),
  public.admin_review_payout_bank(uuid, text, text), public.payout_bank_on_rename(), public.payout_check(uuid, bigint),
  public.payout_withdraw_begin(uuid, bigint), public.payout_withdraw_confirm(uuid, text), public.admin_payout_bank_history(uuid)
  from public, anon, authenticated;
grant execute on function public.set_order_processing_fee(text, bigint), public.payout_lookup_allowed(uuid, uuid), public.payout_name_check(uuid, text, text),
  public.payout_bank_begin(uuid, uuid, text, text, text, text, text, text) to service_role;
grant execute on function public.payout_bank_confirm(uuid, text), public.admin_review_payout_bank(uuid, text, text),
  public.payout_withdraw_begin(uuid, bigint), public.payout_withdraw_confirm(uuid, text), public.admin_payout_bank_history(uuid) to authenticated;
-- admin_payout_bank (migration 42) is replaced by the full details in admin_payouts.
drop function public.admin_payout_bank(uuid);

select 'migration 43 ok' as done;
