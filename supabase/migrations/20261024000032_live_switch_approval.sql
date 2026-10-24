-- Going live: the seller's Live switch, Woriki's approval, the admins' daily
-- digest and reminders for unfinished stores.
--
-- * Live switch: a store is Live, or off as Maintenance / Coming soon /
--   Restocking, with an optional note and "back on" date. Buyers see the
--   matching page; checkout and Market close while it is off.
-- * Approval: a new store starts Pending. Its team sets it up and uses the
--   dashboard as normal, but buyers only see it once a Woriki admin approves
--   it. Stores that already exist are approved.
-- * A store is open to buyers only when it is finished (3 products, WhatsApp,
--   town), approved, switched to Live and not on hold.
-- * Admins get one digest email a day instead of one per store, so thousands
--   of sign-ups stay manageable; the Approvals page does the rest.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.merchants
  add column store_mode  text not null default 'live' check (store_mode in ('live', 'maintenance', 'coming_soon', 'restocking')),
  add column mode_note   text check (length(mode_note) <= 160),
  add column mode_until  date,
  add column approval    text not null default 'pending' check (approval in ('pending', 'approved', 'declined')),
  add column approval_note text check (length(approval_note) <= 500),
  add column approved_at timestamptz,
  add column approved_by uuid references auth.users (id) on delete set null;

-- Every store that exists today keeps going.
update public.merchants set approval = 'approved', approved_at = now();

-- The owner switches the store on and off; only Woriki sets approval (no grant).
grant update (store_mode, mode_note, mode_until) on public.merchants to authenticated;
create index on public.merchants (approval, created_at) where approval <> 'approved';

-- ---------------------------------------------------------------------------
-- Finished, ready, and what buyers see when it is not open
-- ---------------------------------------------------------------------------
-- Finished: what the seller must do (3 products on sale, WhatsApp, town).
create function public.store_finished(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants m
                  where m.id = p_merchant and m.whatsapp_phone is not null and nullif(trim(m.city), '') is not null)
     and (select count(*) from (
            select 1 from public.products p
             where p.merchant_id = p_merchant and p.is_active and p.archived_at is null
               and exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active)
             limit 3) s) >= 3
$$;

-- Open to buyers: finished, approved, switched to Live and not on hold.
create or replace function public.store_ready(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants m
                  where m.id = p_merchant and m.status = 'active' and m.approval = 'approved' and m.store_mode = 'live')
     and public.store_finished(p_merchant)
$$;

-- Why buyers cannot shop right now (null when they can). Waiting for approval
-- looks like "coming soon" to buyers: they are never told about reviews or holds.
create function public.store_closed_reason(p_merchant uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when m.status = 'suspended' then 'break'
    when m.store_mode <> 'live' then m.store_mode
    when m.approval <> 'approved' then 'coming_soon'
    when not public.store_finished(m.id) then 'opening_soon'
  end
  from public.merchants m where m.id = p_merchant
$$;

drop function public.storefront_merchant(text);
create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int,
               qty_unlocks_wholesale boolean, socials jsonb, storefront jsonb, banner_path text,
               plan text, kind text, city text, tagline text, locations jsonb, ready boolean, is_member boolean, status text,
               woriki_delivery boolean, verified boolean,
               closed text, mode_note text, mode_until date, approval text)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, m.logo_path, m.market, m.whatsapp_phone, m.hold_minutes, m.qty_unlocks_wholesale,
         m.socials, m.storefront, m.banner_path, m.plan, m.kind, m.city, m.tagline,
         coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'area', l.area, 'address', l.address,
                    'phone', l.phone, 'hours', l.hours, 'pickup', l.pickup) order by l.sort_order, l.created_at)
                     from public.merchant_locations l where l.merchant_id = m.id), '[]'::jsonb),
         public.store_ready(m.id),
         auth.uid() is not null and public.is_member(m.id),
         m.status,
         public.woriki_delivery_on(m.id),
         public.merchant_verified(m.payments),
         public.store_closed_reason(m.id),
         case when m.store_mode <> 'live' then m.mode_note end,
         case when m.store_mode <> 'live' then m.mode_until end,
         -- The review itself is the team's business only.
         case when auth.uid() is not null and public.is_member(m.id) then m.approval end
    from public.merchants m
   where m.slug = p_merchant_slug and (m.status <> 'banned' or public.is_platform_admin())
$$;

