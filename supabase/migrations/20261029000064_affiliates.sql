-- J5 Woriki Affiliate (/affiliate).
--
-- Separate from the seller invite link (sellers invite sellers for 20% off
-- Pro and free months). Anyone can apply; Woriki approves. An approved
-- affiliate gets their own link (woriki.app/a/CODE). A store that opens
-- within 30 days of a visit through it is theirs, once. For that store's
-- first 12 months, the affiliate earns 20% of every Pro payment it makes,
-- paid by Woriki from its own revenue, by bank transfer each month once at
-- least ₦10,000 is owed, with the transfer reference recorded. Nobody earns
-- from their own store. Woriki can pause an affiliate (for spam, misleading
-- claims or fraud) and hold what is owed while it looks into it.

create table public.affiliates (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null unique references auth.users (id) on delete cascade,
  code         text not null unique,
  name         text not null check (char_length(name) between 2 and 80),
  phone        text check (phone ~ '^\+?[0-9]{10,15}$'),
  how          text not null check (char_length(how) between 10 and 600),     -- how they will reach sellers
  website      text check (char_length(website) <= 200),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'declined', 'paused')),
  admin_note   text check (char_length(admin_note) <= 600),
  bank         text check (char_length(bank) <= 80),
  bank_account text check (bank_account ~ '^[0-9]{10}$'),
  bank_name    text check (char_length(bank_name) <= 120),
  created_at   timestamptz not null default now(),
  approved_at  timestamptz
);
alter table public.affiliates enable row level security;
create policy affiliates_own on public.affiliates for select to authenticated using (user_id = auth.uid());
grant select on public.affiliates to authenticated;
grant all on public.affiliates to service_role;

alter table public.merchants add column affiliate_id uuid references public.affiliates (id) on delete set null;

create table public.affiliate_payouts (
  id           uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates (id) on delete cascade,
  amount_kobo  bigint not null check (amount_kobo > 0),
  reference    text not null check (char_length(reference) between 4 and 80),
  paid_at      timestamptz not null default now(),
  paid_by      uuid references auth.users (id) on delete set null
);
create table public.affiliate_earnings (
  id           uuid primary key default gen_random_uuid(),
  affiliate_id uuid not null references public.affiliates (id) on delete cascade,
  merchant_id  uuid references public.merchants (id) on delete set null,
  payment_ref  text not null unique,                 -- the Pro payment it came from: earned once
  amount_kobo  bigint not null check (amount_kobo > 0),
  earned_at    timestamptz not null default now(),
  payout_id    uuid references public.affiliate_payouts (id) on delete set null
);
create index on public.affiliate_earnings (affiliate_id, earned_at desc);
alter table public.affiliate_payouts enable row level security;
alter table public.affiliate_earnings enable row level security;
create policy affiliate_payouts_own on public.affiliate_payouts for select to authenticated using (exists (select 1 from public.affiliates a where a.id = affiliate_id and a.user_id = auth.uid()));
create policy affiliate_earnings_own on public.affiliate_earnings for select to authenticated using (exists (select 1 from public.affiliates a where a.id = affiliate_id and a.user_id = auth.uid()));
grant select on public.affiliate_payouts, public.affiliate_earnings to authenticated;
grant all on public.affiliate_payouts, public.affiliate_earnings to service_role;

create function public.affiliate_rules() returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('percent', 20, 'months', 12, 'min_payout_kobo', 1000000, 'cookie_days', 30)
$$;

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
  'invoice_sent', 'invoice_reminder', 'seller_birthday', 'affiliate_application', 'affiliate_decision', 'affiliate_paid'));

-- Apply (signed in). Admins are emailed.
create function public.apply_affiliate(p_name text, p_phone text, p_how text, p_website text default null) returns public.affiliates
language plpgsql security definer set search_path = '' as $$
declare a public.affiliates; v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[\s().-]', '', 'g'), ''); adm record; v_code text;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'name_required' using errcode = '22023'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  if length(trim(coalesce(p_how, ''))) < 10 then raise exception 'say_more' using errcode = '22023'; end if;
  if exists (select 1 from public.affiliates where user_id = auth.uid()) then raise exception 'already_applied' using errcode = 'P0001'; end if;
  loop
    v_code := public.new_code(6);
    exit when not exists (select 1 from public.affiliates where code = v_code) and not exists (select 1 from public.merchants where referral_code = v_code);
  end loop;
  insert into public.affiliates (user_id, code, name, phone, how, website)
  values (auth.uid(), v_code, left(trim(p_name), 80), v_phone, left(trim(p_how), 600), nullif(left(trim(coalesce(p_website, '')), 200), ''))
  returning * into a;
  for adm in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('affiliate_application', 'affiliate:' || a.id || ':' || adm.id, null, null, null, adm.email,
      jsonb_build_object('name', a.name, 'how', a.how, 'website', a.website));
  end loop;
  return a;
