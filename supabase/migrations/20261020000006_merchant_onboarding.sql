-- Merchant sign-in and onboarding, wholesaler registration, product photos.

alter table public.merchants
  add column market text check (length(market) <= 80),
  add column created_by uuid references auth.users (id) on delete set null;

-- When a signed-in buyer was linked to a customer record. A buyer only ever
-- sees orders placed after that moment, so claiming a phone number never
-- reveals someone else's earlier orders.
alter table public.customers add column linked_at timestamptz;

-- Reserved paths that must never become store links.
create function public.slug_is_reserved(p text) returns boolean
language sql immutable as $$
  select p = any (array['app','admin','api','login','logout','s','t','faq','contact','terms','privacy',
                        'cookies','updates','help','support','woriki','store','stores','www','mail','rss'])
$$;

-- "Ada's Bead House" -> "adas-bead-house". Free to call; does not reserve.
create function public.suggest_slug(p_name text) returns text
language sql stable security definer set search_path = '' as $$
  with base as (
    select left(trim(both '-' from regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g')), 36) as b
  ), candidates as (
    select case when n = 0 then b else b || '-' || n end as s, n
      from base, generate_series(0, 50) n
     where length(b) >= 3
  )
  select s from candidates
   where not public.slug_is_reserved(s)
     and not exists (select 1 from public.merchants m where m.slug = s)
   order by n limit 1
$$;

-- Signed-in user creates a store and becomes its owner.
create function public.create_merchant(p_name text, p_slug text, p_whatsapp text default null, p_market text default null)
returns public.merchants
language plpgsql security definer set search_path = '' as $$
declare
  v_merchant public.merchants;
  v_owned int;
  v_slug text := lower(trim(p_slug));
begin
  if auth.uid() is null then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  select count(*) into v_owned from public.merchant_members where user_id = auth.uid() and role = 'owner';
  if v_owned >= 3 then
    raise exception 'too_many_stores' using errcode = 'P0001';
  end if;
  if v_slug !~ '^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$' then
    raise exception 'invalid_slug' using errcode = '22023';
  end if;
  if length(trim(coalesce(p_name, ''))) < 2 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if public.slug_is_reserved(v_slug) then
    raise exception 'slug_taken' using errcode = '23505';
  end if;
  begin
    insert into public.merchants (slug, name, whatsapp_phone, market, created_by)
    values (v_slug, trim(p_name), nullif(public.normalise_phone(p_whatsapp), ''), nullif(trim(p_market), ''), auth.uid())
    returning * into v_merchant;
  exception when unique_violation then
    raise exception 'slug_taken' using errcode = '23505';
  end;
  insert into public.merchant_members (merchant_id, user_id, role) values (v_merchant.id, auth.uid(), 'owner');
  return v_merchant;
end $$;

-- Signed-in buyer asks a store for wholesale prices. The merchant approves.
create function public.register_wholesaler(p_merchant_slug text, p_name text, p_phone text, p_business text)
returns public.customers
language plpgsql security definer set search_path = '' as $$
declare
  v_merchant_id uuid;
  v_customer public.customers;
  v_phone text := public.normalise_phone(p_phone);
begin
  if auth.uid() is null then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  select id into v_merchant_id from public.merchants where slug = p_merchant_slug;
  if not found then
    raise exception 'merchant_not_found' using errcode = 'P0002';
  end if;

  -- Already registered with this store: update the request.
  select * into v_customer from public.customers where merchant_id = v_merchant_id and user_id = auth.uid();
  if found then
    update public.customers
       set name = trim(p_name), business_name = nullif(trim(p_business), ''),
           wholesale_status = case when wholesale_status = 'approved' then 'approved' else 'pending' end
     where id = v_customer.id returning * into v_customer;
    return v_customer;
  end if;

  -- Same phone used at checkout before: link it. Earlier orders stay hidden
  -- from this account (see linked_at).
  select * into v_customer from public.customers where merchant_id = v_merchant_id and phone = v_phone;
  if found then
    if v_customer.user_id is not null then
      raise exception 'phone_belongs_to_another_account' using errcode = '23505';
    end if;
    update public.customers
       set user_id = auth.uid(), linked_at = now(), name = trim(p_name),
           business_name = nullif(trim(p_business), ''), wholesale_status = 'pending'
     where id = v_customer.id returning * into v_customer;
    return v_customer;
  end if;

  insert into public.customers (merchant_id, user_id, linked_at, name, phone, business_name, wholesale_status)
  values (v_merchant_id, auth.uid(), now(), trim(p_name), v_phone, nullif(trim(p_business), ''), 'pending')
  returning * into v_customer;
  return v_customer;
end $$;

-- Merchant approves or declines a wholesaler.
create function public.decide_wholesaler(p_customer_id uuid, p_approve boolean)
returns public.customers
language plpgsql security definer set search_path = '' as $$
declare
  v_customer public.customers;
begin
  select * into v_customer from public.customers where id = p_customer_id for update;
  if not found or not public.is_member(v_customer.merchant_id) then
    raise exception 'customer_not_found' using errcode = 'P0002';
  end if;
  update public.customers
     set wholesale_status = case when p_approve then 'approved' else 'rejected' end::public.wholesale_status,
         tier = case when p_approve then 'wholesale' else 'retail' end::public.customer_tier
   where id = p_customer_id returning * into v_customer;
  return v_customer;
end $$;

-- Buyers see only orders placed after their account was linked.
drop policy orders_read on public.orders;
create policy orders_read on public.orders for select to authenticated
  using (public.is_member(merchant_id)
         or exists (select 1 from public.customers c
                     where c.id = customer_id and c.user_id = auth.uid()
                       and (c.linked_at is null or orders.created_at >= c.linked_at)));

-- New functions are executable by PUBLIC by default; close them, then grant.
revoke all on function public.slug_is_reserved(text), public.suggest_slug(text),
  public.create_merchant(text, text, text, text), public.register_wholesaler(text, text, text, text),
  public.decide_wholesaler(uuid, boolean) from public, anon, authenticated;

grant update (name, whatsapp_phone, qty_unlocks_wholesale, hold_minutes, max_open_holds, market)
  on public.merchants to authenticated;
grant execute on function public.suggest_slug(text) to anon, authenticated;
grant execute on function public.slug_is_reserved(text) to anon, authenticated;
grant execute on function public.create_merchant(text, text, text, text) to authenticated;
grant execute on function public.register_wholesaler(text, text, text, text) to authenticated;
grant execute on function public.decide_wholesaler(uuid, boolean) to authenticated;
grant execute on all functions in schema public to service_role;

-- Product photos: public to read, writable only by the store's members,
-- under a folder named after the store's id: products/<merchant_id>/...
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('products', 'products', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;

    execute $p$create policy "products read" on storage.objects for select using (bucket_id = 'products')$p$;
    execute $p$create policy "products write by members" on storage.objects for insert to authenticated
      with check (bucket_id = 'products' and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy "products update by members" on storage.objects for update to authenticated
      using (bucket_id = 'products' and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy "products delete by members" on storage.objects for delete to authenticated
      using (bucket_id = 'products' and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- Store logo and the public store header.
alter table public.merchants add column logo_path text;
-- Social handles shown on the store: {"instagram": "adasbeads", "tiktok": ...}
alter table public.merchants add column socials jsonb not null default '{}'::jsonb
  check (jsonb_typeof(socials) = 'object' and length(socials::text) < 1000);
grant update (logo_path, socials) on public.merchants to authenticated;

create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int, qty_unlocks_wholesale boolean, socials jsonb)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, m.logo_path, m.market, m.whatsapp_phone, m.hold_minutes, m.qty_unlocks_wholesale, m.socials
    from public.merchants m where m.slug = p_merchant_slug
$$;
revoke all on function public.storefront_merchant(text) from public;
grant execute on function public.storefront_merchant(text) to anon, authenticated, service_role;

-- Checkout, revised: orders that staff enter for a buyer (WhatsApp, shop)
-- are filed under the buyer's phone, and an approved wholesaler gets
-- wholesale prices because the merchant's own staff vouch for that number.
-- Web checkout is unchanged: wholesale only for a signed-in approved buyer.
create or replace function public.checkout(
  p_merchant_slug text, p_name text, p_phone text, p_items jsonb,
  p_channel public.sales_channel default 'web'
) returns table (order_reference text, tracking_token text, subtotal_kobo bigint, hold_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_merchant_id uuid;
  v_customer    public.customers;
  v_order       public.orders;
  v_wholesaler  boolean := false;
  v_phone       text := public.normalise_phone(p_phone);
begin
  select id into v_merchant_id from public.merchants where slug = p_merchant_slug;
  if not found then
    raise exception 'merchant_not_found' using errcode = 'P0002';
  end if;

  if p_channel <> 'web' then
    if not public.is_member(v_merchant_id) then
      raise exception 'channel_not_allowed' using errcode = '42501';
    end if;
    insert into public.customers (merchant_id, name, phone)
    values (v_merchant_id, trim(p_name), v_phone)
    on conflict (merchant_id, phone) do nothing;
    select * into v_customer from public.customers where merchant_id = v_merchant_id and phone = v_phone;
    v_wholesaler := v_customer.wholesale_status = 'approved';
  else
    if auth.uid() is not null then
      select * into v_customer from public.customers
       where merchant_id = v_merchant_id and user_id = auth.uid();
    end if;
    if v_customer.id is null then
      insert into public.customers (merchant_id, name, phone)
      values (v_merchant_id, trim(p_name), v_phone)
      on conflict (merchant_id, phone) do nothing;
      select * into v_customer from public.customers where merchant_id = v_merchant_id and phone = v_phone;
      -- A signed-in buyer's first order here links this phone to their
      -- account, so the order shows under "My orders". Orders placed with the
      -- phone before this moment stay hidden from the account (linked_at).
      if auth.uid() is not null and v_customer.user_id is null then
        update public.customers set user_id = auth.uid(), linked_at = now()
         where id = v_customer.id returning * into v_customer;
      end if;
    else
      v_wholesaler := v_customer.wholesale_status = 'approved';
    end if;
  end if;

  v_order := public.place_order(v_merchant_id, v_customer.id, p_items, p_channel, v_wholesaler);
  return query select v_order.reference, v_order.tracking_token, v_order.subtotal_kobo, v_order.hold_expires_at;
end $$;
revoke all on function public.checkout(text, text, text, jsonb, public.sales_channel) from public;
grant execute on function public.checkout(text, text, text, jsonb, public.sales_channel) to anon, authenticated, service_role;

-- "My orders" for a signed-in buyer, across every store, with what is needed
-- to track and reorder. Same visibility rule as orders_read (linked_at).
create function public.my_orders()
returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'reference', o.reference, 'tracking_token', o.tracking_token, 'status', o.status,
    'subtotal_kobo', o.subtotal_kobo, 'created_at', o.created_at,
    'merchant', m.name, 'merchant_slug', m.slug,
    'items', (select coalesce(jsonb_agg(jsonb_build_object(
                'variant_id', oi.variant_id, 'quantity', oi.quantity, 'name', p.name, 'label', v.label,
                'unit_price_kobo', oi.unit_price_kobo) order by p.name), '[]'::jsonb)
                from public.order_items oi
                join public.product_variants v on v.id = oi.variant_id
                join public.products p on p.id = v.product_id
               where oi.order_id = o.id)
  ) order by o.created_at desc), '[]'::jsonb)
  from public.orders o
  join public.customers c on c.id = o.customer_id
  join public.merchants m on m.id = o.merchant_id
  where auth.uid() is not null and c.user_id = auth.uid()
    and (c.linked_at is null or o.created_at >= c.linked_at)
$$;
revoke all on function public.my_orders() from public, anon;
grant execute on function public.my_orders() to authenticated, service_role;

-- Staff invites: the owner invites an email; when someone signs in with
-- that email, they join the store as staff.
create table public.merchant_invites (
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  email       text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role        public.member_role not null default 'staff',
  invited_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (merchant_id, email)
);
alter table public.merchant_invites enable row level security;
grant select on public.merchant_invites to authenticated;
grant all on public.merchant_invites to service_role;
create policy invites_member_read on public.merchant_invites for select to authenticated
  using (public.is_member(merchant_id));

create function public.is_owner(p_merchant_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchant_members m
                  where m.merchant_id = p_merchant_id and m.user_id = auth.uid() and m.role = 'owner')
$$;

create function public.invite_staff(p_merchant_id uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_merchant_id) then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  insert into public.merchant_invites (merchant_id, email, invited_by)
  values (p_merchant_id, lower(trim(p_email)), auth.uid())
  on conflict (merchant_id, email) do nothing;
end $$;

create function public.remove_staff(p_merchant_id uuid, p_user_id uuid, p_email text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_merchant_id) then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'cannot_remove_yourself' using errcode = '22023';
  end if;
  delete from public.merchant_members where merchant_id = p_merchant_id and user_id = p_user_id and role = 'staff';
  if p_email is not null then
    delete from public.merchant_invites where merchant_id = p_merchant_id and email = lower(trim(p_email));
  end if;
end $$;

-- Called by the app after sign-in: turns any invites for this email into memberships.
create function public.accept_invites() returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_n int := 0;
begin
  if auth.uid() is null or v_email = '' then return 0; end if;
  insert into public.merchant_members (merchant_id, user_id, role)
  select i.merchant_id, auth.uid(), i.role from public.merchant_invites i where i.email = v_email
  on conflict (merchant_id, user_id) do nothing;
  get diagnostics v_n = row_count;
  delete from public.merchant_invites where email = v_email;
  return v_n;
end $$;

-- Team list for the owner (members' emails live in auth.users).
create function public.store_team(p_merchant_id uuid)
returns table (user_id uuid, email text, role public.member_role, pending boolean)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, m.role, false from public.merchant_members m
    join auth.users u on u.id = m.user_id where m.merchant_id = p_merchant_id and public.is_member(p_merchant_id)
  union all
  select null, i.email, i.role, true from public.merchant_invites i
   where i.merchant_id = p_merchant_id and public.is_member(p_merchant_id)
$$;

revoke all on function public.is_owner(uuid), public.invite_staff(uuid, text), public.remove_staff(uuid, uuid, text),
  public.accept_invites(), public.store_team(uuid) from public, anon;
grant execute on function public.is_owner(uuid), public.invite_staff(uuid, text), public.remove_staff(uuid, uuid, text),
  public.accept_invites(), public.store_team(uuid) to authenticated, service_role;
