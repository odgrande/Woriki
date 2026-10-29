-- A32 Seller birthday emails.
--
-- A seller may give their birthday (day and month only, never the year) when
-- they set up their store or later in Settings. On the day, Woriki emails them
-- a birthday greeting by itself, once a year. 29 February birthdays get theirs
-- on 28 February in other years. Optional, used for nothing else, and each
-- person sees and changes only their own.

create table public.seller_birthdays (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  birth_day   smallint not null check (birth_day between 1 and 31),
  birth_month smallint not null check (birth_month between 1 and 12),
  updated_at  timestamptz not null default now(),
  check (birth_day <= case birth_month when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end)
);
alter table public.seller_birthdays enable row level security;
create policy seller_birthdays_own on public.seller_birthdays for select to authenticated using (user_id = auth.uid());
grant select on public.seller_birthdays to authenticated;
grant all on public.seller_birthdays to service_role;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'buyer_message', 'store_message', 'tester_feedback', 'seller_invite', 'partner_application',
  'invoice_sent', 'invoice_reminder', 'seller_birthday'));

-- Save (or clear, with nulls) your own birthday.
create function public.set_my_birthday(p_day int, p_month int) returns void
language plpgsql security definer set search_path = '' as $$
declare v_max int;
begin
  if auth.uid() is null then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_day is null or p_month is null then delete from public.seller_birthdays where user_id = auth.uid(); return; end if;
  v_max := case p_month when 2 then 29 when 4 then 30 when 6 then 30 when 9 then 30 when 11 then 30 else 31 end;
  if p_month not between 1 and 12 or p_day < 1 or p_day > v_max then
    raise exception 'bad_date' using errcode = '22023';
  end if;
  insert into public.seller_birthdays (user_id, birth_day, birth_month) values (auth.uid(), p_day, p_month)
  on conflict (user_id) do update set birth_day = excluded.birth_day, birth_month = excluded.birth_month, updated_at = now();
end $$;

-- Each morning: greet the store owners whose birthday it is (once a year each).
create function public.send_birthday_emails(p_today date default null) returns int
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := coalesce(p_today, (now() at time zone 'Africa/Lagos')::date);
  v_day int := extract(day from v_today); v_month int := extract(month from v_today);
  v_leap boolean := (extract(year from v_today)::int % 4 = 0 and extract(year from v_today)::int % 100 <> 0) or extract(year from v_today)::int % 400 = 0;
  b record; v_n int := 0;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  for b in
    select sb.user_id, u.email,
           (select string_agg(m.name, ', ' order by m.created_at) from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id
             where mm.user_id = sb.user_id and mm.role = 'owner' and m.status <> 'deleted') as stores
      from public.seller_birthdays sb join auth.users u on u.id = sb.user_id
     where u.email is not null
       and ((sb.birth_day = v_day and sb.birth_month = v_month)
            or (not v_leap and v_month = 2 and v_day = 28 and sb.birth_month = 2 and sb.birth_day = 29))
       and exists (select 1 from public.merchant_members mm where mm.user_id = sb.user_id and mm.role = 'owner')
  loop
    perform public.enqueue_notification('seller_birthday', 'birthday:' || b.user_id || ':' || extract(year from v_today)::int,
      null, null, null, b.email, jsonb_build_object('stores', b.stores));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.set_my_birthday(int, int), public.send_birthday_emails(date) from public, anon, authenticated;
grant execute on function public.set_my_birthday(int, int) to authenticated;
grant execute on function public.send_birthday_emails(date) to service_role;

do $$
begin
  perform cron.unschedule('woriki-birthdays') where exists (select 1 from cron.job where jobname = 'woriki-birthdays');
  perform cron.schedule('woriki-birthdays', '0 6 * * *', 'select public.send_birthday_emails()');   -- 7am Lagos
exception when others then
  raise warning 'birthday schedule not created (%)', sqlerrm;
end $$;

select 'migration 63 ok' as done;
