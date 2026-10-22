-- Team invites that actually reach people.
-- * Inviting again (or after removing someone) sends a fresh email; a resend
--   is allowed once every 10 minutes.
-- * Clear refusals: already on the team, your own email, a bad address.
-- * The owner can see when the invite was sent.

create or replace function public.invite_staff(p_merchant_id uuid, p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_last timestamptz;
begin
  if not public.is_owner(p_merchant_id) then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if v_email = lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'invite_yourself' using errcode = '22023';
  end if;
  if exists (select 1 from public.merchant_members m join auth.users u on u.id = m.user_id
              where m.merchant_id = p_merchant_id and lower(u.email) = v_email) then
    raise exception 'already_member' using errcode = '23505';
  end if;
  select created_at into v_last from public.merchant_invites where merchant_id = p_merchant_id and email = v_email;
  if v_last is not null and v_last > now() - interval '10 minutes' then
    raise exception 'invite_just_sent' using errcode = '22023';
  end if;
  insert into public.merchant_invites (merchant_id, email, invited_by)
  values (p_merchant_id, v_email, auth.uid())
  on conflict (merchant_id, email) do update set created_at = now(), invited_by = excluded.invited_by;
end $$;

-- One email per invite sent (the time is part of the key), so a resend goes out.
create or replace function public.notify_invite() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.enqueue_notification('staff_invite',
    'invite:' || new.merchant_id || ':' || new.email || ':' || extract(epoch from new.created_at)::bigint,
    new.merchant_id, null, null, new.email, '{}');
  return new;
end $$;
drop trigger notify_invite on public.merchant_invites;
create trigger notify_invite after insert or update of created_at on public.merchant_invites
  for each row execute function public.notify_invite();

-- The team list also says when each invite was sent.
drop function public.store_team(uuid);
create function public.store_team(p_merchant_id uuid)
returns table (user_id uuid, email text, role public.member_role, pending boolean, invited_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, m.role, false, null::timestamptz from public.merchant_members m
    join auth.users u on u.id = m.user_id where m.merchant_id = p_merchant_id and public.is_member(p_merchant_id)
  union all
  select null, i.email, i.role, true, i.created_at from public.merchant_invites i
   where i.merchant_id = p_merchant_id and public.is_member(p_merchant_id)
$$;

-- Joining: the stores this sign-in just joined, so the site can say so.
create function public.accept_my_invites()
returns table (merchant_id uuid, name text, slug text)
language plpgsql security definer set search_path = '' as $$
declare v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or v_email = '' or public.is_blocked() then return; end if;
  return query
  with joined as (
    insert into public.merchant_members (merchant_id, user_id, role)
    select i.merchant_id, auth.uid(), i.role from public.merchant_invites i where i.email = v_email
    on conflict on constraint merchant_members_pkey do nothing
    returning merchant_members.merchant_id
  ), gone as (
    delete from public.merchant_invites i where i.email = v_email returning i.merchant_id
  )
  select m.id, m.name, m.slug from public.merchants m where m.id in (select j.merchant_id from joined j);
end $$;

revoke all on function public.store_team(uuid), public.accept_my_invites() from public, anon;
grant execute on function public.store_team(uuid), public.accept_my_invites() to authenticated, service_role;
