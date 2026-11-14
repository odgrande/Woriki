-- The account name comes from the bank, not from the seller (founders' decision, 14 Nov 2026).
--
-- A seller picks the bank and types the 10-digit number; Woriki asks the bank whose account it is
-- (name enquiry through Bachs, the same lookup payouts use) and the seller confirms "this is my
-- account". So:
-- 1. A typo shows a stranger's name or "no such account" at once, before any buyer pays.
-- 2. The name buyers see is the bank's, marked "checked with the bank".
-- 3. A store's first bank details go live at once on its first day only when the bank's name fits
--    the store (or its checked owner). Any other name waits for Woriki in Control, with a flag.
-- 4. While Woriki runs on the payment provider's live key, every new bank account must have been
--    looked up (the lookup gives practice names on the test key, so it is not required there).
--    If the lookup cannot be used, the earlier rules apply: first day at once, later checked by Woriki.

create or replace function pg_temp.patch(p_fn text, p_from text, p_to text) returns void
language plpgsql as $$
declare def text; fixed text;
begin
  def := pg_get_functiondef(p_fn::regprocedure);
  fixed := replace(def, p_from, p_to);
  if fixed = def then raise exception 'patch did not apply to %: %', p_fn, left(p_from, 80); end if;
  execute fixed;
end $$;

-- Each lookup: who asked, for which line, what the bank said, and whether it fits the store.
create table if not exists public.pay_checks (
  id bigserial primary key,
  user_id uuid not null,
  merchant_id uuid references public.merchants(id) on delete cascade,
  line text not null,
  account_name text not null,
  matched boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists pay_checks_user_line on public.pay_checks (user_id, line, created_at desc);
alter table public.pay_checks enable row level security;
grant select, insert, update, delete on public.pay_checks to service_role;
grant usage, select on sequence public.pay_checks_id_seq to service_role;

-- What the bank said about the live and the waiting bank details.
alter table public.merchants add column if not exists pay_note_check jsonb;
alter table public.merchants add column if not exists pay_note_pending_check jsonb;

-- The checking server: may this person look up an account now (owner of the store, or setting one up), 15 an hour.
create or replace function public.pay_check_allowed(p_user uuid, p_merchant uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_merchant is not null and not public.payout_owner(p_user, p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  return (select count(*) from public.pay_checks where user_id = p_user and created_at > now() - interval '1 hour') < 15;
end $$;
revoke all on function public.pay_check_allowed(uuid, uuid) from public, anon, authenticated;
grant execute on function public.pay_check_allowed(uuid, uuid) to service_role;

-- The checking server records what the bank said; the line is what the seller's page may then save.
create or replace function public.record_pay_check(p_user uuid, p_merchant uuid, p_bank text, p_number text, p_account_name text, p_business_name text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_line text; v_match text; v_store text;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_number !~ '^[0-9]{10}$' or length(trim(coalesce(p_account_name, ''))) < 2 then raise exception 'bad_check' using errcode = '22023'; end if;
  v_line := trim(p_bank) || ' · ' || p_number || ' · ' || trim(p_account_name);
  if p_merchant is not null then
    select m.name into v_store from public.merchants m where m.id = p_merchant;
    v_match := coalesce(public.payout_name_match(p_account_name, v_store, p_business_name), public.payout_owner_match(p_merchant, p_account_name));
  else
    v_match := public.payout_name_match(p_account_name, p_business_name, null);
  end if;
  insert into public.pay_checks (user_id, merchant_id, line, account_name, matched) values (p_user, p_merchant, v_line, trim(p_account_name), v_match is not null);
  return jsonb_build_object('line', v_line, 'account_name', trim(p_account_name), 'matched', v_match is not null, 'store_name', v_store);
end $$;
revoke all on function public.record_pay_check(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.record_pay_check(uuid, uuid, text, text, text, text) to service_role;

-- When bank details change: use what the bank said; a name that does not fit waits for Woriki, even on the first day.
create or replace function public.hold_pay_change() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_line text := nullif(trim(new.pay_note), '');
  c public.pay_checks;
  v_check jsonb;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if coalesce(current_setting('woriki.pay_review', true), '') = 'on' then return new; end if;
  if new.pay_note is not distinct from old.pay_note then return new; end if;
  if v_line is not null then
    select * into c from public.pay_checks x
     where x.user_id = auth.uid() and x.line = v_line and x.created_at > now() - interval '30 minutes'
       and (x.merchant_id is null or x.merchant_id = new.id)
     order by x.id desc limit 1;
    -- On the live key every new account must have been looked up with the bank.
    if c.id is null and public.setting_true('payments_live') then raise exception 'bank_check_needed' using errcode = 'P0001'; end if;
    v_check := case when c.id is null then null else jsonb_build_object('checked', true, 'account_name', c.account_name, 'matched', c.matched, 'at', c.created_at) end;
  end if;
  -- The store's own first day (never the sign-in strength), and a name that fits (or no lookup to judge by): live at once.
  if old.created_at >= now() - interval '24 hours' and (v_check is null or (v_check ->> 'matched')::boolean) then
    new.pay_note_check := v_check;
    new.pay_note_pending := null; new.pay_note_pending_at := null; new.pay_note_pending_check := null;
    if v_line is not null then
      perform public.enqueue_notification('pay_details_added', 'pay_added:' || new.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
        new.id, null, null, null, jsonb_build_object('pay_note', v_line));
    end if;
    return new;
  end if;
  -- Otherwise Woriki checks it first; buyers keep the details they had.
  new.pay_note_pending := v_line;
  new.pay_note_pending_at := case when v_line is null then null else now() end;
  new.pay_note_pending_check := v_check;
  new.pay_note := old.pay_note;
  if v_line is not null then
    perform public.enqueue_notification('pay_details_added', 'pay_change:' || new.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
      new.id, null, null, null, jsonb_build_object('pay_note', v_line, 'pending', true));
  end if;
  return new;
end $$;

-- Woriki's approval carries what the bank said.
select pg_temp.patch('public.admin_review_pay_change(uuid,boolean,text)',
  'update public.merchants set pay_note = case when p_approve then m.pay_note_pending else pay_note end, pay_note_pending = null, pay_note_pending_at = null where id = m.id;',
  'update public.merchants set pay_note = case when p_approve then m.pay_note_pending else pay_note end,
         pay_note_check = case when p_approve then m.pay_note_pending_check else pay_note_check end,
         pay_note_pending = null, pay_note_pending_at = null, pay_note_pending_check = null where id = m.id;');

drop function if exists public.admin_pay_changes();
create function public.admin_pay_changes() returns table (id uuid, name text, slug text, pay_note text, pay_note_pending text, pay_note_pending_at timestamptz, owner_email text, orders_90d int, pending_check jsonb, first_day boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return query
  select m.id, m.name, m.slug, m.pay_note, m.pay_note_pending, m.pay_note_pending_at,
         (select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = m.id and mm.role = 'owner' limit 1),
         (select count(*)::int from public.orders o where o.merchant_id = m.id and o.created_at > now() - interval '90 days'),
         m.pay_note_pending_check, m.created_at >= now() - interval '24 hours'
    from public.merchants m
   where m.pay_note_pending is not null
   order by m.pay_note_pending_at;
end $$;
revoke all on function public.admin_pay_changes() from public, anon;
grant execute on function public.admin_pay_changes() to authenticated;

-- Buyers see that the name came from the bank.
select pg_temp.patch('public.invoice_public(text)',
  '''pay_note'', m.pay_note,',
  '''pay_note'', m.pay_note, ''pay_checked'', coalesce((m.pay_note_check ->> ''checked'')::boolean, false),');
select pg_temp.patch('public.order_tracking(text)',
  '''pay_note'', case when o.pay_route = ''direct'' and o.status = ''pending_payment'' then m.pay_note end,',
  '''pay_note'', case when o.pay_route = ''direct'' and o.status = ''pending_payment'' then m.pay_note end,
    ''pay_checked'', coalesce((m.pay_note_check ->> ''checked'')::boolean, false),');

-- ------------------------------------------------------------------ Bundles back, 3 on Free
-- Bundles (a starter pack, a mixed carton) are back for every store: 3 on sale on Free, unlimited on Pro.
select pg_temp.patch('public.limit_free_bundles()',
  'and b.is_active and b.id <> new.id) >= 1 then',
  'and b.is_active and b.id <> new.id) >= 3 then');
select pg_temp.patch('public.fit_free_plan()',
  'order by b.created_at limit 1)',
  'order by b.created_at limit 3)');
select pg_temp.patch('public.fit_free_plan()',
  '(Free has 1)',
  '(Free has 3)');
