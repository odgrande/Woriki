-- Woriki Control at scale: lists that stay usable with thousands of stores,
-- accounts, orders and a year of audit log. Every list can be filtered,
-- sorted, searched and paged; the activity feed loads older entries on demand.
-- Also fixes removing the site banner (an empty value was refused).

-- Removing the banner: the website sends no value, which means "no banner".
create or replace function public.admin_set_setting(p_key text, p_value jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  perform public.admin_guard();
  p_value := coalesce(p_value, 'null'::jsonb);
  select value into v_before from public.platform_settings where key = p_key for update;
  if not found then raise exception 'unknown_setting' using errcode = '22023'; end if;
  if p_key = 'site_banner' then
    if not (p_value = 'null'::jsonb or (jsonb_typeof(p_value) = 'object'
            and length(coalesce(p_value ->> 'text', '')) between 1 and 200
            and coalesce(p_value ->> 'level', 'info') in ('info', 'warning'))) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    if p_value <> 'null'::jsonb then
      p_value := jsonb_build_object('text', trim(p_value ->> 'text'), 'level', coalesce(p_value ->> 'level', 'info'));
    end if;
  elsif p_key = 'delivery_markup' then
    if jsonb_typeof(p_value) <> 'object' or jsonb_typeof(p_value -> 'flat_kobo') <> 'number' or jsonb_typeof(p_value -> 'percent') <> 'number'
       or (p_value ->> 'flat_kobo')::numeric not between 0 and 500000 or (p_value ->> 'percent')::numeric not between 0 and 50
       or (p_value ->> 'flat_kobo')::numeric <> trunc((p_value ->> 'flat_kobo')::numeric) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    p_value := jsonb_build_object('flat_kobo', (p_value ->> 'flat_kobo')::bigint, 'percent', (p_value ->> 'percent')::numeric);
  elsif jsonb_typeof(p_value) <> 'boolean' then
    raise exception 'bad_value' using errcode = '22023';
  end if;
  update public.platform_settings set value = p_value, updated_at = now(), updated_by = auth.uid() where key = p_key;
  return public.admin_log('setting', 'setting', p_key, p_key || ': ' || v_before::text || ' → ' || p_value::text,
    jsonb_build_object('value', v_before), jsonb_build_object('value', p_value), null, true);
end $$;

-- Counts for the filter tabs (how many orders are paid, refund due, and so on).
create function public.admin_counts(p_from timestamptz default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'orders', coalesce((select jsonb_object_agg(status, n) from (select status::text, count(*) n from public.orders
                         where p_from is null or created_at >= p_from group by 1) x), '{}'::jsonb),
    'stores', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.merchants
                         where p_from is null or created_at >= p_from group by 1) x), '{}'::jsonb),
    'plans', coalesce((select jsonb_object_agg(plan, n) from (select plan, count(*) n from public.merchants
                         where p_from is null or created_at >= p_from group by 1) x), '{}'::jsonb),
    'users', jsonb_build_object(
       'all', (select count(*) from auth.users where p_from is null or created_at >= p_from),
       'suspended', (select count(*) from public.user_flags where status = 'suspended' and (until is null or until > now())),
       'banned', (select count(*) from public.user_flags where status = 'banned')));
end $$;