-- ---------------------------------------------------------------------------
-- Approvals (Woriki Control)
-- ---------------------------------------------------------------------------
-- Approval changes go through the same audited store change, so undo works.
create or replace function public.admin_apply_store(p_id uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.merchants set
    status            = case when p ? 'status' then p ->> 'status' else status end,
    status_reason     = case when p ? 'status_reason' then p ->> 'status_reason' else status_reason end,
    status_changed_at = case when p ? 'status' then now() else status_changed_at end,
    plan              = case when p ? 'plan' then p ->> 'plan' else plan end,
    pro_until         = case when p ? 'pro_until' then (p ->> 'pro_until')::timestamptz else pro_until end,
    enterprise        = case when p ? 'enterprise' then (p ->> 'enterprise')::boolean else enterprise end,
    listed            = case when p ? 'listed' then (p ->> 'listed')::boolean else listed end,
    featured_until    = case when p ? 'featured_until' then (p ->> 'featured_until')::timestamptz else featured_until end,
    delivery_mode     = case when p ? 'delivery_mode' then p ->> 'delivery_mode' else delivery_mode end,
    approval          = case when p ? 'approval' then p ->> 'approval' else approval end,
    approval_note     = case when p ? 'approval_note' then p ->> 'approval_note' else approval_note end,
    approved_at       = case when p ? 'approved_at' then (p ->> 'approved_at')::timestamptz else approved_at end,
    approved_by       = case when p ? 'approved_by' then (p ->> 'approved_by')::uuid else approved_by end
  where id = p_id;
end $$;

-- The queue: finished stores first (they are ready to look at), oldest first.
create function public.admin_approvals(p_state text default 'pending', p_finished boolean default null, p_search text default null,
                                       p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'counts', jsonb_build_object(
      'pending', (select count(*) from public.merchants where approval = 'pending' and status <> 'banned'),
      'pending_finished', (select count(*) from public.merchants m where m.approval = 'pending' and m.status <> 'banned' and public.store_finished(m.id)),
      'declined', (select count(*) from public.merchants where approval = 'declined')),
    'rows', coalesce((select jsonb_agg(r order by r.finished desc, r.created_at) from (
      select m.id, m.name, m.slug, m.created_at, m.city, m.market, m.kind, m.whatsapp_phone, m.approval, m.approval_note, m.status,
             public.store_finished(m.id) as finished,
             (select count(*)::int from public.products p where p.merchant_id = m.id and p.is_active and p.archived_at is null) as products,
             (select u.email from public.merchant_members mm join auth.users u on u.id = mm.user_id
               where mm.merchant_id = m.id and mm.role = 'owner' limit 1) as owner_email
        from public.merchants m
       where m.approval = coalesce(p_state, 'pending') and m.status <> 'banned'
         and (p_finished is null or public.store_finished(m.id) = p_finished)
         and (v_q is null or m.name ilike '%' || v_q || '%' or m.slug ilike '%' || v_q || '%')
       order by public.store_finished(m.id) desc, m.created_at
       limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)) r), '[]'::jsonb));
end $$;

-- Approve or decline one store or many at once. Each store gets its own
-- logged (undoable) change, an email and a notice in its dashboard.
create function public.admin_set_approval(p_ids uuid[], p_decision text, p_note text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid; v_name text; v_before jsonb; v_after jsonb; v_n int := 0;
  v_note text := nullif(left(trim(coalesce(p_note, '')), 500), '');
  v_keys text[] := array['approval', 'approval_note', 'approved_at', 'approved_by'];
begin
  perform public.admin_guard();
  if p_decision not in ('approved', 'declined', 'pending') then raise exception 'bad_decision' using errcode = '22023'; end if;
  if p_decision = 'declined' and v_note is null then raise exception 'reason_required' using errcode = '22023'; end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 100 then raise exception 'bad_selection' using errcode = '22023'; end if;
  foreach v_id in array p_ids loop
    select name into v_name from public.merchants where id = v_id for update;
    if not found then continue; end if;
    v_before := public.admin_store_fields(v_id, v_keys);
    if v_before ->> 'approval' = p_decision then continue; end if;
    perform public.admin_apply_store(v_id, jsonb_build_object(
      'approval', p_decision,
      'approval_note', case when p_decision = 'approved' then null else v_note end,
      'approved_at', case when p_decision = 'approved' then now() end,
      'approved_by', case when p_decision = 'approved' then auth.uid() end));
    v_after := public.admin_store_fields(v_id, v_keys);
    perform public.admin_log('store.update', 'store', v_id::text,
      v_name || ': approval ' || coalesce(v_before ->> 'approval', '—') || ' → ' || p_decision, v_before, v_after, v_note, true);
    if p_decision = 'approved' then
      perform public.enqueue_notification('store_approved', 'approved:' || v_id || ':' || extract(epoch from now())::bigint, v_id, null, null, null, '{}'::jsonb);
      perform public.notify_store(v_id, 'Your store is approved',
        'Woriki has approved your store. When it is finished and switched to Live, buyers can shop and it can be listed on Woriki Market.', 'info', '/app', 'Open dashboard');
    elsif p_decision = 'declined' then
      perform public.enqueue_notification('store_declined', 'declined:' || v_id || ':' || extract(epoch from now())::bigint, v_id, null, null, null,
        jsonb_build_object('reason', v_note));
      perform public.notify_store(v_id, 'Your store was not approved yet', 'Reason: ' || v_note || ' Fix it and email support@woriki.app to look again.', 'warning', null, null);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Emails: new kinds, who gets them
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest'));

create or replace function public.claim_notifications(p_limit int default 20)
returns table (id bigint, kind text, recipients text[], data jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with picked as (
    select n.* from public.notifications n
     where n.status = 'queued' and n.attempts < 5
     order by n.created_at
     limit p_limit
     for update skip locked
  ), bumped as (
    update public.notifications n set attempts = n.attempts + 1 from picked where n.id = picked.id returning n.id
  )
  select p.id, p.kind,
    case
      when p.to_email is not null then array[p.to_email]
      when p.kind in ('order_update', 'wholesale_approved') then
        array_remove(array[(select coalesce(c.email, u.email) from public.customers c left join auth.users u on u.id = c.user_id where c.id = p.customer_id)], null)
      when p.kind in ('new_order', 'wholesale_request', 'low_stock', 'daily_summary', 'pro_ending', 'pro_ended') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and u.email is not null)
      when p.kind in ('referral_joined', 'referral_reward', 'trial_started', 'trial_ending', 'trial_ended',
                      'store_approved', 'store_declined', 'finish_store') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and mm.role = 'owner' and u.email is not null)
      else array[]::text[]
    end,
    p.data || jsonb_build_object(
      'store', (select jsonb_build_object('name', m.name, 'slug', m.slug) from public.merchants m where m.id = p.merchant_id),
      'customer', (select jsonb_build_object('name', c.name, 'business', c.business_name, 'phone', c.phone) from public.customers c where c.id = p.customer_id),
      'order', (select jsonb_build_object(
          'reference', o.reference, 'tracking_token', o.tracking_token, 'subtotal_kobo', o.subtotal_kobo, 'delivery_fee_kobo', o.delivery_fee_kobo, 'courier', o.delivery ->> 'courier', 'channel', o.channel,
          'items', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.name, 'label', v.label, 'quantity', oi.quantity, 'unit_price_kobo', oi.unit_price_kobo) order by pr.name), '[]'::jsonb)
                      from public.order_items oi join public.product_variants v on v.id = oi.variant_id join public.products pr on pr.id = v.product_id
                     where oi.order_id = o.id))
        from public.orders o where o.id = p.order_id)
    )
  from picked p;
