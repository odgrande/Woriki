-- Early access, after the 8 Nov security scans: an automatic scanner filled in the home-page
-- form (business "ZAP", phone 9999999999) and the founders got an email. Two more guards:
--   * the phone must be a real mobile number: Nigerian (070, 080, 081, 090, 091…, written with
--     the 0, with +234, or without either), or another country's number written with + and its code;
--   * at most 12 founder emails an hour from this form. Every request is still saved
--     (Supabase > Table Editor > early_access); only the email is skipped, so a bot can never use up
--     the email allowance that sign-in codes and order emails share.

create or replace function public.early_access_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  d text := regexp_replace(coalesce(new.phone, ''), '[\s().-]', '', 'g');
  v text;
begin
  -- 803 123 4567 (a Nigerian number typed without its 0) counts as Nigerian.
  v := case when d ~ '^[789][01][0-9]{8}$' then '+234' || d else public.normalise_phone(d) end;
  if not (v ~ '^\+234[789][01][0-9]{8}$' or (v ~ '^\+[1-9][0-9]{7,14}$' and v !~ '^\+234')) then
    raise exception 'bad_phone' using errcode = 'P0001';
  end if;
  new.phone := v;
  new.ip_hash := public.request_ip_hash();
  if (select count(*) from public.early_access e where e.phone = v and e.created_at > now() - interval '1 day') >= 3
     or (new.ip_hash is not null and (select count(*) from public.early_access e where e.ip_hash = new.ip_hash and e.created_at > now() - interval '1 hour') >= 5)
     or (select count(*) from public.early_access e where e.created_at > now() - interval '1 hour') >= 100 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;
  return new;
end $$;
revoke all on function public.early_access_limit() from public, anon, authenticated;

create or replace function public.notify_early_access() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Saved either way; past 12 in an hour the founders read them in the table, not their inbox.
  if (select count(*) from public.notifications n where n.kind = 'early_access' and n.created_at > now() - interval '1 hour') >= 12 then
    return new;
  end if;
  perform public.enqueue_notification('early_access', 'early:' || new.id, null, null, null, null,
    jsonb_build_object('business', new.business_name, 'phone', new.phone, 'sells', new.sells, 'market', new.market));
  return new;
end $$;
revoke all on function public.notify_early_access() from public, anon, authenticated;

select 'migration 92 ok' as done;