-- Activity: newest first, filtered by kind, and older pages by "before".
drop function public.admin_activity(int);
create function public.admin_activity(p_limit int default 50, p_before timestamptz default null, p_kind text default null)
returns table (at timestamptz, kind text, title text, detail text, link text)
language plpgsql stable security definer set search_path = '' as $$
declare n int := least(greatest(p_limit, 1), 200); b timestamptz := coalesce(p_before, 'infinity'::timestamptz);
begin
  perform public.admin_guard();
  return query
  select * from (
    (select m.created_at, 'store'::text, ('New store · ' || m.name), coalesce(m.market, m.city, ''), ('/s/' || m.slug)
       from public.merchants m where (p_kind is null or p_kind = 'store') and m.created_at < b order by m.created_at desc limit n)
    union all
    (select u.created_at, 'user'::text, 'New account'::text, u.email::text, null::text
       from auth.users u where (p_kind is null or p_kind = 'user') and u.created_at < b order by u.created_at desc limit n)
    union all
    (select o.created_at, 'order'::text, ('Order ' || o.reference), (m.name || ' · ₦' || to_char(o.subtotal_kobo / 100, 'FM999,999,999,990')), null::text
       from public.orders o join public.merchants m on m.id = o.merchant_id
      where (p_kind is null or p_kind = 'order') and o.created_at < b order by o.created_at desc limit n)
    union all
    (select o.paid_at, 'payment'::text, ('Paid ' || o.reference), (m.name || ' · ₦' || to_char(coalesce(o.paid_amount_kobo, 0) / 100, 'FM999,999,999,990')), null::text
       from public.orders o join public.merchants m on m.id = o.merchant_id
      where (p_kind is null or p_kind = 'payment') and o.paid_at is not null and o.paid_at < b order by o.paid_at desc limit n)
    union all
    (select e.created_at, 'delivery'::text, (initcap(e.status::text) || ' · ' || o.reference), coalesce(e.courier, e.note, ''), null::text
       from public.order_events e join public.orders o on o.id = e.order_id
      where (p_kind is null or p_kind = 'delivery') and e.status in ('dispatched', 'arrived', 'delivered', 'refund_due') and e.created_at < b
      order by e.created_at desc limit n)
    union all
    (select p.paid_at, 'pro'::text, ('Pro payment · ' || m.name), ('₦' || to_char(p.amount_kobo / 100, 'FM999,999,990') || ' · ' || p.period), null::text
       from public.plan_payments p join public.merchants m on m.id = p.merchant_id
      where (p_kind is null or p_kind = 'pro') and p.status = 'paid' and p.paid_at < b order by p.paid_at desc limit n)
    union all
    (select a.created_at, 'admin'::text, (coalesce(pa.label, 'Admin') || ' · ' || a.action), a.summary, null::text
       from public.admin_audit a left join public.platform_admins pa on pa.user_id = a.admin_id
      where (p_kind is null or p_kind = 'admin') and a.created_at < b order by a.created_at desc limit n)
  ) feed order by 1 desc limit n;
end $$;

-- Audit log: search words, filter by kind of change and date, page through.
drop function public.admin_audit_log(int, int);
create function public.admin_audit_log(p_limit int default 50, p_offset int default 0, p_search text default null,
                                       p_type text default null, p_from timestamptz default null)
returns table (id bigint, admin text, action text, target_type text, target_id text, summary text, reason text,
               undoable boolean, undone_at timestamptz, undo_of bigint, created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return query
  select a.id, coalesce(pa.label, 'Admin'), a.action, a.target_type, a.target_id, a.summary, a.reason,
         a.undoable, a.undone_at, a.undo_of, a.created_at, count(*) over ()
    from public.admin_audit a left join public.platform_admins pa on pa.user_id = a.admin_id
   where (p_type is null or a.target_type = p_type or (p_type = 'undo' and a.action = 'undo'))
     and (p_from is null or a.created_at >= p_from)
     and (q is null or a.summary ilike '%' || q || '%' or coalesce(a.reason, '') ilike '%' || q || '%' or a.action ilike '%' || q || '%')
   order by a.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- Orders: date range and sort.
drop function public.admin_orders(text, text, int, int);
create function public.admin_orders(p_search text default null, p_status text default null, p_limit int default 50, p_offset int default 0,
                                    p_from timestamptz default null, p_sort text default 'new')
returns table (id uuid, reference text, status text, channel text, subtotal_kobo bigint, paid_amount_kobo bigint, created_at timestamptz,
               paid_at timestamptz, store text, store_slug text, customer text, phone text, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), ''); d text := regexp_replace(coalesce(p_search, ''), '[^0-9]', '', 'g');
begin
  perform public.admin_guard();
  return query
  select o.id, o.reference, o.status::text, o.channel::text, o.subtotal_kobo, o.paid_amount_kobo, o.created_at, o.paid_at,
         m.name, m.slug, c.name, c.phone, count(*) over ()
    from public.orders o join public.merchants m on m.id = o.merchant_id join public.customers c on c.id = o.customer_id
   where (p_status is null or o.status::text = p_status)
     and (p_from is null or o.created_at >= p_from)
     and (q is null or o.reference ilike '%' || q || '%' or m.name ilike '%' || q || '%' or c.name ilike '%' || q || '%'
          or (length(d) >= 4 and c.phone like '%' || d || '%'))
   order by case when p_sort = 'amount' then coalesce(o.paid_amount_kobo, o.subtotal_kobo) end desc nulls last,
            case when p_sort = 'old' then o.created_at end asc,
            o.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- Stores: sort by newest, oldest, sales or orders.
drop function public.admin_stores(text, text, text, int, int);
create function public.admin_stores(p_search text default null, p_status text default null, p_plan text default null,
                                    p_limit int default 50, p_offset int default 0, p_sort text default 'new')
