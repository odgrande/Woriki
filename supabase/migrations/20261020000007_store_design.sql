-- Store design: how a merchant's store looks to buyers, and which products
-- lead. Layout settings are a small JSON object the app validates; the
-- database only bounds its shape and size.

alter table public.merchants
  add column storefront jsonb not null default '{}'::jsonb
    check (jsonb_typeof(storefront) = 'object' and length(storefront::text) < 4000),
  add column banner_path text;

alter table public.products
  add column featured boolean not null default false,
  add column sort_order int not null default 0;

grant update (storefront, banner_path) on public.merchants to authenticated;
grant insert (featured, sort_order), update (featured, sort_order) on public.products to authenticated;

-- The store header now carries the design and banner.
drop function public.storefront_merchant(text);
create function public.storefront_merchant(p_merchant_slug text)
returns table (name text, slug text, logo_path text, market text, whatsapp_phone text, hold_minutes int,
               qty_unlocks_wholesale boolean, socials jsonb, storefront jsonb, banner_path text)
language sql stable security definer set search_path = '' as $$
  select m.name, m.slug, m.logo_path, m.market, m.whatsapp_phone, m.hold_minutes, m.qty_unlocks_wholesale,
         m.socials, m.storefront, m.banner_path
    from public.merchants m where m.slug = p_merchant_slug
$$;
revoke all on function public.storefront_merchant(text) from public;
grant execute on function public.storefront_merchant(text) to anon, authenticated, service_role;

-- The catalogue now says which products are featured and their manual order.
drop function public.storefront_catalog(text);
create function public.storefront_catalog(p_merchant_slug text)
returns table (
  product_id uuid, product_name text, description text, wholesale_moq int,
  featured boolean, sort_order int, product_created_at timestamptz,
  variant_id uuid, sku text, label text, options jsonb, swatch_hex text, image_path text,
  retail_price_kobo bigint, wholesale_price_kobo bigint, available int, you_are_wholesaler boolean
)
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.merchants where slug = p_merchant_slug),
       me as (
         select coalesce(bool_or(c.wholesale_status = 'approved'), false) as w
           from public.customers c, m
          where c.merchant_id = m.id and auth.uid() is not null and c.user_id = auth.uid()
       )
  select p.id, p.name, p.description, p.wholesale_moq,
         p.featured, p.sort_order, p.created_at,
         v.id, v.sku, v.label, v.options, v.swatch_hex, v.image_path,
         v.retail_price_kobo,
         case when me.w or m.qty_unlocks_wholesale then v.wholesale_price_kobo end,
         greatest(v.stock_on_hand - v.stock_reserved, 0),
         me.w
    from m
    join public.products p on p.merchant_id = m.id and p.is_active
    join public.product_variants v on v.product_id = p.id and v.is_active
    cross join me
   order by p.featured desc, p.sort_order, p.created_at desc, p.id, v.sku
$$;
revoke all on function public.storefront_catalog(text) from public;
grant execute on function public.storefront_catalog(text) to anon, authenticated, service_role;
