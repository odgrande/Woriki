-- J3: invite-only testers. A founder adds a person in Woriki Control and
-- sends them their own link (woriki.app/test/CODE). They join, use the real
-- site, and send feedback from any page: what they were doing, how it felt,
-- and a screenshot. Founders see who joined, the pages they opened and every
-- piece of feedback; a link can be switched off at any time.
--
-- What is recorded while testing: page addresses and how many times a day
-- (never what they type), and the feedback they choose to send.

create table public.testers (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (length(trim(name)) between 1 and 80),
  reach        text check (length(reach) <= 120),          -- how the founders reach them; never shown to the tester
  focus        text check (length(focus) <= 300),          -- what to try; shown on their page
  code         text not null unique check (code ~ '^[A-Z0-9]{10}$'),
  status       text not null default 'active' check (status in ('active', 'off')),
  user_id      uuid references auth.users (id) on delete set null,
  joined_at    timestamptz,
  last_seen_at timestamptz,
  created_by   uuid,
  created_at   timestamptz not null default now()
);
create table public.tester_usage (
  tester_id uuid not null references public.testers (id) on delete cascade,
  day       date not null,
  path      text not null check (length(path) <= 120),
  views     int not null default 1,
  primary key (tester_id, day, path)
);
create table public.tester_feedback (
  id         uuid primary key default gen_random_uuid(),
  tester_id  uuid not null references public.testers (id) on delete cascade,
  page       text not null check (length(page) <= 200),
  doing      text check (length(doing) <= 500),
  felt       text not null check (felt in ('easy', 'okay', 'confusing', 'broken')),
  message    text check (length(message) <= 3000),
  shot_path  text check (length(shot_path) <= 120),
  device     text check (length(device) <= 200),
  status     text not null default 'new' check (status in ('new', 'seen', 'done')),
  admin_note text check (length(admin_note) <= 1000),
  created_at timestamptz not null default now(),
  check (length(trim(coalesce(doing, ''))) + length(trim(coalesce(message, ''))) > 0)
);
create index on public.tester_feedback (tester_id, created_at desc);
create index on public.tester_feedback (status, created_at desc);
alter table public.testers enable row level security;
alter table public.tester_usage enable row level security;
alter table public.tester_feedback enable row level security;
revoke all on public.testers, public.tester_usage, public.tester_feedback from anon, authenticated;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'buyer_message', 'store_message', 'tester_feedback'));

-- 10 letters and digits, no look-alikes (0/O, 1/I/L): about 49 bits.
create function public.new_tester_code() returns text
language plpgsql volatile set search_path = '' as $$
declare a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea; s text; i int;
begin
  loop
    b := uuid_send(gen_random_uuid()); s := '';
    for i in 0..9 loop s := s || substr(a, (get_byte(b, i) % 31) + 1, 1); end loop;
    exit when not exists (select 1 from public.testers t where t.code = s);
  end loop;
  return s;
end $$;

create function public.tester_code_norm(p text) returns text
language sql immutable set search_path = '' as $$ select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g')) $$;

-- The tester's page: who it is for and what to try. Nothing is written.
create function public.tester_open(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('ok', true, 'name', split_part(trim(t.name), ' ', 1), 'focus', t.focus, 'joined', t.joined_at is not null)
                     from public.testers t where t.code = public.tester_code_norm(p_code) and t.status = 'active'),
                  jsonb_build_object('ok', false))
$$;

-- "Join testing": they agreed that the pages they open are recorded.
create function public.tester_join(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.testers;
begin
  update public.testers x set joined_at = coalesce(x.joined_at, now()), last_seen_at = now(),
         user_id = coalesce(x.user_id, auth.uid())
   where x.code = public.tester_code_norm(p_code) and x.status = 'active'
  returning * into t;
  if t.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'name', split_part(trim(t.name), ' ', 1), 'focus', t.focus, 'joined', true);
end $$;