end $$;

-- Where the affiliate is paid. Woriki checks the name against theirs before paying.
create function public.set_affiliate_bank(p_bank text, p_account text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_account !~ '^[0-9]{10}$' then raise exception 'bad_account_number' using errcode = '22023'; end if;
  if length(trim(coalesce(p_bank, ''))) < 2 or length(trim(coalesce(p_name, ''))) < 2 then raise exception 'bank_required' using errcode = '22023'; end if;
  update public.affiliates set bank = left(trim(p_bank), 80), bank_account = p_account, bank_name = left(trim(p_name), 120) where user_id = auth.uid();
  if not found then raise exception 'not_an_affiliate' using errcode = 'P0002'; end if;
end $$;

-- For the /a/CODE link: is it a working affiliate code?
create function public.affiliate_code_ok(p_code text) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.affiliates where code = upper(trim(p_code)) and status = 'approved')
$$;

-- A new store opened from an affiliate link: theirs, once, never self-referred.
create function public.attach_affiliate(p_merchant uuid, p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; a public.affiliates;
begin
  if not public.is_owner(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant for update;
  if m.affiliate_id is not null then return 'already'; end if;
  if m.created_at < now() - interval '1 day' then return 'too_late'; end if;
  select * into a from public.affiliates where code = upper(trim(coalesce(p_code, ''))) and status = 'approved';
  if not found then return 'no_affiliate'; end if;
  if a.user_id = auth.uid() then return 'own_store'; end if;
  update public.merchants set affiliate_id = a.id where id = p_merchant;
  return 'attached';
end $$;

-- Every paid Pro payment of a referred store in its first 12 months: 20% to its affiliate.
create function public.affiliate_earn() returns trigger language plpgsql security definer set search_path = '' as $$
declare m public.merchants; a public.affiliates; r jsonb := public.affiliate_rules();
begin
  if new.status <> 'paid' or old.status = 'paid' then return new; end if;
  select * into m from public.merchants where id = new.merchant_id;
  if m.affiliate_id is null or m.created_at < now() - make_interval(months => (r ->> 'months')::int) then return new; end if;
  select * into a from public.affiliates where id = m.affiliate_id;
  if a.status not in ('approved', 'paused') then return new; end if;
  insert into public.affiliate_earnings (affiliate_id, merchant_id, payment_ref, amount_kobo)
  values (a.id, m.id, new.reference, new.amount_kobo * (r ->> 'percent')::int / 100)
  on conflict (payment_ref) do nothing;
  return new;
end $$;
create trigger plan_payments_affiliate after update of status on public.plan_payments for each row execute function public.affiliate_earn();

-- The affiliate's own page.
create function public.my_affiliate() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when a.id is null then null else jsonb_build_object(
    'id', a.id, 'code', a.code, 'name', a.name, 'status', a.status, 'admin_note', a.admin_note,
    'bank', a.bank, 'bank_account_last4', right(a.bank_account, 4), 'bank_name', a.bank_name, 'created_at', a.created_at,
    'rules', public.affiliate_rules(),
    'stores', (select count(*) from public.merchants m where m.affiliate_id = a.id),
    'pro_stores', (select count(distinct e.merchant_id) from public.affiliate_earnings e where e.affiliate_id = a.id),
    'earned_kobo', (select coalesce(sum(amount_kobo), 0) from public.affiliate_earnings e where e.affiliate_id = a.id),
    'paid_kobo', (select coalesce(sum(amount_kobo), 0) from public.affiliate_payouts p where p.affiliate_id = a.id),
    'owed_kobo', (select coalesce(sum(amount_kobo), 0) from public.affiliate_earnings e where e.affiliate_id = a.id and e.payout_id is null),
    'recent', (select coalesce(jsonb_agg(x order by x.joined desc), '[]'::jsonb) from (
        select m.name, m.created_at as joined, coalesce((select sum(e.amount_kobo) from public.affiliate_earnings e where e.merchant_id = m.id and e.affiliate_id = a.id), 0) as earned_kobo
          from public.merchants m where m.affiliate_id = a.id order by m.created_at desc limit 50) x),
    'payouts', (select coalesce(jsonb_agg(jsonb_build_object('amount_kobo', p.amount_kobo, 'reference', p.reference, 'paid_at', p.paid_at) order by p.paid_at desc), '[]'::jsonb)
                  from public.affiliate_payouts p where p.affiliate_id = a.id))
  end
  from (select 1) one left join public.affiliates a on a.user_id = auth.uid()
$$;

-- Woriki Control.
create function public.admin_affiliates(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
    select a.id, a.code, a.name, a.phone, a.how, a.website, a.status, a.admin_note, a.bank, a.bank_account, a.bank_name, a.created_at, u.email,
           (select count(*) from public.merchants m where m.affiliate_id = a.id) as stores,
           (select coalesce(sum(amount_kobo), 0) from public.affiliate_earnings e where e.affiliate_id = a.id) as earned_kobo,
           (select coalesce(sum(amount_kobo), 0) from public.affiliate_earnings e where e.affiliate_id = a.id and e.payout_id is null) as owed_kobo
      from public.affiliates a join auth.users u on u.id = a.user_id
     where p_status is null or a.status = p_status
     order by a.created_at desc limit 500) x), '[]'::jsonb);