end $$;

-- What a store still needs, for reminders and the dashboard.
create function public.store_missing(p_merchant uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when (select count(*) from (select 1 from public.products p where p.merchant_id = m.id and p.is_active and p.archived_at is null
                 and exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active) limit 3) s) < 3 then 'products' end,
    case when m.whatsapp_phone is null then 'whatsapp' end,
    case when nullif(trim(m.city), '') is null then 'town' end], null)
  from public.merchants m where m.id = p_merchant
$$;

-- Unfinished stores: a reminder 1, 3 and 7 days after they were made.
create function public.enqueue_finish_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0; v_days int;
begin
  for r in select m.id, m.created_at from public.merchants m
            where m.status = 'active' and m.approval <> 'declined'
              and m.created_at > now() - interval '8 days' and m.created_at < now() - interval '20 hours'
              and not public.store_finished(m.id) loop
    v_days := (now()::date - (r.created_at at time zone 'Africa/Lagos')::date);
    if v_days in (1, 3, 7) then
      perform public.enqueue_notification('finish_store', 'finish:' || r.id || ':' || v_days, r.id, null, null, null,
        jsonb_build_object('missing', to_jsonb(public.store_missing(r.id)), 'days', v_days));
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end $$;

-- One digest a day for each admin: what is waiting and what happened.
create function public.enqueue_admin_digest() returns int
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
    'on_hold', (select count(*) from public.merchants where status = 'suspended'));
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('admin_digest', 'digest:' || v_day || ':' || a.id, null, null, null, a.email, v_data);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('woriki-admin-digest', '0 7 * * *', 'select public.enqueue_admin_digest()');        -- 08:00 Lagos
    perform cron.schedule('woriki-finish-reminders', '0 9 * * *', 'select public.enqueue_finish_reminders()'); -- 10:00 Lagos
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.store_finished(uuid), public.store_closed_reason(uuid), public.storefront_merchant(text),
  public.admin_approvals(text, boolean, text, int, int), public.admin_set_approval(uuid[], text, text),
  public.store_missing(uuid), public.enqueue_finish_reminders(), public.enqueue_admin_digest()
  from public, anon, authenticated;
grant execute on function public.storefront_merchant(text) to anon, authenticated, service_role;
grant execute on function public.admin_approvals(text, boolean, text, int, int), public.admin_set_approval(uuid[], text, text) to authenticated;
grant execute on function public.store_finished(uuid), public.store_closed_reason(uuid), public.store_missing(uuid),
  public.enqueue_finish_reminders(), public.enqueue_admin_digest() to service_role;
