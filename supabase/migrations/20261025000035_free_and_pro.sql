-- Free and Pro, as approved by the founders (24 October 2026).
--
--   Free: 15 products on sale, WhatsApp + 1 social account, 1 bundle,
--         1 featured product, the owner alone, 1 shop, the 7pm sales email.
--   Pro:  no product limit, every social account, unlimited bundles, up to
--         8 featured, up to 5 staff (Enterprise: no limit), 5 shops.
--   Orders are never limited.
--
-- Nothing is deleted when a store is over a limit: when Pro ends, extra
-- products, bundles and featured spots are switched off (still saved, the
-- seller picks what to show), and extra social links stay saved but only
-- one shows on the store.

create function public.is_pro(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.plan = 'pro' or m.enterprise from public.merchants m where m.id = p_merchant), false)
$$;

-- Woriki itself (service role, migrations, admin tools) is never limited.
create function public.plan_exempt() returns boolean
language sql stable security definer set search_path = '' as $$
  -- session_user: inside these definer functions current_user is always the owner.
  select public.is_service_role() or session_user in ('postgres', 'supabase_admin') or public.is_platform_admin()
$$;

-- ---------------------------------------------------------------------------
-- Products on sale: Free 15
-- ---------------------------------------------------------------------------
create function public.limit_free_products() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.plan_exempt() or public.is_pro(new.merchant_id) then return new; end if;
  if new.is_active and new.archived_at is null
     and (tg_op = 'INSERT' or not old.is_active or old.archived_at is not null) then
    if (select count(*) from public.products p
         where p.merchant_id = new.merchant_id and p.is_active and p.archived_at is null and p.id <> new.id) >= 15 then
      raise exception 'free_product_limit' using errcode = 'P0001';
    end if;
  end if;
  -- Featured: Free 1, Pro 8.
  if new.featured and (tg_op = 'INSERT' or not old.featured) then
    if (select count(*) from public.products p
         where p.merchant_id = new.merchant_id and p.featured and p.archived_at is null and p.id <> new.id) >= 1 then
      raise exception 'free_featured_limit' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger limit_free_products before insert or update of is_active, archived_at, featured on public.products
  for each row execute function public.limit_free_products();

create function public.limit_pro_featured() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.plan_exempt() or not public.is_pro(new.merchant_id) then return new; end if;
  if new.featured and (tg_op = 'INSERT' or not old.featured)
     and (select count(*) from public.products p where p.merchant_id = new.merchant_id and p.featured and p.archived_at is null and p.id <> new.id) >= 8 then
    raise exception 'featured_limit' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger limit_pro_featured before insert or update of featured on public.products
  for each row execute function public.limit_pro_featured();

-- ---------------------------------------------------------------------------
-- Bundles: Free 1
-- ---------------------------------------------------------------------------
create function public.limit_free_bundles() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.plan_exempt() or public.is_pro(new.merchant_id) then return new; end if;
  if new.is_active and (tg_op = 'INSERT' or not old.is_active)
     and (select count(*) from public.bundles b where b.merchant_id = new.merchant_id and b.is_active and b.id <> new.id) >= 1 then
    raise exception 'free_bundle_limit' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger limit_free_bundles before insert or update of is_active on public.bundles
  for each row execute function public.limit_free_bundles();

-- ---------------------------------------------------------------------------
-- Social accounts: Free WhatsApp + 1
-- ---------------------------------------------------------------------------
create function public.social_count(p jsonb) returns int language sql immutable set search_path = '' as $$
  select count(*)::int from jsonb_each_text(coalesce(p, '{}'::jsonb)) where nullif(trim(value), '') is not null
$$;
create function public.limit_free_socials() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.plan_exempt() or new.plan = 'pro' or new.enterprise then return new; end if;
  -- Saving more than one on Free is refused; a store that came down from Pro may keep (but not grow) its list.
  if new.socials is distinct from old.socials and public.social_count(new.socials) > 1
     and public.social_count(new.socials) > public.social_count(old.socials) then
    raise exception 'free_one_social' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger limit_free_socials before update of socials on public.merchants
  for each row execute function public.limit_free_socials();

