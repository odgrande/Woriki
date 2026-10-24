-- Buyer accounts by email, a finished store before selling, and verified sellers.
--
-- * A buyer's account is their email. Every order carries the email typed at
--   checkout, so a guest who later signs in with that email (an emailed code
--   proves it is theirs) finds the order in "My account". Signed in or not,
--   each completed order is on an account.
-- * Checkout can tell a returning buyer "there is an account on this email
--   here" and offer sign-in. Asked by store, paid orders only, and a limited
--   number of times per connection.
-- * A store sells online only when it is finished: 3 products on sale, a
--   WhatsApp number for buyers and couriers, and the city it sends from.
-- * Verified: the owner has passed the identity check on the payment
--   provider's own secure page (payouts active). Only then can money be
--   withdrawn. Woriki never sees or stores the ID number itself.

-- ---------------------------------------------------------------------------
-- The email on each order
-- ---------------------------------------------------------------------------
alter table public.orders add column buyer_email text
  check (buyer_email is null or (buyer_email = lower(buyer_email) and buyer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(buyer_email) <= 120));
create index on public.orders (buyer_email, merchant_id) where buyer_email is not null;

create or replace function public.set_buyer_email(p_order_reference text, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(trim(p_email));
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 120 then return; end if;
  update public.orders set buyer_email = v_email where reference = p_order_reference;
  update public.customers c set email = v_email
    from public.orders o where o.reference = p_order_reference and c.id = o.customer_id and c.email is null;
end $$;

-- The signed-in person's email, once they have proved it is theirs.
create function public.my_verified_email() returns text
language sql stable security definer set search_path = '' as $$
  select lower(u.email) from auth.users u
   where u.id = auth.uid() and u.email is not null and u.email_confirmed_at is not null
$$;

-- My orders: placed while signed in (as before), or placed with my email.
create or replace function public.my_orders()
returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as uid, public.my_verified_email() as email)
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
  from me, public.orders o
  join public.customers c on c.id = o.customer_id
  join public.merchants m on m.id = o.merchant_id
  where me.uid is not null
    and ((c.user_id = me.uid and (c.linked_at is null or o.created_at >= c.linked_at))
         or (me.email is not null and o.buyer_email = me.email))
$$;

-- ---------------------------------------------------------------------------
-- Checkout: "there is an account on this email here"
-- ---------------------------------------------------------------------------
create table public.account_hint_log (
  ip_hash    text not null,
  created_at timestamptz not null default now()
);
create index on public.account_hint_log (ip_hash, created_at);
alter table public.account_hint_log enable row level security;  -- no policies: nobody reads it through the API

create function public.store_account_hint(p_merchant_slug text, p_email text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text := coalesce(v_headers->>'cf-connecting-ip', split_part(v_headers->>'x-forwarded-for', ',', 1), '');
  v_hash text;
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return false; end if;
  -- 20 questions per connection per 10 minutes: enough for typing, too few to trawl.
  v_hash := encode(sha256(convert_to('woriki-hint:' || v_ip, 'UTF8')), 'hex');
  if (select count(*) from public.account_hint_log where ip_hash = v_hash and created_at > now() - interval '10 minutes') >= 20 then
    return false;
  end if;
  insert into public.account_hint_log (ip_hash) values (v_hash);
  return exists (
    select 1 from public.orders o join public.merchants m on m.id = o.merchant_id
     where m.slug = p_merchant_slug and o.buyer_email = v_email
       and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered', 'refund_due', 'refunded'));
end $$;

-- A signed-in buyer's details from their last order here, to fill checkout on a new phone.
create function public.my_checkout_details(p_merchant_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with me as (select auth.uid() as uid, public.my_verified_email() as email)
  select jsonb_build_object('name', c.name, 'phone', c.phone, 'delivery', o.delivery)
    from me, public.orders o
    join public.customers c on c.id = o.customer_id
    join public.merchants m on m.id = o.merchant_id
   where me.uid is not null and m.slug = p_merchant_slug
     and ((c.user_id = me.uid and (c.linked_at is null or o.created_at >= c.linked_at))
          or (me.email is not null and o.buyer_email = me.email))
   order by o.created_at desc
   limit 1
$$;

-- Old hints are only a rate count.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('tidy-account-hints', '17 * * * *',
      'delete from public.account_hint_log where created_at < now() - interval ''1 hour''');
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- A finished store before selling
-- ---------------------------------------------------------------------------
create or replace function public.store_ready(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants m
                  where m.id = p_merchant and m.status = 'active'
                    and m.whatsapp_phone is not null                 -- buyers and couriers can reach the store
                    and nullif(trim(m.city), '') is not null)        -- where it sends from
     and (select count(*) from (
            select 1 from public.products p
             where p.merchant_id = p_merchant and p.is_active and p.archived_at is null
               and exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active)
             limit 3) s) >= 3
$$;

-- ---------------------------------------------------------------------------
-- Verified sellers
-- ---------------------------------------------------------------------------
-- The payment provider turns payouts on only after the owner's identity check.
create function public.merchant_verified(p jsonb) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p->>'payouts', '') = 'active'
$$;

drop function public.storefront_merchant(text);
create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int,
               qty_unlocks_wholesale boolean, socials jsonb, storefront jsonb, banner_path text,
               plan text, kind text, city text, tagline text, locations jsonb, ready boolean, is_member boolean, status text,
               woriki_delivery boolean, verified boolean)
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
         public.merchant_verified(m.payments)
    from public.merchants m
   where m.slug = p_merchant_slug and (m.status <> 'banned' or public.is_platform_admin())
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------
revoke all on function public.my_verified_email(), public.store_account_hint(text, text), public.my_checkout_details(text),
  public.merchant_verified(jsonb), public.storefront_merchant(text), public.my_orders()
  from public, anon, authenticated;
grant execute on function public.store_account_hint(text, text), public.storefront_merchant(text), public.merchant_verified(jsonb)
  to anon, authenticated, service_role;
grant execute on function public.my_orders(), public.my_checkout_details(text) to authenticated, service_role;
grant execute on function public.my_verified_email() to service_role;
grant all on public.account_hint_log to service_role;

select 'migration 30 ok' as done;
