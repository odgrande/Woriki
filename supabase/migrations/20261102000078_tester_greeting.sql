-- Tester greeting (2 Nov): the tester page was sent only the first word of the name, so
-- "MR Adedeji" was greeted as "Hi MR." It now gets the first name, or the title with the
-- word after it ("Mr Adedeji"). Still never the full name: the link may be passed on.

create function public.tester_greeting(p_name text) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(array_length(w, 1), 0) > 1
     and w[1] ~* '^(mr|mrs|ms|miss|mx|dr|prof|engr|eng|chief|alhaji|alhaja|alh|pastor|pst|rev|madam|mama|baba|sir|hon|barr|arc|aunty|auntie|uncle|bro|sis|sister|brother|prince|princess|evang|deacon|deaconess|elder|otunba|capt|lady)\.?$'
      then initcap(w[1]) || ' ' || w[2]
    else coalesce(nullif(w[1], ''), 'there')
  end
  from (select regexp_split_to_array(trim(coalesce(p_name, '')), '\s+') as w) x
$$;

create or replace function public.tester_open(p_code text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('ok', true, 'name', public.tester_greeting(t.name), 'focus', t.focus, 'joined', t.joined_at is not null)
                     from public.testers t where t.code = public.tester_code_norm(p_code) and t.status = 'active'),
                  jsonb_build_object('ok', false))
$$;

create or replace function public.tester_join(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t public.testers;
begin
  update public.testers x set joined_at = coalesce(x.joined_at, now()), last_seen_at = now(),
         user_id = coalesce(x.user_id, auth.uid())
   where x.code = public.tester_code_norm(p_code) and x.status = 'active'
  returning * into t;
  if t.id is null then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'name', public.tester_greeting(t.name), 'focus', t.focus, 'joined', true);
end $$;