-- A page they opened. Only the path, counted per day.
create function public.tester_seen(p_code text, p_path text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.testers; v_path text;
begin
  select * into t from public.testers x where x.code = public.tester_code_norm(p_code);
  if t.id is null or t.status <> 'active' or t.joined_at is null then return jsonb_build_object('ok', false); end if;
  v_path := left(split_part(split_part(coalesce(p_path, '/'), '?', 1), '#', 1), 120);
  if v_path !~ '^/' then v_path := '/'; end if;
  update public.testers set last_seen_at = now(), user_id = coalesce(user_id, auth.uid()) where id = t.id;
  insert into public.tester_usage (tester_id, day, path) values (t.id, (now() at time zone 'Africa/Lagos')::date, v_path)
  on conflict (tester_id, day, path) do update set views = least(public.tester_usage.views + 1, 100000);
  return jsonb_build_object('ok', true);
end $$;

-- May this code upload a screenshot? Used by the storage policy.
create function public.tester_can_upload(p_folder text) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid; v_n int := 0;
begin
  select t.id into v_id from public.testers t where t.code = p_folder and t.status = 'active' and t.joined_at is not null;
  if v_id is null then return false; end if;
  if to_regclass('storage.objects') is not null then
    execute 'select count(*) from storage.objects where bucket_id = ''tester-shots'' and name like $1' into v_n using p_folder || '/%';
  end if;
  return v_n < 60;
end $$;

create function public.tester_feedback_send(p_code text, p_page text, p_doing text, p_felt text, p_message text, p_shot text, p_device text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.testers; v_id uuid; v_ok boolean := true; a record;
begin
  select * into t from public.testers x where x.code = public.tester_code_norm(p_code);
  if t.id is null or t.status <> 'active' or t.joined_at is null then raise exception 'tester_off' using errcode = '42501'; end if;
  if (select count(*) from public.tester_feedback f where f.tester_id = t.id and f.created_at > now() - interval '1 day') >= 40 then
    raise exception 'too_much_feedback' using errcode = '54000';
  end if;
  if p_shot is not null then
    if p_shot !~ ('^' || t.code || '/[0-9a-f-]{36}\.webp$') then raise exception 'bad_shot' using errcode = '22023'; end if;
    if to_regclass('storage.objects') is not null then
      execute 'select exists (select 1 from storage.objects where bucket_id = ''tester-shots'' and name = $1)' into v_ok using p_shot;
      if not v_ok then raise exception 'bad_shot' using errcode = '22023'; end if;
    end if;
  end if;
  insert into public.tester_feedback (tester_id, page, doing, felt, message, shot_path, device)
  values (t.id, left(coalesce(nullif(trim(p_page), ''), '/'), 200), nullif(left(trim(coalesce(p_doing, '')), 500), ''), p_felt,
          nullif(left(trim(coalesce(p_message, '')), 3000), ''), p_shot, left(p_device, 200))
  returning id into v_id;
  update public.testers set last_seen_at = now(), user_id = coalesce(user_id, auth.uid()) where id = t.id;
  -- One email to each founder per tester per half hour, however much they send.
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('tester_feedback', 'tester-fb:' || t.id || ':' || a.id || ':' || floor(extract(epoch from now()) / 1800)::bigint,
      null, null, null, a.email, jsonb_build_object('tester', t.name, 'felt', p_felt, 'page', p_page, 'doing', p_doing, 'message', left(p_message, 300)));
  end loop;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- ---------------------------------------------------------------------------
-- Woriki Control
-- ---------------------------------------------------------------------------
create function public.admin_testers() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return coalesce((select jsonb_agg(x.j order by x.at desc) from (
    select t.created_at as at, jsonb_build_object(
      'id', t.id, 'name', t.name, 'reach', t.reach, 'focus', t.focus, 'code', t.code, 'status', t.status,
      'joined_at', t.joined_at, 'last_seen_at', t.last_seen_at, 'created_at', t.created_at,
      'email', (select u.email from auth.users u where u.id = t.user_id),
      'stores', (select string_agg(m.name, ', ') from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id
                  where mm.user_id = t.user_id and m.deleted_at is null),
      'feedback', (select count(*) from public.tester_feedback f where f.tester_id = t.id),
      'new_feedback', (select count(*) from public.tester_feedback f where f.tester_id = t.id and f.status = 'new'),
      'pages', (select count(distinct g.path) from public.tester_usage g where g.tester_id = t.id),
      'views', (select coalesce(sum(g.views), 0) from public.tester_usage g where g.tester_id = t.id),
      'days', (select count(distinct g.day) from public.tester_usage g where g.tester_id = t.id)) as j
      from public.testers t) x), '[]'::jsonb);
end $$;

create function public.admin_tester(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'usage', coalesce((select jsonb_agg(jsonb_build_object('path', g.path, 'views', g.views, 'last_day', g.last_day) order by g.views desc)
                         from (select path, sum(views) as views, max(day) as last_day from public.tester_usage
                                where tester_id = p_id group by path order by sum(views) desc limit 40) g), '[]'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'views', d.views, 'pages', d.pages) order by d.day desc)
                          from (select day, sum(views) as views, count(*) as pages from public.tester_usage
                                 where tester_id = p_id group by day order by day desc limit 30) d), '[]'::jsonb),
    'shots', coalesce((select jsonb_agg(f.shot_path) from public.tester_feedback f where f.tester_id = p_id and f.shot_path is not null), '[]'::jsonb));
end $$;

