-- Ready for thousands of stores and buyers.
-- 1. Indexes on every link between tables that had none, so lookups by
--    account ("my stores", "my orders") and clean-ups stay fast as rows grow.
create index if not exists merchants_created_by_idx on public.merchants (created_by);
create index if not exists merchants_referred_by_idx on public.merchants (referred_by);
create index if not exists merchant_members_user_id_idx on public.merchant_members (user_id);
create index if not exists customers_user_id_idx on public.customers (user_id) where user_id is not null;
create index if not exists order_items_variant_id_idx on public.order_items (variant_id);
create index if not exists merchant_invites_invited_by_idx on public.merchant_invites (invited_by);
create index if not exists notifications_customer_id_idx on public.notifications (customer_id);
create index if not exists notifications_merchant_id_idx on public.notifications (merchant_id);
create index if not exists notifications_order_id_idx on public.notifications (order_id);
create index if not exists plan_payments_coupon_id_idx on public.plan_payments (coupon_id);
create index if not exists plan_payments_created_by_idx on public.plan_payments (created_by);
create index if not exists plan_payments_merchant_id_idx on public.plan_payments (merchant_id);

-- 2. The catalogue asks "is this store open?" once, not once per product.
create or replace function public.storefront_catalog(p_merchant_slug text)
returns table (
  product_id uuid, product_name text, description text, wholesale_moq int,
  featured boolean, sort_order int, product_created_at timestamptz,
  variant_id uuid, sku text, label text, options jsonb, swatch_hex text, image_path text,
  retail_price_kobo bigint, wholesale_price_kobo bigint, available int, you_are_wholesaler boolean, is_digital boolean
)
language sql stable security definer set search_path = '' as $$
  with m as materialized (
         select x.id, x.qty_unlocks_wholesale from public.merchants x
          where x.slug = p_merchant_slug
            and (public.store_ready(x.id) or (auth.uid() is not null and public.is_member(x.id)))
       ),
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
         me.w, p.is_digital
    from m
    join public.products p on p.merchant_id = m.id and p.is_active
    join public.product_variants v on v.product_id = p.id and v.is_active
    cross join me
   order by p.featured desc, p.sort_order, p.created_at desc, p.id, v.sku
$$;

-- 3. "Is this store open?" counts at most 3 products instead of all of them.
create or replace function public.store_ready(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select count(*) from (
            select 1 from public.products p
             where p.merchant_id = p_merchant and p.is_active and p.archived_at is null
               and exists (select 1 from public.product_variants v where v.product_id = p.id and v.is_active)
             limit 3) s) >= 3
$$;

-- 4. Old checkout attempts are only needed for 30 minutes; clear them hourly.
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('woriki-clear-checkout-attempts', '17 * * * *',
      'delete from public.checkout_attempts where created_at < now() - interval ''1 day''');
  end if;
end $$;
