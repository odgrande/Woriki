-- J2: news and offers by email, only for people who said yes (NDPA).
--
--   * A "Send me Woriki news and offers" tick when a seller opens a store or a
--     buyer signs in, never ticked for them. They can change it any time in
--     Settings (sellers) or on /me (buyers).
--   * Every change is kept with the words they agreed to, so we can show when
--     and how someone said yes.
--   * Each person has a secret unsubscribe link (woriki.app/unsubscribe?t=...)
--     that works without signing in; the export puts it next to their email
--     so every marketing email carries it.
--   * Woriki Control exports only people who said yes and are not suspended or
--     banned; every export is written to the audit log.

create table public.marketing_consents (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  said_yes    boolean not null,
  source      text not null,
  changed_at  timestamptz not null default now(),
  first_yes_at timestamptz,
  token       text not null unique
              default replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
);
create table public.marketing_consent_log (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references auth.users (id) on delete cascade,
  said_yes  boolean not null,
  source    text not null check (source in ('seller_signup', 'buyer_signup', 'seller_settings', 'buyer_account', 'unsubscribe_link')),
  wording   text not null,
  at        timestamptz not null default now()
);
create index on public.marketing_consent_log (user_id, at desc);
alter table public.marketing_consents enable row level security;
alter table public.marketing_consent_log enable row level security;
revoke all on public.marketing_consents, public.marketing_consent_log from anon, authenticated;

-- The words next to the tick. Kept here, not sent by the browser, so the log
-- shows what was really on the page.
create function public.marketing_wording() returns text
language sql immutable set search_path = '' as $$
  select 'Send me Woriki news and offers by email. I can stop them any time.'::text
$$;

create function public.record_marketing_consent(p_user uuid, p_yes boolean, p_source text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.marketing_consents as c (user_id, said_yes, source, first_yes_at)
  values (p_user, p_yes, p_source, case when p_yes then now() end)
  on conflict (user_id) do update
    set said_yes = excluded.said_yes, source = excluded.source, changed_at = now(),
        first_yes_at = coalesce(c.first_yes_at, excluded.first_yes_at);
  insert into public.marketing_consent_log (user_id, said_yes, source, wording)
  values (p_user, p_yes, p_source,
          case when p_source = 'unsubscribe_link' then 'Unsubscribed with the link in an email.' else public.marketing_wording() end);
end $$;

-- The signed-in person's own choice. Never ticked = no row = no.
create function public.my_marketing_consent() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('said_yes', coalesce(c.said_yes, false), 'changed_at', c.changed_at, 'wording', public.marketing_wording())
    from (select 1) one
    left join public.marketing_consents c on c.user_id = auth.uid()
$$;

create function public.set_marketing_consent(p_yes boolean, p_source text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_now boolean;
begin
  if auth.uid() is null then raise exception 'sign_in_first' using errcode = '42501'; end if;
  if p_yes is null or p_source not in ('seller_signup', 'buyer_signup', 'seller_settings', 'buyer_account') then
    raise exception 'bad_choice' using errcode = '22023';
  end if;
  select said_yes into v_now from public.marketing_consents where user_id = auth.uid();
  -- Signing in again with the box unticked is not a "no": only a real change is kept.
  if p_source in ('seller_signup', 'buyer_signup') and not p_yes then
    return public.my_marketing_consent();
  end if;
  if v_now is distinct from p_yes then
    perform public.record_marketing_consent(auth.uid(), p_yes, p_source);
  end if;
  return public.my_marketing_consent();
end $$;

-- The link in every marketing email. No sign-in; the token is 244 random bits.
create function public.marketing_unsubscribe(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_yes boolean; v_email text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok', false);
  end if;
  select c.user_id, c.said_yes into v_user, v_yes from public.marketing_consents c where c.token = p_token;
  if v_user is null then return jsonb_build_object('ok', false); end if;
  if v_yes then perform public.record_marketing_consent(v_user, false, 'unsubscribe_link'); end if;
  select u.email into v_email from auth.users u where u.id = v_user;
  -- Show only enough of the address for them to know it worked: ad•••@gmail.com
  return jsonb_build_object('ok', true, 'email', left(split_part(v_email, '@', 1), 2) || '•••@' || split_part(v_email, '@', 2));
end $$;

-- Woriki Control: how many said yes (no export, not logged).
create function public.admin_marketing_count() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return (
    select jsonb_build_object(
      'yes', count(*) filter (where c.said_yes and (coalesce(f.status, 'active') = 'active' or (f.status = 'suspended' and f.until < now()))),
      'stopped', count(*) filter (where not c.said_yes),
      'last_export', (select max(a.created_at) from public.admin_audit a where a.action = 'marketing.export'))
      from public.marketing_consents c
      left join public.user_flags f on f.user_id = c.user_id
  );
end $$;

-- Woriki Control: the list itself. Every export is logged with the reason.
create function public.admin_marketing_export(p_reason text)
returns table (email text, kind text, stores text, city text, said_yes_at timestamptz, source text, unsubscribe_url text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_n int;
begin
  perform public.admin_guard();
  if length(trim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_needed' using errcode = '22023'; end if;
  return query
    select u.email::text,
           case when s.names is not null then 'seller' else 'buyer' end,
           s.names, s.city, c.changed_at, c.source,
           'https://woriki.app/unsubscribe?t=' || c.token
      from public.marketing_consents c
      join auth.users u on u.id = c.user_id
      left join public.user_flags f on f.user_id = c.user_id
      left join lateral (
        select string_agg(m.name, '; ' order by m.created_at) as names, min(m.city) as city
          from public.merchant_members mm join public.merchants m on m.id = mm.merchant_id
         where mm.user_id = c.user_id and m.deleted_at is null) s on true
     where c.said_yes and u.email is not null and (coalesce(f.status, 'active') = 'active' or (f.status = 'suspended' and f.until < now()))
     order by c.changed_at;
  get diagnostics v_n = row_count;
  perform public.admin_log('marketing.export', 'marketing', null, 'Exported the marketing email list (' || v_n || ' people)',
                           null, jsonb_build_object('rows', v_n), p_reason, false);
end $$;

revoke all on function public.marketing_wording(), public.record_marketing_consent(uuid, boolean, text), public.my_marketing_consent(),
  public.set_marketing_consent(boolean, text), public.marketing_unsubscribe(text), public.admin_marketing_count(),
  public.admin_marketing_export(text) from public, anon, authenticated;
grant execute on function public.my_marketing_consent(), public.set_marketing_consent(boolean, text),
  public.admin_marketing_count(), public.admin_marketing_export(text) to authenticated;
grant execute on function public.marketing_unsubscribe(text) to anon, authenticated;
grant execute on function public.marketing_wording() to anon, authenticated;

select 'migration 50 ok' as done;
