-- Reports to Woriki.
--
-- * F1: a seller flags a buyer from one of their orders (fake payment proof,
--   no-show, chargeback, abuse, fake order). The seller sees its own flags
--   and Woriki's answer.
-- * F2: anyone can report a store or send Woriki feedback, from /report.
--   Limited per connection so it cannot be flooded.
-- Woriki reviews each one in Woriki Control (logged). A store whose fraud
-- report Woriki is reviewing, or acted on in the last 90 days, cannot bid for
-- or win the Throne. A report alone, from anyone, never does that by itself.

create table public.reports (
  id            uuid primary key default gen_random_uuid(),
  kind          text not null check (kind in ('buyer', 'store', 'feedback')),
  reason        text not null check (reason in ('fake_payment', 'no_show', 'chargeback', 'abusive', 'fake_order',
                                                'fraud', 'not_delivered', 'counterfeit', 'wrong_item', 'bug', 'idea', 'other')),
  merchant_id   uuid references public.merchants (id) on delete set null,  -- buyer: the store that flags; store: the store reported
  order_id      uuid references public.orders (id) on delete set null,
  buyer_name    text,
  buyer_phone   text,
  buyer_email   text,
  store_text    text check (length(store_text) <= 200),                    -- the store as typed, when no store matched
  reporter_user uuid references auth.users (id) on delete set null,
  reporter_email text check (length(reporter_email) <= 200),
  details       text not null check (length(details) between 10 and 2000),
  status        text not null default 'open' check (status in ('open', 'reviewing', 'actioned', 'dismissed')),
  admin_note    text check (length(admin_note) <= 1000),
  resolved_by   uuid,
  resolved_at   timestamptz,
  ip_hash       text,
  created_at    timestamptz not null default now()
);
create index on public.reports (status, created_at desc);
create index on public.reports (merchant_id, kind);
create index on public.reports (ip_hash, created_at);
create unique index reports_one_open_per_order on public.reports (order_id) where kind = 'buyer' and status in ('open', 'reviewing');
alter table public.reports enable row level security;
-- A store's team sees the flags it raised (and Woriki's answer). Nobody else reads reports through the API.
create policy reports_own_flags on public.reports for select to authenticated using (kind = 'buyer' and public.is_member(merchant_id));
grant select (id, kind, reason, merchant_id, order_id, details, status, admin_note, resolved_at, created_at) on public.reports to authenticated;
grant all on public.reports to service_role;

-- Serious reports email every admin straight away (at most 40 such emails an
-- hour, so a flood cannot bury the inbox; the daily digest counts the rest).
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report'));

