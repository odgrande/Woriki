-- Woriki checks itself (7 Nov). Every 15 minutes the health-check function tests the website,
-- the stores, the database, the server functions, payments (Bachs) and couriers (Shipbubble),
-- and the database adds what only it can see: emails stuck in the queue, courier bookings that
-- are overdue, photo copies that never started, scheduled jobs that failed.
--
-- * Founders are emailed when a check fails twice in a row (about 30 minutes, so one slow
--   answer does not wake anyone), and again when it is fixed. The 8am digest carries a
--   one-line summary of the last 24 hours.
-- * Woriki Control shows every check in detail, with "Run checks now".
-- * woriki.app/status shows the public picture: each part of Woriki green or red, in plain
--   words, with the last 30 days. Nothing technical or about security is shown there.

create table public.health_checks (
  id         bigint generated always as identity primary key,
  checked_at timestamptz not null default now(),
  ok         boolean not null,
  results    jsonb not null check (jsonb_typeof(results) = 'object' and length(results::text) < 30000)
);
create index on public.health_checks (checked_at desc);
alter table public.health_checks enable row level security;   -- no policies: read through the functions below
revoke all on public.health_checks from anon, authenticated;

-- One row per check: since when it has been failing, and whether the founders were told.
create table public.health_state (
  key           text primary key check (key ~ '^[a-z_]{2,30}$'),
  failing_since timestamptz,
  alerted_at    timestamptz,
  note          text check (length(note) <= 300)
);
alter table public.health_state enable row level security;
revoke all on public.health_state from anon, authenticated;

-- The checks the database runs itself. Each is { ok, note }.
create function public.health_internal() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_emails int; v_failed int; v_books int; v_photos int; v_jobs jsonb := '{"ok": true, "note": "Scheduled jobs ran"}'; v_bad text;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select count(*) into v_emails from public.notifications where status = 'queued' and created_at < now() - interval '20 minutes';
  select count(*) into v_failed from public.notifications where status = 'failed' and created_at > now() - interval '1 hour';
  select count(*) into v_books from public.orders where auto_book_at is not null and auto_book_at < now() - interval '20 minutes';
  select count(*) into v_photos from public.photo_copies where copied_at is null and tries = 0 and created_at < now() - interval '1 hour';
  -- Woriki's own scheduled jobs that failed in the last 3 hours (pg_cron keeps a log).
  begin
    execute $q$
      select string_agg(distinct j.jobname, ', ')
        from cron.job_run_details d join cron.job j on j.jobid = d.jobid
       where j.jobname like 'woriki-%' and d.status = 'failed' and d.start_time > now() - interval '3 hours'$q$ into v_bad;
    if v_bad is not null then v_jobs := jsonb_build_object('ok', false, 'note', left('Failed in the last 3 hours: ' || v_bad, 300)); end if;
  exception when others then
    v_jobs := '{"ok": true, "note": "Job log not available here"}';
  end;
  return jsonb_build_object(
    'emails', jsonb_build_object('ok', v_emails = 0, 'note', case when v_emails = 0 then 'Queue moving' || case when v_failed > 0 then ' (' || v_failed || ' could not be delivered in the last hour)' else '' end
                                                                  else v_emails || ' emails waiting more than 20 minutes' end),
    'bookings', jsonb_build_object('ok', v_books = 0, 'note', case when v_books = 0 then 'No courier booking overdue' else v_books || ' courier bookings overdue' end),
    'photos', jsonb_build_object('ok', v_photos = 0, 'note', case when v_photos = 0 then 'Photo copying moving' else v_photos || ' imported photos not started after an hour' end),
    'jobs', v_jobs);
end $$;

-- Saves a round of checks (the function's and the database's), and tells the founders what
-- has newly failed twice in a row or has recovered. Returns the saved round.
create function public.record_health(p_results jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_all jsonb; v_ok boolean; v_round bigint; k text; v jsonb; s public.health_state; v_down jsonb := '[]'::jsonb; v_up jsonb := '[]'::jsonb; a record;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_results is null or jsonb_typeof(p_results) <> 'object' then raise exception 'bad_results' using errcode = '22023'; end if;
  v_all := p_results || public.health_internal();
  select bool_and(coalesce((x.value ->> 'ok')::boolean, false)) into v_ok from jsonb_each(v_all) x;
  insert into public.health_checks (ok, results) values (coalesce(v_ok, false), v_all) returning id into v_round;

  for k, v in select key, value from jsonb_each(v_all) loop
    continue when k !~ '^[a-z_]{2,30}$';
    insert into public.health_state (key) values (k) on conflict (key) do nothing;
    select * into s from public.health_state where key = k for update;
    if coalesce((v ->> 'ok')::boolean, false) then
      if s.alerted_at is not null then v_up := v_up || jsonb_build_object('key', k, 'note', v ->> 'note'); end if;
      update public.health_state set failing_since = null, alerted_at = null, note = left(v ->> 'note', 300) where key = k;
    else
      if s.failing_since is null then
        update public.health_state set failing_since = now(), note = left(v ->> 'note', 300) where key = k;
      elsif s.alerted_at is null and s.failing_since < now() - interval '10 minutes' then
        -- Failing on two rounds in a row: tell the founders once.
        v_down := v_down || jsonb_build_object('key', k, 'note', v ->> 'note', 'since', s.failing_since);
        update public.health_state set alerted_at = now(), note = left(v ->> 'note', 300) where key = k;
      else
        update public.health_state set note = left(v ->> 'note', 300) where key = k;
      end if;
    end if;
  end loop;

  if jsonb_array_length(v_down) > 0 or jsonb_array_length(v_up) > 0 then
    for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
      -- One email per round per founder (a problem and its fix can come in quick rounds).
      perform public.enqueue_notification('health_alert', 'health:' || v_round || ':' || a.id,
        null, null, null, a.email, jsonb_build_object('down', v_down, 'up', v_up));
    end loop;
  end if;
  delete from public.health_checks where checked_at < now() - interval '90 days';
  return jsonb_build_object('ok', coalesce(v_ok, false), 'results', v_all, 'down', v_down, 'up', v_up);
end $$;

-- Which checks make up each part of Woriki shown on the public status page.
create function public.health_parts() returns jsonb language sql immutable set search_path = '' as $$
  select '{"website": ["site", "store", "api"], "checkout": ["checkout", "api"], "payments": ["bachs", "webhook"],
           "delivery": ["shipbubble", "shipping", "bookings"], "notifications": ["emails", "jobs"]}'::jsonb
