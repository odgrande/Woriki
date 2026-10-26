-- Deleting a store (F3), and Woriki Control deleting stores and accounts (K1).
--
-- * The owner deletes a store from Settings: a reason, an optional note, and
--   the store's name typed to confirm. Not while paid orders are still open
--   or refunds are due: buyers come first.
-- * The store closes to buyers at once and leaves Woriki Market. For 30 days
--   the owner can restore it in one tap, and still export orders.
-- * After 30 days (or at once, by Woriki, on request) the store is erased:
--   its name, link, photos, team, courier keys, branches, bundles and its
--   buyers' personal details. What tax law makes us keep stays, without
--   anyone's details: the order and payment amounts and dates.
-- * Woriki Control can schedule, cancel or erase now, for a store or a
--   whole account (an account's own stores go with it). Founders' accounts
--   cannot be deleted this way.

alter table public.merchants drop constraint merchants_status_check;
alter table public.merchants add constraint merchants_status_check check (status in ('active', 'suspended', 'banned', 'deleted'));
alter table public.merchants
  add column delete_requested_at timestamptz,
  add column delete_after        timestamptz,
  add column delete_reason       text check (delete_reason in ('not_selling', 'too_expensive', 'missing_features', 'hard_to_use',
                                                               'switching', 'other', 'woriki', 'account_closed')),
  add column delete_note         text check (length(delete_note) <= 1000),
  add column delete_by           uuid,
  add column deleted_at          timestamptz;
create index on public.merchants (delete_after) where delete_after is not null and deleted_at is null;

-- Photos are removed through the storage service, by the email sender that runs every minute.
create table public.storage_purges (
  id         bigint generated always as identity primary key,
  bucket     text not null default 'products',
  prefix     text not null check (prefix ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  status     text not null default 'queued' check (status in ('queued', 'done', 'failed')),
  attempts   int not null default 0,
  error      text,
  created_at timestamptz not null default now(),
  done_at    timestamptz
);
alter table public.storage_purges enable row level security;  -- no policies: the service role only
grant all on public.storage_purges to service_role;

-- Accounts Woriki is closing (30 days, then gone).
create table public.account_deletions (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  email        text,
  delete_after timestamptz not null,
  reason       text check (length(reason) <= 500),
  requested_by uuid,
  created_at   timestamptz not null default now()
);
alter table public.account_deletions enable row level security;  -- no policies: through the admin functions only

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion'));

create or replace function public.store_ready(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants m
                  where m.id = p_merchant and m.status = 'active' and m.approval = 'approved' and m.store_mode = 'live'
                    and m.delete_after is null)
     and public.store_finished(p_merchant)
$$;

create or replace function public.store_closed_reason(p_merchant uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when m.delete_after is not null or m.status = 'deleted' then 'closing'
    when m.status = 'suspended' then 'break'
    when m.store_mode <> 'live' then m.store_mode
    when m.approval <> 'approved' then 'coming_soon'
    when not public.store_finished(m.id) then 'opening_soon'
  end
  from public.merchants m where m.id = p_merchant
$$;

-- What stops a store being deleted: buyers who paid and are still waiting.
create function public.store_open_obligations(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'open_orders', (select count(*) from public.orders o where o.merchant_id = p_merchant and o.status in ('paid', 'packaged', 'dispatched', 'arrived')),
    'refunds_due', (select count(*) from public.orders o where o.merchant_id = p_merchant and o.status = 'refund_due'))
$$;

-- The owner's view: is it being deleted, and can it be?
create function public.store_deletion_status(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('name', m.name, 'delete_after', m.delete_after, 'reason', m.delete_reason, 'by_woriki', m.delete_reason in ('woriki', 'account_closed'))
         || public.store_open_obligations(m.id)
    from public.merchants m
   where m.id = p_merchant and m.deleted_at is null and public.is_member(p_merchant)
$$;

-- Shared by the owner and Woriki: close the store, start the 30 days, tell everyone.
create function public.schedule_store_deletion(p_merchant uuid, p_by uuid, p_reason text, p_note text, p_days int default 30) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; v_after timestamptz := now() + make_interval(days => p_days); a record; ow record;
begin
  select * into m from public.merchants where id = p_merchant for update;
  if not found or m.deleted_at is not null then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if m.delete_after is not null then return m.delete_after; end if;
  update public.merchants set delete_requested_at = now(), delete_after = v_after, delete_reason = p_reason,
         delete_note = left(nullif(trim(coalesce(p_note, '')), ''), 1000), delete_by = p_by, listed = false
   where id = p_merchant;
  update public.throne_bids set status = 'cancelled', updated_at = now() where merchant_id = p_merchant and status = 'open';
  for ow in select au.email from public.merchant_members mm join auth.users au on au.id = mm.user_id
            where mm.merchant_id = p_merchant and mm.role = 'owner' and au.email is not null loop
    perform public.enqueue_notification('store_deleting', 'deleting:' || p_merchant || ':' || md5(ow.email) || ':' || extract(epoch from now())::bigint, null, null, null, ow.email,
      jsonb_build_object('store_name', m.name, 'delete_after', v_after, 'by_woriki', p_reason in ('woriki', 'account_closed'), 'note', case when p_reason in ('woriki', 'account_closed') then p_note end));
  end loop;
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('admin_deletion', 'admin-deletion:' || p_merchant || ':' || a.id || ':' || extract(epoch from now())::bigint, null, null, null, a.email,
      jsonb_build_object('store_name', m.name, 'store_id', m.id, 'delete_after', v_after, 'reason', p_reason, 'note', p_note));
  end loop;
  return v_after;
end $$;

-- F3: the owner deletes their store.
create function public.request_store_deletion(p_merchant uuid, p_confirm text, p_reason text, p_note text default null) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_ob jsonb;
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select name into v_name from public.merchants where id = p_merchant;
  if lower(trim(coalesce(p_confirm, ''))) <> lower(trim(v_name)) then raise exception 'confirm_mismatch' using errcode = '22023'; end if;
  if p_reason not in ('not_selling', 'too_expensive', 'missing_features', 'hard_to_use', 'switching', 'other') then raise exception 'bad_reason' using errcode = '22023'; end if;
  v_ob := public.store_open_obligations(p_merchant);
  if (v_ob ->> 'open_orders')::int > 0 or (v_ob ->> 'refunds_due')::int > 0 then raise exception 'open_orders' using errcode = 'P0001'; end if;
  return public.schedule_store_deletion(p_merchant, auth.uid(), p_reason, p_note);
end $$;

-- Changed your mind: the store comes back as it was (list it on Market again yourself).
create function public.cancel_store_deletion(p_merchant uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  if exists (select 1 from public.merchants where id = p_merchant and delete_reason in ('woriki', 'account_closed')) and not public.is_platform_admin() then
    raise exception 'woriki_closing' using errcode = '42501';
  end if;
  update public.merchants set delete_requested_at = null, delete_after = null, delete_reason = null, delete_note = null, delete_by = null
   where id = p_merchant and deleted_at is null;
  perform public.notify_store(p_merchant, 'Your store is back', 'It is open to buyers again. List it on Woriki Market again from Market & Pro if you want.', 'info', '/app/grow', 'Market & Pro');
end $$;

-- The erase itself. Keeps what the law needs (amounts and dates), drops everything else.
create function public.erase_store(p_merchant uuid) returns void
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

-- Daily: erase stores and accounts whose 30 days are up.
create function public.purge_due_deletions() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  if not public.is_service_role() and session_user not in ('postgres', 'supabase_admin') then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in select id from public.merchants where delete_after <= now() and deleted_at is null loop
    perform public.erase_store(r.id); v_n := v_n + 1;
  end loop;
  for r in select user_id from public.account_deletions where delete_after <= now() loop
    delete from auth.users where id = r.user_id; v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- The email sender removes the photos.
create function public.claim_storage_purges(p_limit int default 5) returns table (id bigint, bucket text, prefix text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  update public.storage_purges s set attempts = s.attempts + 1
   where s.id in (select x.id from public.storage_purges x where x.status = 'queued' and x.attempts < 5 order by x.id limit p_limit for update skip locked)
  returning s.id, s.bucket, s.prefix;
end $$;
create function public.finish_storage_purge(p_id bigint, p_done boolean, p_error text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.storage_purges set status = case when p_done then 'done' when attempts >= 5 then 'failed' else 'queued' end,
         error = left(p_error, 500), done_at = case when p_done then now() end
   where id = p_id;
end $$;

-- K1: Woriki Control deletes a store: in 30 days, or now (typed name, logged).
create function public.admin_delete_store(p_id uuid, p_confirm text, p_reason text, p_now boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; v_after timestamptz;
begin
  perform public.admin_guard();
  select * into m from public.merchants where id = p_id;
  if not found or m.deleted_at is not null then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if lower(trim(coalesce(p_confirm, ''))) <> lower(trim(m.name)) then raise exception 'confirm_mismatch' using errcode = '22023'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  if p_now then
    perform public.erase_store(p_id);
  else
    v_after := public.schedule_store_deletion(p_id, auth.uid(), 'woriki', p_reason);
  end if;
  return public.admin_log(case when p_now then 'store.erase' else 'store.delete' end, 'store', p_id::text,
    m.name || case when p_now then ': erased now' else ': deletes on ' || to_char(v_after at time zone 'Africa/Lagos', 'FMDD Mon YYYY') end,
    jsonb_build_object('name', m.name, 'slug', m.slug, 'status', m.status), null, p_reason, false);
end $$;

create function public.admin_cancel_store_deletion(p_id uuid, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare m public.merchants;
begin
  perform public.admin_guard();
  select * into m from public.merchants where id = p_id;
  if not found or m.deleted_at is not null or m.delete_after is null then raise exception 'not_deleting' using errcode = 'P0001'; end if;
  update public.merchants set delete_requested_at = null, delete_after = null, delete_reason = null, delete_note = null, delete_by = null where id = p_id;
  perform public.notify_store(p_id, 'Your store is back', 'Woriki cancelled the deletion. It is open to buyers again.', 'info', '/app', 'Dashboard');
  return public.admin_log('store.restore', 'store', p_id::text, m.name || ': deletion cancelled', null, null, p_reason, false);
end $$;

-- K1: Woriki Control deletes an account. Stores it owns alone go with it; staff places end now.
create function public.admin_delete_account(p_user uuid, p_confirm text, p_reason text, p_now boolean default false) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_email text; v_after timestamptz := now() + interval '30 days'; s record; v_stores text[] := '{}';
begin
  perform public.admin_guard();
  select email into v_email from auth.users where id = p_user;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if p_user = auth.uid() or exists (select 1 from public.platform_admins where user_id = p_user) then raise exception 'is_admin' using errcode = '42501'; end if;
  if lower(trim(coalesce(p_confirm, ''))) <> lower(coalesce(v_email, '')) then raise exception 'confirm_mismatch' using errcode = '22023'; end if;
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required' using errcode = '22023'; end if;
  for s in select m.id, m.name from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id
            where mm.user_id = p_user and mm.role = 'owner' and m.deleted_at is null
              and not exists (select 1 from public.merchant_members o where o.merchant_id = m.id and o.role = 'owner' and o.user_id <> p_user) loop
    v_stores := v_stores || s.name;
    if p_now then perform public.erase_store(s.id); else perform public.schedule_store_deletion(s.id, auth.uid(), 'account_closed', p_reason); end if;
  end loop;
  delete from public.merchant_members where user_id = p_user and role <> 'owner';
  if p_now then
    delete from auth.users where id = p_user;
  else
    insert into public.account_deletions (user_id, email, delete_after, reason, requested_by) values (p_user, v_email, v_after, left(p_reason, 500), auth.uid())
    on conflict (user_id) do nothing;
    insert into public.user_flags (user_id, status, reason, until, updated_by) values (p_user, 'suspended', 'Account closing', v_after, auth.uid())
    on conflict (user_id) do update set status = 'suspended', reason = 'Account closing', until = v_after, updated_at = now(), updated_by = auth.uid();
  end if;
  return public.admin_log(case when p_now then 'account.erase' else 'account.delete' end, 'user', p_user::text,
    coalesce(v_email, p_user::text) || case when p_now then ': deleted now' else ': deletes in 30 days' end
      || case when cardinality(v_stores) > 0 then ' (with ' || array_to_string(v_stores, ', ') || ')' else '' end,
    jsonb_build_object('email', v_email, 'stores', to_jsonb(v_stores)), null, p_reason, false);
end $$;

create function public.admin_cancel_account_deletion(p_user uuid, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_email text;
begin
  perform public.admin_guard();
  delete from public.account_deletions where user_id = p_user returning email into v_email;
  if not found then raise exception 'not_deleting' using errcode = 'P0001'; end if;
  delete from public.user_flags where user_id = p_user and reason = 'Account closing';
  update public.merchants m set delete_requested_at = null, delete_after = null, delete_reason = null, delete_note = null, delete_by = null
   where m.deleted_at is null and m.delete_reason = 'account_closed'
     and exists (select 1 from public.merchant_members mm where mm.merchant_id = m.id and mm.user_id = p_user and mm.role = 'owner');
  return public.admin_log('account.restore', 'user', p_user::text, coalesce(v_email, p_user::text) || ': deletion cancelled', null, null, p_reason, false);
end $$;

-- Woriki Control: is this account being deleted?
create function public.admin_account_deletion(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return (select to_jsonb(d) - 'requested_by' from public.account_deletions d where d.user_id = p_user);
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('woriki-purge-deletions', '30 1 * * *', 'select public.purge_due_deletions()');   -- 2:30am Lagos
  end if;
end $$;

revoke all on function public.store_open_obligations(uuid), public.store_deletion_status(uuid), public.schedule_store_deletion(uuid, uuid, text, text, int),
  public.request_store_deletion(uuid, text, text, text), public.cancel_store_deletion(uuid), public.erase_store(uuid), public.purge_due_deletions(),
  public.claim_storage_purges(int), public.finish_storage_purge(bigint, boolean, text), public.admin_delete_store(uuid, text, text, boolean),
  public.admin_cancel_store_deletion(uuid, text), public.admin_delete_account(uuid, text, text, boolean), public.admin_cancel_account_deletion(uuid, text),
  public.admin_account_deletion(uuid)
  from public, anon, authenticated;
grant execute on function public.store_deletion_status(uuid), public.request_store_deletion(uuid, text, text, text), public.cancel_store_deletion(uuid),
  public.admin_delete_store(uuid, text, text, boolean), public.admin_cancel_store_deletion(uuid, text), public.admin_delete_account(uuid, text, text, boolean),
  public.admin_cancel_account_deletion(uuid, text), public.admin_account_deletion(uuid) to authenticated;
grant execute on function public.purge_due_deletions(), public.claim_storage_purges(int), public.finish_storage_purge(bigint, boolean, text) to service_role;

select 'migration 41 ok' as done;
