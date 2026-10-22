-- Try Pro free for 3 days.
-- * Once per store, and once per owner (a second store does not get a second
--   trial), and never for a store that has paid for Pro before.
-- * The trial is ordinary Pro with an end date, so every Pro gate (website,
--   server, database) follows it, and it ends by itself.
-- * Plans are now checked every hour, so a trial ends close to its time.

alter table public.merchants add column pro_trial_used_at timestamptz;

create function public.start_pro_trial(p_merchant uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; v_until timestamptz := now() + interval '3 days';
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant for update;
  if not found then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if m.plan = 'pro' or m.enterprise then raise exception 'already_pro' using errcode = '22023'; end if;
  if m.pro_trial_used_at is not null
     or exists (select 1 from public.plan_payments p where p.merchant_id = m.id and p.status = 'paid')
     or exists (select 1 from public.merchants o
                  join public.merchant_members mo on mo.merchant_id = o.id and mo.role = 'owner'
                 where mo.user_id = auth.uid() and o.pro_trial_used_at is not null) then
    raise exception 'trial_used' using errcode = '22023';
  end if;
  update public.merchants set plan = 'pro', pro_until = v_until, pro_trial_used_at = now() where id = p_merchant;
  return v_until;
end $$;

revoke all on function public.start_pro_trial(uuid) from public, anon, authenticated;
grant execute on function public.start_pro_trial(uuid) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.unschedule('woriki-pro-sweep') where exists (select 1 from cron.job where jobname = 'woriki-pro-sweep');
    perform cron.schedule('woriki-pro-sweep', '15 * * * *', 'select public.sweep_pro_plans()');
  end if;
end $$;
