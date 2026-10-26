-- I7: keep data only as long as the Privacy page says. Runs every night.
--
--   * reports and fraud flags: 2 years after they were closed
--   * early-access requests: once the business has its store, or after 12 months
--   * unpaid orders that expired or were cancelled: after 12 months
--     (their items, steps and emails go with them; payment records are untouched)
--   * copies of emails we sent: after 90 days
--   * payout codes once used or expired (1 day later), bank name lookups after 2 days

create or replace function public.purge_old_records() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_reports int; v_early int; v_orders int; v_mail int; v_codes int; v_lookups int;
begin
  if not (public.is_service_role() or current_user in ('postgres', 'supabase_admin')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  delete from public.reports
   where status in ('actioned', 'dismissed') and coalesce(resolved_at, created_at) < now() - interval '2 years';
  get diagnostics v_reports = row_count;

  -- Set up: a store now uses the phone the business gave us (last 10 digits match).
  delete from public.early_access e
   where e.created_at < now() - interval '12 months'
      or exists (select 1 from public.merchants m
                  where m.whatsapp_phone is not null and m.deleted_at is null
                    and right(regexp_replace(m.whatsapp_phone, '\D', '', 'g'), 10) = right(regexp_replace(e.phone, '\D', '', 'g'), 10));
  get diagnostics v_early = row_count;

  delete from public.orders
   where status in ('expired', 'cancelled') and paid_at is null and payment_reference is null
     and created_at < now() - interval '12 months';
  get diagnostics v_orders = row_count;

  delete from public.notifications where status <> 'queued' and created_at < now() - interval '90 days';
  get diagnostics v_mail = row_count;

  delete from public.payout_codes where (used_at is not null or expires_at < now()) and created_at < now() - interval '1 day';
  get diagnostics v_codes = row_count;
  delete from public.payout_lookups where at < now() - interval '2 days';
  get diagnostics v_lookups = row_count;

  return jsonb_build_object('reports', v_reports, 'early_access', v_early, 'orders', v_orders, 'emails', v_mail, 'codes', v_codes, 'lookups', v_lookups);
end $$;

revoke all on function public.purge_old_records() from public, anon, authenticated;
grant execute on function public.purge_old_records() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('woriki-retention') where exists (select 1 from cron.job where jobname = 'woriki-retention');
    perform cron.schedule('woriki-retention', '45 1 * * *', 'select public.purge_old_records()');   -- 2:45am Lagos
  end if;
end $$;

select 'migration 49 ok' as done;