end $$;

create function public.admin_set_affiliate(p_id uuid, p_status text, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare a public.affiliates; v_email text; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.admin_guard();
  if p_status not in ('pending', 'approved', 'declined', 'paused') then raise exception 'bad_value' using errcode = '22023'; end if;
  if p_status in ('declined', 'paused') and v_note is null then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into a from public.affiliates where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.affiliates set status = p_status, admin_note = coalesce(left(v_note, 600), admin_note),
         approved_at = case when p_status = 'approved' then coalesce(approved_at, now()) else approved_at end where id = p_id;
  select email into v_email from auth.users where id = a.user_id;
  if v_email is not null and p_status in ('approved', 'declined', 'paused') and p_status <> a.status then
    perform public.enqueue_notification('affiliate_decision', 'affiliate-decision:' || a.id || ':' || p_status || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
      null, null, null, v_email, jsonb_build_object('name', a.name, 'status', p_status, 'note', v_note, 'code', a.code));
  end if;
  return public.admin_log('affiliate.update', 'affiliate', p_id::text, a.name || ': ' || a.status || ' → ' || p_status,
    jsonb_build_object('status', a.status), jsonb_build_object('status', p_status), v_note, false);
end $$;

-- Woriki paid an affiliate by bank transfer: record it against what they are owed (oldest first).
create function public.admin_pay_affiliate(p_id uuid, p_reference text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a public.affiliates; v_owed bigint; p public.affiliate_payouts; v_email text;
begin
  perform public.admin_guard();
  if length(trim(coalesce(p_reference, ''))) < 4 then raise exception 'transfer_ref_required' using errcode = '22023'; end if;
  select * into a from public.affiliates where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if a.status <> 'approved' then raise exception 'not_approved' using errcode = 'P0001'; end if;
  select coalesce(sum(amount_kobo), 0) into v_owed from public.affiliate_earnings where affiliate_id = p_id and payout_id is null;
  if v_owed < (public.affiliate_rules() ->> 'min_payout_kobo')::bigint then raise exception 'below_minimum' using errcode = 'P0001'; end if;
  insert into public.affiliate_payouts (affiliate_id, amount_kobo, reference, paid_by) values (p_id, v_owed, left(trim(p_reference), 80), auth.uid()) returning * into p;
  update public.affiliate_earnings set payout_id = p.id where affiliate_id = p_id and payout_id is null;
  select email into v_email from auth.users where id = a.user_id;
  if v_email is not null then
    perform public.enqueue_notification('affiliate_paid', 'affiliate-paid:' || p.id, null, null, null, v_email,
      jsonb_build_object('name', a.name, 'amount_kobo', v_owed, 'reference', p.reference));
  end if;
  perform public.admin_log('affiliate.pay', 'affiliate', p_id::text, 'Paid ' || a.name || ' ₦' || (v_owed / 100) || ' (' || p.reference || ')', null, jsonb_build_object('amount_kobo', v_owed), null, false);
  return jsonb_build_object('amount_kobo', v_owed, 'reference', p.reference);
end $$;

revoke all on function public.affiliate_rules(), public.apply_affiliate(text, text, text, text), public.set_affiliate_bank(text, text, text),
  public.affiliate_code_ok(text), public.attach_affiliate(uuid, text), public.affiliate_earn(), public.my_affiliate(),
  public.admin_affiliates(text), public.admin_set_affiliate(uuid, text, text), public.admin_pay_affiliate(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_affiliate(text, text, text, text), public.set_affiliate_bank(text, text, text), public.attach_affiliate(uuid, text),
  public.my_affiliate(), public.admin_affiliates(text), public.admin_set_affiliate(uuid, text, text), public.admin_pay_affiliate(uuid, text) to authenticated;
grant execute on function public.affiliate_code_ok(text) to anon, authenticated;

select 'migration 64 ok' as done;