create function public.admin_feedback(p_status text default null, p_tester uuid default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return coalesce((select jsonb_agg(x.j order by x.at desc) from (
    select f.created_at as at, jsonb_build_object(
      'id', f.id, 'tester_id', f.tester_id, 'tester', t.name, 'page', f.page, 'doing', f.doing, 'felt', f.felt, 'message', f.message,
      'shot_path', f.shot_path, 'device', f.device, 'status', f.status, 'admin_note', f.admin_note, 'created_at', f.created_at) as j
      from public.tester_feedback f join public.testers t on t.id = f.tester_id
     where (p_status is null or f.status = p_status) and (p_tester is null or f.tester_id = p_tester)
     order by f.created_at desc limit 300) x), '[]'::jsonb);
end $$;

create function public.admin_add_tester(p_name text, p_reach text, p_focus text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.testers;
begin
  perform public.admin_guard();
  if length(trim(coalesce(p_name, ''))) = 0 then raise exception 'name_needed' using errcode = '22023'; end if;
  insert into public.testers (name, reach, focus, code, created_by)
  values (left(trim(p_name), 80), nullif(left(trim(coalesce(p_reach, '')), 120), ''), nullif(left(trim(coalesce(p_focus, '')), 300), ''),
          public.new_tester_code(), auth.uid())
  returning * into t;
  perform public.admin_log('tester.add', 'tester', t.id::text, 'Invited tester ' || t.name, null, jsonb_build_object('name', t.name), null, false);
  return jsonb_build_object('id', t.id, 'code', t.code);
end $$;

create function public.admin_set_tester(p_id uuid, p_status text, p_focus text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.testers;
begin
  perform public.admin_guard();
  if p_status not in ('active', 'off') then raise exception 'bad_value' using errcode = '22023'; end if;
  update public.testers set status = p_status, focus = nullif(left(trim(coalesce(p_focus, '')), 300), '') where id = p_id returning * into t;
  if t.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform public.admin_log('tester.' || p_status, 'tester', t.id::text,
    case when p_status = 'off' then 'Switched off the tester link for ' else 'Tester link on for ' end || t.name, null, null, null, false);
end $$;

create function public.admin_set_feedback(p_id uuid, p_status text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  if p_status not in ('new', 'seen', 'done') then raise exception 'bad_value' using errcode = '22023'; end if;
  update public.tester_feedback set status = p_status, admin_note = nullif(left(trim(coalesce(p_note, '')), 1000), '') where id = p_id;
end $$;

-- Testing over: the person, their page counts and feedback go. The page
-- removes their screenshots from storage first.
create function public.admin_delete_tester(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare t public.testers;
begin
  perform public.admin_guard();
  delete from public.testers where id = p_id returning * into t;
  if t.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform public.admin_log('tester.delete', 'tester', t.id::text, 'Deleted tester ' || t.name || ' and their feedback', null, null, p_reason, false);
end $$;

revoke all on function public.new_tester_code(), public.tester_code_norm(text), public.tester_open(text), public.tester_join(text),
  public.tester_seen(text, text), public.tester_can_upload(text), public.tester_feedback_send(text, text, text, text, text, text, text),
  public.admin_testers(), public.admin_tester(uuid), public.admin_feedback(text, uuid), public.admin_add_tester(text, text, text),
  public.admin_set_tester(uuid, text, text), public.admin_set_feedback(uuid, text, text), public.admin_delete_tester(uuid, text)
  from public, anon, authenticated;
grant execute on function public.tester_open(text), public.tester_join(text), public.tester_seen(text, text), public.tester_can_upload(text),
  public.tester_feedback_send(text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.admin_testers(), public.admin_tester(uuid), public.admin_feedback(text, uuid), public.admin_add_tester(text, text, text),
  public.admin_set_tester(uuid, text, text), public.admin_set_feedback(uuid, text, text), public.admin_delete_tester(uuid, text) to authenticated;

-- Screenshots: private. A joined tester can add up to 60 under their own
-- code's folder; only founders can see or delete them.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('tester-shots', 'tester-shots', false, 3145728, array['image/webp'])
    on conflict (id) do nothing;
    execute 'create policy "tester shots add" on storage.objects for insert to anon, authenticated '
         || 'with check (bucket_id = ''tester-shots'' and public.tester_can_upload((storage.foldername(name))[1]))';
    execute 'create policy "tester shots founders read" on storage.objects for select to authenticated '
         || 'using (bucket_id = ''tester-shots'' and public.is_platform_admin())';
    execute 'create policy "tester shots founders delete" on storage.objects for delete to authenticated '
         || 'using (bucket_id = ''tester-shots'' and public.is_platform_admin())';
  end if;
end $$;

select 'migration 51 ok' as done;
