-- Withdrawals to the owner's own personal account.
--
-- Not every seller has (or wants) a company account for a business they have
-- run for years. A store may now also be paid out to a personal account in
-- the owner's own name, as Bachs verified it against their ID and BVN. The
-- account name still comes from the bank, Woriki still approves every new
-- account, withdrawals still open 48 hours after it is added, and every save
-- and withdrawal still needs a code emailed to the owner. A bank name counts
-- as the owner's when each of its words is in the verified name (banks often
-- leave out a middle name) and it has at least two words.
--
-- The verified name is kept apart from the store's record, readable only by
-- the server: the store's staff never see the owner's legal name.

create table public.store_identity_names (
  merchant_id uuid primary key references public.merchants (id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 160),
  verified_at timestamptz not null default now()
);
alter table public.store_identity_names enable row level security;
revoke all on public.store_identity_names from anon, authenticated;
grant all on public.store_identity_names to service_role;

alter table public.store_payout_banks drop constraint store_payout_banks_match_check;
alter table public.store_payout_banks add constraint store_payout_banks_match_check check (match in ('store', 'business', 'owner'));

-- The identity check result, now with the verified name when it passed.
drop function public.set_store_identity(uuid, text, text, text, text[]);
create function public.set_store_identity(p_merchant uuid, p_identity text, p_bvn text, p_mode text, p_due text[], p_name text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.merchants
     set identity_status = p_identity, identity_bvn = p_bvn, identity_mode = p_mode,
         identity_due = coalesce(p_due[1:12], '{}'), identity_checked_at = now()
   where id = p_merchant;
  if p_identity = 'passed' and length(trim(coalesce(p_name, ''))) >= 2 then
    insert into public.store_identity_names (merchant_id, name) values (p_merchant, left(trim(p_name), 160))
    on conflict (merchant_id) do update set name = excluded.name, verified_at = now();
  elsif p_identity in ('failed', 'missing') then
    delete from public.store_identity_names where merchant_id = p_merchant;
  end if;
end $$;
revoke all on function public.set_store_identity(uuid, text, text, text, text[], text) from public, anon, authenticated;
grant execute on function public.set_store_identity(uuid, text, text, text, text[], text) to service_role;

-- 'owner' when the bank's account name is the owner's verified name.
create function public.payout_owner_match(p_merchant uuid, p_account text) returns text
language sql stable security definer set search_path = '' as $$
  select 'owner' from public.store_identity_names n join public.merchants m on m.id = n.merchant_id
   where n.merchant_id = p_merchant and m.identity_status = 'passed'
     and cardinality(public.payout_name_words(p_account)) >= 2
     and public.payout_name_words(p_account) <@ public.payout_name_words(n.name)
$$;
revoke all on function public.payout_owner_match(uuid, text) from public, anon, authenticated;
grant execute on function public.payout_owner_match(uuid, text) to service_role;

create or replace function public.payout_name_check(p_merchant uuid, p_account_name text, p_business_name text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'match', coalesce(public.payout_name_match(p_account_name, m.name, p_business_name), public.payout_owner_match(m.id, p_account_name)),
    'store_name', m.name,
    'looks_personal', public.payout_name_looks_personal(p_account_name) and public.payout_owner_match(m.id, p_account_name) is null,
    'owner_verified', exists (select 1 from public.store_identity_names n where n.merchant_id = m.id) and m.identity_status = 'passed')
    from public.merchants m where m.id = p_merchant and public.is_service_role()
$$;

create or replace function public.payout_bank_begin(p_user uuid, p_merchant uuid, p_bank text, p_bank_code text, p_account_number text,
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
  v_match := coalesce(public.payout_name_match(p_account_name, m.name, v_bn), public.payout_owner_match(p_merchant, p_account_name));
  if v_match is null then raise exception 'name_mismatch' using errcode = 'P0001'; end if;
  -- A name with no business word in it may be a person's own account: the CAC number shows it is a registered business,
  -- unless it is the owner's own name as the payment provider verified it.
  if v_match <> 'owner' and public.payout_name_looks_personal(p_account_name) and v_no is null then raise exception 'cac_required' using errcode = 'P0001'; end if;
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



-- The Pro offer opens now (it still closes at the end of 31 December 2026,
-- Lagos time, or when the 20 places are taken). Stores owned by Woriki's own
-- team never take a place.
create or replace function public.launch_offer() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('places', 20, 'percent', 50, 'payments', 3,
    'starts', '2026-10-29T00:00:00+01:00'::timestamptz, 'ends', '2026-12-31T23:59:59+01:00'::timestamptz)
$$;

create or replace function public.claim_launch_places(p_now timestamptz default now()) returns int
language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := public.launch_offer();
  v_starts timestamptz := (o ->> 'starts')::timestamptz;
  v_ends timestamptz := (o ->> 'ends')::timestamptz;
  v_taken int; v_n int := 0; m record; i int;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_now < v_starts or p_now > v_ends then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('woriki-launch-offer'));
  select count(*) into v_taken from public.launch_offer_places;
  for m in
    select x.id, x.created_by from public.merchants x
     where x.created_at >= v_starts and x.created_at <= v_ends
       and x.status = 'active' and public.store_closed_reason(x.id) is null
       and not exists (select 1 from public.launch_offer_places p where p.merchant_id = x.id)
       -- Woriki's own team never takes a place.
       and not exists (select 1 from public.platform_admins pa where pa.user_id = x.created_by)
     order by coalesce(x.approved_at, x.created_at), x.created_at
  loop
    exit when v_taken >= (o ->> 'places')::int;
    -- One place per owner.
    continue when m.created_by is not null and exists (
      select 1 from public.launch_offer_places p join public.merchants y on y.id = p.merchant_id where y.created_by = m.created_by);
    v_taken := v_taken + 1;
    insert into public.launch_offer_places (merchant_id, place) values (m.id, v_taken);
    for i in 1..(o ->> 'payments')::int loop
      insert into public.coupons (merchant_id, code, kind, percent, reason, expires_at)
      values (m.id, 'LAUNCH' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), 'percent_off', (o ->> 'percent')::int,
              'launch_offer', greatest(p_now, now()) + interval '180 days');
    end loop;
    perform public.notify_store(m.id, 'You got one of the ' || (o ->> 'places') || ' Pro offer places',
      'Your store took place ' || v_taken || ' of ' || (o ->> 'places') || ': 50% off your first 3 monthly Pro payments, used automatically on the Pro page within 180 days. Free keeps working whether you go Pro or not.',
      'info', '/app/grow', 'See Pro');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;


select 'migration 59 ok' as done;