$$;

-- Is this round healthy for one part (every check it uses passed; a missing check counts as passed)?
create function public.health_part_ok(p_results jsonb, p_part text) returns boolean language sql immutable set search_path = '' as $$
  select coalesce(bool_and(coalesce((p_results -> k ->> 'ok')::boolean, true)), true)
    from jsonb_array_elements_text(public.health_parts() -> p_part) k
$$;

-- The public status page: each part green or red now, when Woriki last checked, and the last 30 days.
create function public.system_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  with latest as (select checked_at, results from public.health_checks order by checked_at desc limit 1),
  parts as (select key from jsonb_object_keys(public.health_parts()) key),
  days as (
    select (h.checked_at at time zone 'Africa/Lagos')::date as day,
           count(*) as rounds,
           count(*) filter (where (select bool_and(public.health_part_ok(h.results, p.key)) from parts p)) as good
      from public.health_checks h
     where h.checked_at > now() - interval '30 days'
     group by 1)
  select jsonb_build_object(
    'checked_at', (select checked_at from latest),
    'parts', coalesce((select jsonb_agg(jsonb_build_object('key', p.key, 'ok', public.health_part_ok(l.results, p.key)) order by p.key)
                         from parts p, latest l), '[]'::jsonb),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'ok', round(d.good::numeric / d.rounds, 3)) order by d.day) from days d), '[]'::jsonb))
$$;

-- Woriki Control: every check in detail, what is failing and since when, and the last 7 days.
create function public.admin_health() returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'latest', (select jsonb_build_object('checked_at', checked_at, 'ok', ok, 'results', results) from public.health_checks order by checked_at desc limit 1),
    'failing', coalesce((select jsonb_agg(jsonb_build_object('key', key, 'since', failing_since, 'alerted', alerted_at is not null, 'note', note) order by failing_since)
                           from public.health_state where failing_since is not null), '[]'::jsonb),
    'rounds', coalesce((select jsonb_agg(jsonb_build_object('at', checked_at, 'ok', ok,
                          'failed', (select coalesce(jsonb_agg(x.key), '[]'::jsonb) from jsonb_each(h.results) x where not coalesce((x.value ->> 'ok')::boolean, false)))
                          order by checked_at desc)
                          from (select * from public.health_checks where checked_at > now() - interval '7 days' order by checked_at desc limit 700) h), '[]'::jsonb));
end $$;

-- For the 8am digest: the last 24 hours in one line.
create function public.health_day() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'rounds', count(*), 'good', count(*) filter (where ok),
    'failing_now', coalesce((select jsonb_agg(key order by key) from public.health_state where failing_since is not null), '[]'::jsonb),
    'last_at', max(checked_at))
  from public.health_checks where checked_at > now() - interval '24 hours'
$$;

revoke all on function public.health_internal(), public.record_health(jsonb), public.health_parts(), public.health_part_ok(jsonb, text),
  public.system_status(), public.admin_health(), public.health_day() from public, anon, authenticated;
grant execute on function public.health_internal(), public.record_health(jsonb), public.health_day() to service_role;
grant execute on function public.system_status() to anon, authenticated;
grant execute on function public.admin_health() to authenticated;

-- The new email kind (founders only).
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
  'invoice_sent', 'invoice_reminder', 'seller_birthday', 'affiliate_application', 'affiliate_decision', 'affiliate_paid',
  'new_sign_in', 'authenticator_added', 'authenticator_removed',
  'unpaid_reminder', 'review_request', 'price_list_ready', 'monthly_records', 'cart_reminder', 'push_test', 'health_alert'));

-- The 8am digest gets the health line.
do $$
declare def text; fixed text;
begin
  def := pg_get_functiondef('public.enqueue_admin_digest()'::regprocedure);
  fixed := replace(def, '''day'', v_day,', '''day'', v_day, ''health'', public.health_day(),');
  if fixed = def then raise exception 'enqueue_admin_digest: line not found'; end if;
  execute fixed;
end $$;

-- Every 15 minutes (the function itself refuses to run more often than every 10).
do $$
begin
  perform cron.unschedule('woriki-health-check') where exists (select 1 from cron.job where jobname = 'woriki-health-check');
  perform cron.schedule('woriki-health-check', '*/15 * * * *', $job$
    select net.http_post(
      url := 'https://otftabzkboedhzxusxtv.supabase.co/functions/v1/health-check',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90ZnRhYnprYm9lZGh6eHVzeHR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI0NzgyMzksImV4cCI6MjEwODA1NDIzOX0.M9AKkFpynHjLTgOf7mf6wRGvihLfwogTvBRF7e1Sreg'),
      body := '{}'::jsonb,
      timeout_milliseconds := 60000
    )
  $job$);
exception when others then
  raise warning 'health check schedule not created (%): run checks from Woriki Control until it is.', sqlerrm;
end $$;
