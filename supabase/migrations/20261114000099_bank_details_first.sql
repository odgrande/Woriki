-- Bank details before asking anyone for money, and checked before buyers see a change
-- (founders' decision, 14 Nov 2026).
--
-- Buyers pay stores directly by bank transfer, so "where buyers pay you" is where buyers' money goes.
-- 1. A store is finished (open to buyers) only with bank details (or its own card account).
-- 2. Asking for money waits for them: sending an invoice, and a WhatsApp order from the dashboard.
--    Recording never waits: a credit sale still takes the stock off and puts the buyer on Who owes me.
-- 3. In the store's first 24 hours (setting up, fixing a typo) bank details apply at once.
--    After that, any new or changed bank details wait for Woriki to check them in Woriki Control,
--    and the owner is emailed at once. Changing details already saved also needs the authenticator
--    code. Until Woriki approves, buyers keep seeing the details that were there before.
-- 4. Buyers only ever see the store's approved bank details: an invoice can no longer carry its
--    own, so nobody can put other bank details on one invoice.

create or replace function pg_temp.patch(p_fn text, p_from text, p_to text) returns void
language plpgsql as $$
declare def text; fixed text;
begin
  def := pg_get_functiondef(p_fn::regprocedure);
  fixed := replace(def, p_from, p_to);
  if fixed = def then raise exception 'patch did not apply to %: %', p_fn, left(p_from, 80); end if;
  execute fixed;
end $$;

-- The new notice: bank details added or waiting (to the owner).
do $$
declare d text;
begin
  select pg_get_constraintdef(oid) into d from pg_constraint where conname = 'notifications_kind_check';
  if position('''pay_details_added''' in d) > 0 then return; end if;
  alter table public.notifications drop constraint notifications_kind_check;
  execute 'alter table public.notifications add constraint notifications_kind_check '
    || replace(d, '''daily_summary''::text', '''daily_summary''::text, ''pay_details_added''::text');
end $$;
select pg_temp.patch('public.claim_notifications(integer)',
  '''store_approved'', ''store_declined'', ''finish_store'') then',
  '''store_approved'', ''store_declined'', ''finish_store'', ''pay_details_added'') then');

-- ------------------------------------------------------------------ 1. Finished means buyers can pay you
create or replace function public.store_finished(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants m
                  where m.id = p_merchant and m.whatsapp_phone is not null and nullif(trim(m.city), '') is not null
                    and (nullif(trim(m.pay_note), '') is not null or public.store_pays_online(m.slug)))
     and (select count(*) from (
            select 1 from public.products p
             where p.merchant_id = p_merchant and p.is_active and p.archived_at is null
               and exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active)
             limit 3) s) >= 3
$$;
select pg_temp.patch('public.store_missing(uuid)',
  'case when nullif(trim(m.city), '''') is null then ''town'' end], null)',
  'case when nullif(trim(m.city), '''') is null then ''town'' end,
    case when nullif(trim(m.pay_note), '''') is null and not public.store_pays_online(m.slug) then ''bank'' end], null)');

-- ------------------------------------------------------------------ 2. Asking for money waits
select pg_temp.patch('public.send_invoice(uuid)',
  'if i.total_kobo <= 0 then raise exception ''nothing_to_pay'' using errcode = ''22023''; end if;',
  'if i.total_kobo <= 0 then raise exception ''nothing_to_pay'' using errcode = ''22023''; end if;
  if not i.credit and (select nullif(trim(x.pay_note), '''') from public.merchants x where x.id = i.merchant_id) is null then
    raise exception ''pay_details_needed'' using errcode = ''P0001'';
  end if;');
select pg_temp.patch('public.allow_checkout(text,text,text)',
  'if not public.store_pays_online(p_merchant_slug) then return ''direct''; end if;',
  'if not public.store_pays_online(p_merchant_slug) then
    if (select nullif(trim(m.pay_note), '''') from public.merchants m where m.id = v_id) is null then return ''pay_details_needed''; end if;
    return ''direct'';
  end if;');

-- ------------------------------------------------------------------ 3. New and changed details are checked
alter table public.merchants add column if not exists pay_note_pending text;
alter table public.merchants add column if not exists pay_note_pending_at timestamptz;

-- Who may change them: the authenticator code to change details already saved (after the first day).
create or replace function public.lock_payment_details() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if coalesce(current_setting('woriki.pay_review', true), '') = 'on' then return new; end if;
  if new.whatsapp_phone is distinct from old.whatsapp_phone then
    if old.whatsapp_phone is not null then
      perform public.need_strong_sign_in();
    elsif not public.setup_window_ok() then
      raise exception 'needs_authenticator' using errcode = '42501';
    end if;
    perform public.need_settled_authenticator();
  end if;
  if new.pay_note is distinct from old.pay_note then
    if not public.setup_window_ok() and old.pay_note is not null then
      perform public.need_strong_sign_in();
    end if;
    perform public.need_settled_authenticator();
  end if;
  return new;
end $$;

-- What buyers see: after the first day, a new or changed bank account waits for Woriki.
create or replace function public.hold_pay_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if coalesce(current_setting('woriki.pay_review', true), '') = 'on' then return new; end if;
  -- The store's own first day, not the sign-in strength: an authenticator code alone never skips the check.
  if new.pay_note is distinct from old.pay_note and old.created_at < now() - interval '24 hours' then
    new.pay_note_pending := nullif(trim(new.pay_note), '');
    new.pay_note_pending_at := case when new.pay_note_pending is null then null else now() end;
    new.pay_note := old.pay_note;
    if new.pay_note_pending is not null then
      perform public.enqueue_notification('pay_details_added', 'pay_change:' || new.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
        new.id, null, null, null, jsonb_build_object('pay_note', new.pay_note_pending, 'pending', true));
    end if;
  elsif new.pay_note is distinct from old.pay_note then
    -- Set up in the first day: live at once; a waiting change is replaced.
    new.pay_note_pending := null; new.pay_note_pending_at := null;
    if new.pay_note is not null then
      perform public.enqueue_notification('pay_details_added', 'pay_added:' || new.id || ':' || floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
        new.id, null, null, null, jsonb_build_object('pay_note', new.pay_note));
    end if;
  end if;
  return new;
end $$;
-- After the authenticator check: triggers on a table run in name order (lock_… before zz_…).
drop trigger if exists zz_hold_pay_change on public.merchants;
create trigger zz_hold_pay_change before update on public.merchants for each row execute function public.hold_pay_change();

-- ------------------------------------------------------------------ 4. Only approved details reach buyers
select pg_temp.patch('public.invoice_public(text)',
  '''pay_note'', coalesce(nullif(trim(i.pay_note), ''''), m.pay_note),',
  '''pay_note'', m.pay_note,');
-- An invoice no longer carries bank details of its own.
create or replace function public.lock_invoice_pay_note() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if new.pay_note is not null and new.pay_note is distinct from (select m.pay_note from public.merchants m where m.id = new.merchant_id) then
    new.pay_note := null;
  end if;
  return new;
end $$;

-- ------------------------------------------------------------------ Woriki Control
create or replace function public.admin_pay_changes() returns table (id uuid, name text, slug text, pay_note text, pay_note_pending text, pay_note_pending_at timestamptz, owner_email text, orders_90d int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return query
  select m.id, m.name, m.slug, m.pay_note, m.pay_note_pending, m.pay_note_pending_at,
         (select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = m.id and mm.role = 'owner' limit 1),
         (select count(*)::int from public.orders o where o.merchant_id = m.id and o.created_at > now() - interval '90 days')
    from public.merchants m
   where m.pay_note_pending is not null
   order by m.pay_note_pending_at;
end $$;
revoke all on function public.admin_pay_changes() from public, anon;
grant execute on function public.admin_pay_changes() to authenticated;

create or replace function public.admin_review_pay_change(p_merchant uuid, p_approve boolean, p_reason text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; v_reason text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
begin
  perform public.admin_guard();
  select * into m from public.merchants where id = p_merchant for update;
  if not found or m.pay_note_pending is null then raise exception 'nothing_waiting' using errcode = 'P0002'; end if;
  if not p_approve and v_reason is null then raise exception 'reason_required' using errcode = '22023'; end if;
  perform set_config('woriki.pay_review', 'on', true);
  update public.merchants set pay_note = case when p_approve then m.pay_note_pending else pay_note end, pay_note_pending = null, pay_note_pending_at = null where id = m.id;
  perform set_config('woriki.pay_review', '', true);
  perform public.notify_store(m.id,
    case when p_approve then 'Your bank details are live' else 'Your bank details were not approved' end,
    case when p_approve then 'Woriki checked them. Buyers now pay to: ' || m.pay_note_pending || '.'
         else 'Buyers still see your earlier details. Reason: ' || v_reason || '. Email support@woriki.app if this is wrong.' end,
    case when p_approve then 'info' else 'warning' end, '/app/settings#pay-to', 'Open settings');
  return public.admin_log(case when p_approve then 'store.pay_change_approved' else 'store.pay_change_declined' end, 'store', m.id::text,
    m.name || ': bank details ' || case when p_approve then 'approved' else 'declined' end,
    jsonb_build_object('pay_note', m.pay_note), jsonb_build_object('pay_note', case when p_approve then m.pay_note_pending else m.pay_note end), v_reason, false);
end $$;
revoke all on function public.admin_review_pay_change(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_pay_change(uuid, boolean, text) to authenticated;

-- The health robot's store is a finished store too: it needs bank details to open.
select pg_temp.patch('public.robot_journeys()',
  'insert into public.merchants (slug, name, whatsapp_phone, city, approval, verified_at)
    values (v_slug, ''Woriki Robot Store'', ''08030000000'', ''Lagos'', ''approved'', now())',
  'insert into public.merchants (slug, name, whatsapp_phone, city, approval, verified_at, pay_note)
    values (v_slug, ''Woriki Robot Store'', ''08030000000'', ''Lagos'', ''approved'', now(), ''Robot Bank · 0000000000 · Woriki Robot Store'')');
