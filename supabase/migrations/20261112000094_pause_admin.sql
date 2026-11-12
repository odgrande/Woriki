-- Pause an admin without deleting anyone (founders' decision, 12 Nov 2026:
-- Adeniyi steps back from Woriki for now). Pausing moves the admin's row out of
-- platform_admins, so every check and every founder email skips them at once,
-- and keeps it in platform_admins_paused with its label and start date, so one
-- line brings them back. Their Woriki account, sign-in and authenticator stay.

create table if not exists public.platform_admins_paused (
  user_id   uuid primary key references auth.users (id) on delete cascade,
  label     text not null,
  added_at  timestamptz not null,
  paused_at timestamptz not null default now()
);
alter table public.platform_admins_paused enable row level security;  -- no policies
revoke all on public.platform_admins_paused from anon, authenticated, service_role;

-- Run in the SQL editor:  select public.pause_platform_admin('their@email.com');
create or replace function public.pause_platform_admin(p_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'No Woriki account with %.', p_email; end if;
  if not exists (select 1 from public.platform_admins where user_id = v_id) then
    raise exception '% is not an active admin.', p_email;
  end if;
  if (select count(*) from public.platform_admins) < 2 then
    raise exception 'Woriki needs at least one admin; add another before pausing %.', p_email;
  end if;
  insert into public.platform_admins_paused (user_id, label, added_at)
  select user_id, label, added_at from public.platform_admins where user_id = v_id
  on conflict (user_id) do update set label = excluded.label, added_at = excluded.added_at, paused_at = now();
  delete from public.platform_admins where user_id = v_id;
  return 'Admin paused (account kept): ' || p_email;
end $$;

-- Run in the SQL editor:  select public.restore_platform_admin('their@email.com');
create or replace function public.restore_platform_admin(p_email text) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  select id into v_id from auth.users where lower(email) = lower(trim(p_email));
  if v_id is null or not exists (select 1 from public.platform_admins_paused where user_id = v_id) then
    raise exception '% is not a paused admin.', p_email;
  end if;
  insert into public.platform_admins (user_id, label, added_at)
  select user_id, label, added_at from public.platform_admins_paused where user_id = v_id
  on conflict (user_id) do nothing;
  delete from public.platform_admins_paused where user_id = v_id;
  return 'Admin restored: ' || p_email;
end $$;

-- Only the database owner (the SQL editor) may call these two.
revoke all on function public.pause_platform_admin(text), public.restore_platform_admin(text)
  from public, anon, authenticated, service_role;

-- The admin history keeps a paused admin's name on what they did.
create or replace function public.admin_audit_log(p_limit int default 50, p_offset int default 0, p_search text default null,
                                       p_type text default null, p_from timestamptz default null, p_target_id text default null)
returns table (id bigint, admin text, action text, target_type text, target_id text, summary text, reason text,
               undoable boolean, undone_at timestamptz, undo_of bigint, created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return query
  select a.id, coalesce(pa.label, pp.label, 'Admin'), a.action, a.target_type, a.target_id, a.summary, a.reason,
         a.undoable, a.undone_at, a.undo_of, a.created_at, count(*) over ()
    from public.admin_audit a
    left join public.platform_admins pa on pa.user_id = a.admin_id
    left join public.platform_admins_paused pp on pp.user_id = a.admin_id
   where (p_type is null or a.target_type = p_type or (p_type = 'undo' and a.action = 'undo'))
     and (p_target_id is null or a.target_id = p_target_id)
     and (p_from is null or a.created_at >= p_from)
     and (q is null or a.summary ilike '%' || q || '%' or coalesce(a.reason, '') ilike '%' || q || '%' or a.action ilike '%' || q || '%')
   order by a.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
revoke all on function public.admin_audit_log(int, int, text, text, timestamptz, text) from public, anon;
grant execute on function public.admin_audit_log(int, int, text, text, timestamptz, text) to authenticated;

-- Pause Adeniyi now (only where his admin account exists: a fresh or test database has none).
do $$
begin
  if exists (select 1 from auth.users u join public.platform_admins a on a.user_id = u.id where lower(u.email) = 'adeniyiadek@yahoo.com') then
    perform public.pause_platform_admin('adeniyiadek@yahoo.com');
  end if;
end $$;