-- What the store shows: every account on Pro; on Free the first one, in a fixed order.
create function public.shown_socials(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_pro(m.id) then m.socials else coalesce((
    select jsonb_object_agg(s.key, s.value) from (
      select key, value from jsonb_each(coalesce(m.socials, '{}'::jsonb))
       where nullif(trim(value #>> '{}'), '') is not null
       order by array_position(array['instagram', 'tiktok', 'facebook', 'x', 'youtube', 'snapchat', 'threads'], key) nulls last
       limit 1) s), '{}'::jsonb) end
  from public.merchants m where m.id = p_merchant
$$;

-- ---------------------------------------------------------------------------
-- When Pro ends: switch off what Free does not include (nothing is deleted)
-- ---------------------------------------------------------------------------
create function public.fit_free_plan() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_products int; v_bundles int;
begin
  if (old.plan = 'pro' or old.enterprise) and not (new.plan = 'pro' or new.enterprise) then
    -- Keep the 15 that matter most on sale: featured first, then the newest.
    with keep as (
      select p.id from public.products p where p.merchant_id = new.id and p.is_active and p.archived_at is null
       order by p.featured desc, p.created_at desc limit 15)
    update public.products p set is_active = false
     where p.merchant_id = new.id and p.is_active and p.archived_at is null and p.id not in (select id from keep);
    get diagnostics v_products = row_count;
    with keep as (select p.id from public.products p where p.merchant_id = new.id and p.featured order by p.created_at desc limit 1)
    update public.products p set featured = false where p.merchant_id = new.id and p.featured and p.id not in (select id from keep);
    with keep as (select b.id from public.bundles b where b.merchant_id = new.id and b.is_active order by b.created_at limit 1)
    update public.bundles b set is_active = false where b.merchant_id = new.id and b.is_active and b.id not in (select id from keep);
    get diagnostics v_bundles = row_count;
    if v_products > 0 or v_bundles > 0 then
      perform public.notify_store(new.id, 'Back on Free: some things are switched off',
        concat_ws(' ',
          case when v_products > 0 then v_products || ' products are hidden from your store (Free shows 15). They are still saved: choose which to show in Products.' end,
          case when v_bundles > 0 then v_bundles || ' bundles are switched off (Free has 1).' end,
          'Go Pro to show everything again.'), 'warning', '/app/grow', 'Go Pro');
    end if;
  end if;
  return new;
end $$;
create trigger fit_free_plan after update of plan, enterprise on public.merchants
  for each row execute function public.fit_free_plan();

-- ---------------------------------------------------------------------------
-- Store page, staff invites, the 7pm email
-- ---------------------------------------------------------------------------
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
         public.merchant_verified(m.payments),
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

create or replace function public.invite_staff(p_merchant_id uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_last timestamptz;
begin
  if not public.is_owner(p_merchant_id) then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if v_email = lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'invite_yourself' using errcode = '22023';
  end if;
  if exists (select 1 from public.merchant_members m join auth.users u on u.id = m.user_id
              where m.merchant_id = p_merchant_id and lower(u.email) = v_email) then
    raise exception 'already_member' using errcode = '23505';
  end if;
  -- Staff come with Pro (up to 5) and Enterprise (no limit); Free is the owner alone.
  if not public.is_pro(p_merchant_id) then raise exception 'pro_only_staff' using errcode = '42501'; end if;
  if not (select enterprise from public.merchants where id = p_merchant_id)
     and (select count(*) from public.merchant_members where merchant_id = p_merchant_id and role = 'staff')
       + (select count(*) from public.merchant_invites i where i.merchant_id = p_merchant_id and i.email <> v_email) >= 5 then
    raise exception 'staff_limit' using errcode = '22023';
  end if;
  select created_at into v_last from public.merchant_invites where merchant_id = p_merchant_id and email = v_email;
  if v_last is not null and v_last > now() - interval '10 minutes' then
    raise exception 'invite_just_sent' using errcode = '22023';
  end if;
  insert into public.merchant_invites (merchant_id, email, invited_by)
  values (p_merchant_id, v_email, auth.uid())
  on conflict (merchant_id, email) do update set created_at = now(), invited_by = excluded.invited_by;
end $$;

create or replace function public.enqueue_daily_summaries() returns int language plpgsql security definer set search_path = '' as $$
declare v_n int := 0; r record;
  v_day text := to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD');
  v_from timestamptz := date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos';
begin
  for r in
    select m.id,
      (select count(*) from public.orders o where o.merchant_id = m.id and o.paid_at >= v_from) as orders,
      (select coalesce(sum(o.subtotal_kobo), 0) from public.orders o where o.merchant_id = m.id and o.paid_at >= v_from) as sales,
      (select count(*) from public.orders o where o.merchant_id = m.id and o.status in ('paid', 'packaged')) as to_send,
      (select count(*) from public.product_variants v where v.merchant_id = m.id and v.is_active
          and v.stock_on_hand - v.stock_reserved <= coalesce((m.alerts->>'low_stock_at')::int, 3)) as low,
      (select count(*) from public.customers c where c.merchant_id = m.id and c.wholesale_status = 'pending') as waiting
    from public.merchants m
    -- Every plan gets the 7pm sales email (Free since migration 35).
    where m.status = 'active' and coalesce((m.alerts->>'daily_summary')::boolean, true)
  loop
    perform public.enqueue_notification('daily_summary', 'daily:' || r.id || ':' || v_day, r.id, null, null, null,
      jsonb_build_object('day', v_day, 'orders', r.orders, 'sales_kobo', r.sales, 'to_send', r.to_send,
                         'low', r.low, 'waiting', r.waiting));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.is_pro(uuid), public.plan_exempt(), public.limit_free_products(), public.limit_pro_featured(),
  public.limit_free_bundles(), public.social_count(jsonb), public.limit_free_socials(), public.shown_socials(uuid), public.fit_free_plan()
  from public, anon, authenticated;
grant execute on function public.is_pro(uuid) to authenticated, service_role;
grant execute on function public.shown_socials(uuid), public.social_count(jsonb) to service_role;

select 'migration 35 ok' as done;
