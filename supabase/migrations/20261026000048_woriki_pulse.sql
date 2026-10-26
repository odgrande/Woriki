-- The live line in the site header: how many stores are open on Woriki and
-- how many orders were paid today (Lagos time). Totals only, never a store's
-- own figures, so anyone may read it. The site shows it once the numbers
-- mean something (see LivePulse); until then it shows the market clock.

create or replace function public.woriki_pulse() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'stores_open', (select count(*)::int from public.merchants m
                     where not m.is_example and m.deleted_at is null and public.store_ready(m.id)),
    'orders_today', (select count(*)::int from public.orders o
                      where o.paid_at >= (date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos')
                        and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered')))
$$;

revoke all on function public.woriki_pulse() from public;
grant execute on function public.woriki_pulse() to anon, authenticated, service_role;

select 'migration 48 ok' as done;