create function public.alert_admins_report(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reports; a record; v_data jsonb;
begin
  select * into r from public.reports where id = p_id;
  if not found or r.reason not in ('fake_payment', 'chargeback', 'fake_order', 'fraud', 'not_delivered', 'counterfeit') then return; end if;
  if (select count(*) from public.notifications where kind = 'admin_report' and created_at > now() - interval '1 hour') >= 40 then return; end if;
  v_data := jsonb_build_object('report', jsonb_build_object(
    'kind', r.kind, 'reason', r.reason, 'details', r.details,
    'store', coalesce((select name from public.merchants where id = r.merchant_id), r.store_text),
    'buyer', nullif(concat_ws(' · ', r.buyer_name, r.buyer_phone, r.buyer_email), ''),
    'order', (select reference from public.orders where id = r.order_id)));
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('admin_report', 'report:' || r.id || ':' || a.id, null, null, null, a.email, v_data);
  end loop;
end $$;

-- F1: flag the buyer of one of your orders.
create function public.report_buyer(p_order_id uuid, p_reason text, p_details text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare o public.orders; c public.customers; v_id uuid; v_details text := trim(coalesce(p_details, ''));
begin
  select * into o from public.orders where id = p_order_id;
  if not found or not public.is_member(o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if p_reason not in ('fake_payment', 'no_show', 'chargeback', 'abusive', 'fake_order', 'other') then raise exception 'bad_reason' using errcode = '22023'; end if;
  if length(v_details) < 10 then raise exception 'say_more' using errcode = '22023'; end if;
  if (select count(*) from public.reports where merchant_id = o.merchant_id and kind = 'buyer' and created_at > now() - interval '1 day') >= 30 then
    raise exception 'too_many_reports' using errcode = 'P0001';
  end if;
  select * into c from public.customers where id = o.customer_id;
  insert into public.reports (kind, reason, merchant_id, order_id, buyer_name, buyer_phone, buyer_email, reporter_user, details)
  values ('buyer', p_reason, o.merchant_id, o.id, c.name, c.phone, coalesce(o.buyer_email, c.email), auth.uid(), left(v_details, 2000))
  returning id into v_id;
  perform public.alert_admins_report(v_id);
  return v_id;
exception when unique_violation then
  raise exception 'already_flagged' using errcode = 'P0001';
end $$;

-- F2: report a store, or send feedback. Open to everyone, a few per connection per hour.
create function public.submit_report(p_kind text, p_reason text, p_details text, p_store text default null,
                                     p_order_reference text default null, p_email text default null) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare
  v_headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  v_ip text := coalesce(v_headers->>'cf-connecting-ip', split_part(v_headers->>'x-forwarded-for', ',', 1), '');
  v_hash text := encode(sha256(convert_to('woriki-report:' || v_ip, 'UTF8')), 'hex');
  v_details text := trim(coalesce(p_details, ''));
  v_email text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_store text := nullif(trim(coalesce(p_store, '')), '');
  v_slug text; v_merchant uuid; v_order public.orders; v_id uuid;
begin
  if p_kind not in ('store', 'feedback') then raise exception 'bad_kind' using errcode = '22023'; end if;
  if (p_kind = 'store' and p_reason not in ('fraud', 'not_delivered', 'counterfeit', 'wrong_item', 'abusive', 'other'))
     or (p_kind = 'feedback' and p_reason not in ('bug', 'idea', 'other')) then
    raise exception 'bad_reason' using errcode = '22023';
  end if;
  if length(v_details) < 10 then raise exception 'say_more' using errcode = '22023'; end if;
  if v_email is not null and (v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email) > 200) then raise exception 'bad_email' using errcode = '22023'; end if;
  if p_kind = 'store' and v_store is null then raise exception 'which_store' using errcode = '22023'; end if;
  if (select count(*) from public.reports where ip_hash = v_hash and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'too_many_reports' using errcode = 'P0001';
  end if;
  -- The store: a link (woriki.app/s/name), its web name, or its name as written.
  if v_store is not null then
    v_slug := lower(regexp_replace(regexp_replace(v_store, '^.*/s/', ''), '[/?#].*$', ''));
    select id into v_merchant from public.merchants where slug = v_slug;
    if v_merchant is null then
      select id into v_merchant from public.merchants where lower(name) = lower(v_store) order by created_at limit 1;
    end if;
  end if;
  if nullif(trim(coalesce(p_order_reference, '')), '') is not null then
    select * into v_order from public.orders where reference = upper(trim(p_order_reference));
    if found and (v_merchant is null or v_order.merchant_id = v_merchant) then v_merchant := v_order.merchant_id; else v_order := null; end if;
  end if;
  insert into public.reports (kind, reason, merchant_id, order_id, store_text, reporter_user, reporter_email, details, ip_hash)
  values (p_kind, p_reason, case when p_kind = 'store' then v_merchant end, v_order.id, case when v_merchant is null then left(v_store, 200) end,
          auth.uid(), coalesce(v_email, (select lower(email) from auth.users where id = auth.uid())), left(v_details, 2000), v_hash)
  returning id into v_id;
  perform public.alert_admins_report(v_id);
  return v_id;
end $$;

-- Under review for fraud, or acted on in the last 90 days: no Throne.
create function public.store_fraud_hold(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reports r
                  where r.kind = 'store' and r.merchant_id = p_merchant and r.reason in ('fraud', 'not_delivered', 'counterfeit')
                    and (r.status = 'reviewing' or (r.status = 'actioned' and r.resolved_at > now() - interval '90 days')))
$$;

create or replace function public.throne_eligibility(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.merchants where id = p_merchant),
  d as (select count(distinct e.order_id) n from public.order_events e where e.merchant_id = p_merchant and e.status = 'delivered')
  select jsonb_build_object(
    'verified', public.store_verified(p_merchant),
    'open', public.store_ready(p_merchant),
    'delivered', (select n from d),
    'enough_deliveries', (select n >= 5 from d),
    'rested', (select count(*) from public.throne_bids b where b.merchant_id = p_merchant and b.status = 'paid'
                  and b.week_start in (public.lagos_week(), public.lagos_week() - 7)) < 2,
    'markets', (select to_jsonb(array_remove(array[public.market_key(m.market), public.market_key(m.city)], null)) from m),
    'min_bid_kobo', (select (value #>> '{}')::bigint from public.platform_settings where key = 'throne_min_bid_kobo'),
    'week', public.lagos_week() + 7,
    'closes', public.throne_bidding_closes(public.lagos_week() + 7),
    'clean', not public.store_fraud_hold(p_merchant)
  ) || jsonb_build_object('ok', public.store_verified(p_merchant) and public.store_ready(p_merchant)
                                 and not public.store_fraud_hold(p_merchant)
                                 and (select n >= 5 from d)
                                 and (select count(*) from public.throne_bids b where b.merchant_id = p_merchant and b.status = 'paid'
                  and b.week_start in (public.lagos_week(), public.lagos_week() - 7)) < 2)
  -- Only the store's own team (and Woriki's scheduler and admins) can see this.
  where public.is_member(p_merchant) or public.plan_exempt()
$$;

-- Woriki Control: the reports list.
create function public.admin_reports(p_status text default 'open', p_kind text default null, p_size int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.reports
                         where p_kind is null or kind = p_kind group by 1) x), '{}'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select r.id, r.kind, r.reason, r.status, r.details, r.admin_note, r.created_at, r.resolved_at,
             r.buyer_name, r.buyer_phone, r.buyer_email, r.store_text, r.reporter_email,
             m.id as merchant_id, m.name as store, m.slug, m.status as store_status,
             o.reference as order_reference,
             (select count(*) from public.reports r2 where r2.kind = 'buyer' and r.kind = 'buyer' and r2.id <> r.id
                and (r2.buyer_phone = r.buyer_phone or (r.buyer_email is not null and r2.buyer_email = r.buyer_email))) as same_buyer,
             (select count(*) from public.reports r3 where r3.kind = 'store' and r.kind = 'store' and r3.id <> r.id and r3.merchant_id = r.merchant_id) as same_store
        from public.reports r
        left join public.merchants m on m.id = r.merchant_id
        left join public.orders o on o.id = r.order_id
       where (p_status is null or r.status = p_status) and (p_kind is null or r.kind = p_kind)
       order by r.created_at desc
       limit least(greatest(coalesce(p_size, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

-- Woriki Control: answer a report (logged). The store that flagged a buyer hears the answer.
create function public.admin_set_report(p_id uuid, p_status text, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r public.reports; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.admin_guard();
  if p_status not in ('open', 'reviewing', 'actioned', 'dismissed') then raise exception 'bad_value' using errcode = '22023'; end if;
  select * into r from public.reports where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.reports set status = p_status, admin_note = coalesce(left(v_note, 1000), admin_note),
         resolved_at = case when p_status in ('actioned', 'dismissed') then now() end,
         resolved_by = case when p_status in ('actioned', 'dismissed') then auth.uid() end
   where id = p_id;
  if r.kind = 'buyer' and r.merchant_id is not null and p_status in ('actioned', 'dismissed') then
    perform public.notify_store(r.merchant_id,
      case when p_status = 'actioned' then 'Woriki acted on the buyer you flagged' else 'Woriki reviewed the buyer you flagged' end,
      coalesce(v_note, case when p_status = 'actioned' then 'Thank you for telling us. We took action.' else 'We looked into it and took no action this time.' end),
      'info', '/app/orders', 'Open orders');
  end if;
  return public.admin_log('report.update', 'report', p_id::text, r.kind || ' report (' || r.reason || '): ' || r.status || ' → ' || p_status,
    jsonb_build_object('status', r.status, 'admin_note', r.admin_note), jsonb_build_object('status', p_status, 'admin_note', coalesce(v_note, r.admin_note)), v_note, false);
end $$;

create or replace function public.enqueue_admin_digest() returns int
language plpgsql security definer set search_path = '' as $$
declare v_data jsonb; a record; v_n int := 0; v_day text := to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD');
begin
  v_data := jsonb_build_object(
    'day', v_day,
    'pending', (select count(*) from public.merchants where approval = 'pending' and status <> 'banned'),
    'pending_finished', (select count(*) from public.merchants m where m.approval = 'pending' and m.status <> 'banned' and public.store_finished(m.id)),
    'oldest_waiting_hours', (select floor(extract(epoch from now() - min(m.created_at)) / 3600)::int from public.merchants m
                              where m.approval = 'pending' and m.status <> 'banned' and public.store_finished(m.id)),
    'new_stores', (select count(*) from public.merchants where created_at > now() - interval '1 day'),
    'paid_orders', (select count(*) from public.orders where paid_at > now() - interval '1 day'),
    'paid_kobo', (select coalesce(sum(subtotal_kobo), 0) from public.orders where paid_at > now() - interval '1 day'),
    'new_accounts', (select count(*) from auth.users where created_at > now() - interval '1 day'),
    'on_hold', (select count(*) from public.merchants where status = 'suspended'),
    'open_reports', (select count(*) from public.reports where status in ('open', 'reviewing')),
    'new_reports', (select count(*) from public.reports where created_at > now() - interval '1 day'));
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('admin_digest', 'digest:' || v_day || ':' || a.id, null, null, null, a.email, v_data);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.alert_admins_report(uuid), public.report_buyer(uuid, text, text), public.submit_report(text, text, text, text, text, text),
  public.store_fraud_hold(uuid), public.admin_reports(text, text, int, int), public.admin_set_report(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.report_buyer(uuid, text, text), public.admin_reports(text, text, int, int), public.admin_set_report(uuid, text, text) to authenticated;
grant execute on function public.submit_report(text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.store_fraud_hold(uuid) to service_role;

select 'migration 39 ok' as done;
