-- I5 audit: early-access requests had no limit, and each one emails the
-- founders, so a bot could flood the inbox and the email quota. Now:
--   * the same phone number: 3 a day
--   * the same connection: 5 an hour
--   * the whole site: 100 an hour
-- Real sign-ups never come near these. Turnstile (I1) adds the human check.

alter table public.early_access add column ip_hash text;   -- not granted to visitors: only the trigger sets it

create function public.early_access_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.ip_hash := public.request_ip_hash();
  if (select count(*) from public.early_access e where e.phone = public.normalise_phone(new.phone) and e.created_at > now() - interval '1 day') >= 3
     or (new.ip_hash is not null and (select count(*) from public.early_access e where e.ip_hash = new.ip_hash and e.created_at > now() - interval '1 hour') >= 5)
     or (select count(*) from public.early_access e where e.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.early_access_limit() from public, anon, authenticated;

-- Triggers run in name order, so this runs before early_access_normalise: it puts the
-- number in one format itself, so 0803… and +234803… count as one.
create trigger early_access_limit before insert on public.early_access
  for each row execute function public.early_access_limit();
create index on public.early_access (phone, created_at desc);
create index on public.early_access (ip_hash, created_at desc);

select 'migration 53 ok' as done;
