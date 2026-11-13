-- Founders' decisions, 13 Nov 2026.
--
-- 1. Daily payment confirmations without the authenticator code. "Payment received" on an order
--    paid to the store directly, and recording money on an invoice (a debtor paying), work with
--    a normal sign-in again. Nothing leaves the store's account in either: they record money that
--    already came in, and stay undoable and logged. The code stays where money or control can
--    move: payment details after the first 24 hours, the bank account, withdrawals, staff, and
--    deleting the store.
--
-- 2. Woriki Market lists a store once Woriki has reviewed and approved it, as well as a store
--    whose owner is verified (identity checked by the payment provider, or by Woriki). A store paid
--    by direct bank transfer no longer needs a Bachs account to be found. The "Verified" badge shows
--    only on stores that really are verified.

-- ---------------------------------------------------------------- 1. Payment confirmations
do $$
declare r record; def text; fixed text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('confirm_direct_payment', 'record_invoice_payment') loop
    def := pg_get_functiondef(r.oid);
    fixed := regexp_replace(def, '\n\s*perform public\.need_strong_sign_in\(\);', '', 'g');
    fixed := regexp_replace(fixed, '\n\s*perform public\.need_settled_authenticator\(\);', '', 'g');
    if fixed = def then raise exception 'no authenticator check found in %', r.proname; end if;
    execute fixed;
  end loop;
end $$;

-- ---------------------------------------------------------------- 2. Market: reviewed or verified
create or replace function public.market_eligible(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.store_verified(p_merchant)
      or exists (select 1 from public.merchants m where m.id = p_merchant and m.approval = 'approved')
$$;
revoke all on function public.market_eligible(uuid) from public, anon;
grant execute on function public.market_eligible(uuid) to authenticated, service_role;

create or replace function public.guard_market_listing() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.plan_exempt() then return new; end if;
  if new.listed and not coalesce(old.listed, false) and not public.market_eligible(new.id) then
    raise exception 'verify_to_list' using errcode = 'P0001';
  end if;
  return new;
end $$;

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
         public.store_verified(m.id),
         m.kind = 'wholesale'
    from public.merchants m
   where m.listed and public.store_ready(m.id) and public.market_eligible(m.id)
   order by 12 desc, 10 desc, 11 desc, m.created_at
   limit 500
$$;
revoke all on function public.market_directory() from public;
grant execute on function public.market_directory() to anon, authenticated, service_role;