returns table (id uuid, slug text, name text, status text, status_reason text, plan text, pro_until timestamptz, enterprise boolean,
               listed boolean, featured_until timestamptz, kind text, market text, city text, created_at timestamptz,
               owner_email text, products int, orders int, sales_kobo bigint, open boolean, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return query
  with base as (
    select m.id, m.slug, m.name, m.status, m.status_reason, m.plan, m.pro_until, m.enterprise, m.listed, m.featured_until,
           m.kind, m.market, m.city, m.created_at,
           (select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id
             where mm.merchant_id = m.id and mm.role = 'owner' order by mm.created_at limit 1) as owner_email,
           (select count(*)::int from public.products p where p.merchant_id = m.id and p.archived_at is null) as products,
           (select count(*)::int from public.orders o where o.merchant_id = m.id) as orders,
           (select coalesce(sum(o.paid_amount_kobo), 0)::bigint from public.orders o
             where o.merchant_id = m.id and o.paid_at is not null and o.status not in ('refund_due', 'refunded')) as sales_kobo
      from public.merchants m
     where (p_status is null or m.status = p_status) and (p_plan is null or m.plan = p_plan)
  ), hit as (
    select * from base b
     where q is null or b.name ilike '%' || q || '%' or b.slug ilike '%' || q || '%' or coalesce(b.owner_email, '') ilike '%' || q || '%'
  )
  select h.id, h.slug, h.name, h.status, h.status_reason, h.plan, h.pro_until, h.enterprise, h.listed, h.featured_until,
         h.kind, h.market, h.city, h.created_at, h.owner_email, h.products, h.orders, h.sales_kobo,
         public.store_ready(h.id), count(*) over ()
    from hit h
   order by case when p_sort = 'sales' then h.sales_kobo end desc nulls last,
            case when p_sort = 'orders' then h.orders end desc nulls last,
            case when p_sort = 'old' then h.created_at end asc,
            h.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- Accounts: sort by newest, oldest or last sign-in.
drop function public.admin_users(text, text, int, int);
create function public.admin_users(p_search text default null, p_status text default null, p_limit int default 50, p_offset int default 0,
                                   p_sort text default 'new')
returns table (id uuid, email text, created_at timestamptz, last_sign_in_at timestamptz, status text, reason text, until timestamptz,
               is_admin boolean, stores text, buyer_orders int, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return query
  with base as (
    select u.id, u.email::text as email, u.created_at, u.last_sign_in_at,
           coalesce(case when f.until is null or f.until > now() then f.status end, 'active') as status, f.reason, f.until
      from auth.users u left join public.user_flags f on f.user_id = u.id
     where (q is null or u.email ilike '%' || q || '%' or u.id::text = q)
  )
  select b.id, b.email, b.created_at, b.last_sign_in_at, b.status, b.reason, b.until,
         exists (select 1 from public.platform_admins a where a.user_id = b.id),
         (select string_agg(m.name, ', ' order by m.name) from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id where mm.user_id = b.id),
         (select count(*)::int from public.orders o join public.customers c on c.id = o.customer_id where c.user_id = b.id),
         count(*) over ()
    from base b
   where p_status is null or b.status = p_status
   order by case when p_sort = 'seen' then b.last_sign_in_at end desc nulls last,
            case when p_sort = 'old' then b.created_at end asc,
            b.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;

-- Lists across all stores stay quick as orders grow.
create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_status_created_idx on public.orders (status, created_at desc);
create index if not exists orders_paid_at_idx on public.orders (paid_at desc) where paid_at is not null;
create index if not exists order_events_created_idx on public.order_events (created_at desc) where status in ('dispatched', 'arrived', 'delivered', 'refund_due');
create index if not exists merchants_created_at_idx on public.merchants (created_at desc);

revoke all on function public.admin_counts(timestamptz), public.admin_activity(int, timestamptz, text),
  public.admin_audit_log(int, int, text, text, timestamptz), public.admin_orders(text, text, int, int, timestamptz, text),
  public.admin_stores(text, text, text, int, int, text), public.admin_users(text, text, int, int, text)
  from public, anon, authenticated;
grant execute on function public.admin_counts(timestamptz), public.admin_activity(int, timestamptz, text),
  public.admin_audit_log(int, int, text, text, timestamptz), public.admin_orders(text, text, int, int, timestamptz, text),
  public.admin_stores(text, text, text, int, int, text), public.admin_users(text, text, int, int, text)
  to authenticated;
