-- Woriki Market lists verified stores only.
--
-- Verified means the owner passed the payment provider's identity check
-- (payouts active), or a Woriki admin checked the owner's ID or CAC papers
-- and marked the store verified in Woriki Control (logged, undoable). Until
-- Bachs payouts open, the second way is how stores get verified.

alter table public.merchants
  add column verified_at timestamptz,
  add column verified_by uuid references auth.users (id) on delete set null;

create function public.store_verified(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select public.merchant_verified(m.payments) or m.verified_at is not null from public.merchants m where m.id = p_merchant), false)
$$;

-- Listing on Market needs verification (Woriki itself is never stopped).
create function public.guard_market_listing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.plan_exempt() then return new; end if;
  if new.listed and not coalesce(old.listed, false) and not public.store_verified(new.id) then
    raise exception 'verify_to_list' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger guard_market_listing before update of listed on public.merchants
  for each row execute function public.guard_market_listing();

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
    approved_by       = case when p ? 'approved_by' then (p ->> 'approved_by')::uuid else approved_by end,
    verified_at       = case when p ? 'verified_at' then (p ->> 'verified_at')::timestamptz else verified_at end,
    verified_by       = case when p ? 'verified_by' then (p ->> 'verified_by')::uuid else verified_by end
  where id = p_id;
end $$;

-- Woriki Control: mark a store verified (after checking its papers), or take it back.
create function public.admin_set_verified(p_id uuid, p_on boolean, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_name text; v_before jsonb; v_after jsonb; v_keys text[] := array['verified_at', 'verified_by'];
begin
  perform public.admin_guard();
  select name into v_name from public.merchants where id = p_id for update;
  if not found then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  v_before := public.admin_store_fields(p_id, v_keys);
  perform public.admin_apply_store(p_id, jsonb_build_object(
    'verified_at', case when p_on then now() end, 'verified_by', case when p_on then auth.uid() end));
  v_after := public.admin_store_fields(p_id, v_keys);
  if p_on then
    perform public.notify_store(p_id, 'Your store is verified',
      'Woriki checked your details: your store now shows the verified badge and can be listed on Woriki Market.', 'info', '/app/grow', 'List on Market');
  end if;
  return public.admin_log('store.update', 'store', p_id::text,
    v_name || ': ' || case when p_on then 'verified by Woriki' else 'verification removed' end, v_before, v_after, p_reason, true);
end $$;

drop function public.storefront_merchant(text);
create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int,
               qty_unlocks_wholesale boolean, socials jsonb, storefront jsonb, banner_path text,
               plan text, kind text, city text, tagline text, locations jsonb, ready boolean, is_member boolean, status text,
               woriki_delivery boolean, verified boolean,
               closed text, mode_note text, mode_until date, approval text)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, m.logo_path, m.market, m.whatsapp_phone, m.hold_minutes, m.qty_unlocks_wholesale,
         public.shown_socials(m.id), m.storefront, m.banner_path, m.plan, m.kind, m.city, m.tagline,
         coalesce((select jsonb_agg(jsonb_build_object('name', l.name, 'area', l.area, 'address', l.address,
                    'phone', l.phone, 'hours', l.hours, 'pickup', l.pickup) order by l.sort_order, l.created_at)
                     from public.merchant_locations l where l.merchant_id = m.id), '[]'::jsonb),
         public.store_ready(m.id),
         auth.uid() is not null and public.is_member(m.id),
         m.status,
         public.woriki_delivery_on(m.id),
         public.store_verified(m.id),
         public.store_closed_reason(m.id),
         case when m.store_mode <> 'live' then m.mode_note end,
         case when m.store_mode <> 'live' then m.mode_until end,
         -- The review itself is the team's business only.
         case when auth.uid() is not null and public.is_member(m.id) then m.approval end
    from public.merchants m
   where m.slug = p_merchant_slug and (m.status <> 'banned' or public.is_platform_admin())
$$;
revoke all on function public.storefront_merchant(text) from public;
grant execute on function public.storefront_merchant(text) to anon, authenticated, service_role;

drop function public.market_directory();
create function public.market_directory()
returns table (slug text, name text, logo_path text, market text, city text, kind text, category text, tagline text,
               products int, paid_orders_90d int, delivered_90d int, featured boolean, is_example boolean,
               locations int, joined timestamptz, verified boolean, wholesale_only boolean)
language sql stable security definer set search_path = '' as $$
  select m.slug, m.name, m.logo_path, m.market, m.city, m.kind, m.category, m.tagline,
         (select count(*)::int from public.products p where p.merchant_id = m.id and p.is_active),
         (select count(*)::int from public.orders o where o.merchant_id = m.id and o.paid_at > now() - interval '90 days'),
         (select count(distinct e.order_id)::int from public.order_events e
            where e.merchant_id = m.id and e.status = 'delivered' and e.created_at > now() - interval '90 days'),
         coalesce(m.featured_until > now(), false),
         m.is_example,
         (select count(*)::int from public.merchant_locations l where l.merchant_id = m.id),
         m.created_at,
         true,
         m.kind = 'wholesale'
    from public.merchants m
   where m.listed and public.store_ready(m.id) and public.store_verified(m.id)
   order by 12 desc, 10 desc, 11 desc, m.created_at
   limit 500
$$;

revoke all on function public.store_verified(uuid), public.guard_market_listing(), public.admin_set_verified(uuid, boolean, text), public.market_directory()
  from public, anon, authenticated;
grant execute on function public.store_verified(uuid) to authenticated, service_role;
grant execute on function public.admin_set_verified(uuid, boolean, text) to authenticated;
grant execute on function public.market_directory() to anon, authenticated, service_role;

select 'migration 36 ok' as done;
