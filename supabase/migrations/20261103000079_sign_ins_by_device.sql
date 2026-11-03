-- Recent sign-ins, by device (3 Nov). A seller who signs in a hundred times a month on
-- their own phone saw up to 20 near-identical rows, and a stranger's device could hide
-- among them. Now one row per device: the last sign-in, its (masked) address, and how many
-- sign-ins in the last 30 days. Raw browser strings (from sign-ins Woriki's own job finds)
-- read as "Chrome on Android", so one phone is one row.

create function public.device_name(p_device text) returns text
language sql immutable set search_path = '' as $$
  select case
    when coalesce(trim(p_device), '') = '' then 'A browser'
    when p_device !~ '(Mozilla/|AppleWebKit|Gecko/|\()' then trim(p_device)
    else (case when p_device ~ 'Edg/' then 'Edge' when p_device ~ 'OPR/|Opera' then 'Opera'
               when p_device ~ 'SamsungBrowser' then 'Samsung Internet' when p_device ~ 'Firefox/|FxiOS' then 'Firefox'
               when p_device ~ 'Chrom|CriOS' then 'Chrome' when p_device ~ 'Safari/' then 'Safari' else 'A browser' end)
      || coalesce(' on ' || (case when p_device ~ 'iPhone' then 'iPhone' when p_device ~ 'iPad' then 'iPad'
               when p_device ~ 'Android' then 'Android' when p_device ~ 'Windows' then 'Windows'
               when p_device ~ 'Mac OS X|Macintosh' then 'Mac' when p_device ~ 'Linux' then 'Linux' end), '')
  end
$$;

drop function public.my_sign_ins();
create function public.my_sign_ins() returns table (device text, ip text, created_at timestamptz, this_device boolean, times int)
language sql stable security definer set search_path = '' as $$
  select g.device, g.ip, g.last_at, g.this_device, g.times
    from (select public.device_name(s.device) as device,
                 (array_agg(case when s.ip ~ '^\d+\.\d+\.\d+\.\d+$' then regexp_replace(s.ip, '\.\d+\.\d+$', '.x.x') else left(s.ip, 12) end
                            order by s.created_at desc))[1] as ip,
                 max(s.created_at) as last_at,
                 coalesce(bool_or(s.session_id::text = (auth.jwt() ->> 'session_id')), false) as this_device,
                 (count(*) filter (where s.created_at > now() - interval '30 days'))::int as times
            from public.sign_ins s
           where s.user_id = auth.uid()
           group by 1) g
   order by g.last_at desc
   limit 10
$$;
revoke all on function public.my_sign_ins() from public, anon;
grant execute on function public.my_sign_ins() to authenticated;
