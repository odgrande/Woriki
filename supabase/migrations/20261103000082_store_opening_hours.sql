-- Market like a real market (3 Nov). Each store says when it is open (days, from and to, in
-- Lagos time), so Woriki Market and the store page show "Open now" or "Closed · opens 8:00am".
-- Buyers can still order at any time: a closed store packs when it opens.

-- {"days": [1,2,3,4,5,6], "from": "08:00", "to": "18:00"}: days 0 = Sunday … 6 = Saturday.
create function public.valid_open_hours(h jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select h is null or (
    jsonb_typeof(h) = 'object'
    and jsonb_typeof(h -> 'days') = 'array' and jsonb_array_length(h -> 'days') between 1 and 7
    and not exists (select 1 from jsonb_array_elements(h -> 'days') d
                     where jsonb_typeof(d) <> 'number' or (d #>> '{}') !~ '^[0-6]$')
    and coalesce(h ->> 'from', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and coalesce(h ->> 'to', '') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
    and (h ->> 'from') < (h ->> 'to'))
$$;

alter table public.merchants add column open_hours jsonb check (public.valid_open_hours(open_hours));
grant update (open_hours) on public.merchants to authenticated;

-- Opening hours for the Market cards (many stores at once) and a store page (one).
create function public.store_hours(p_slugs text[]) returns table (slug text, open_hours jsonb)
language sql stable security definer set search_path = '' as $$
  select m.slug, m.open_hours from public.merchants m
   where m.slug = any(p_slugs[1:200]) and m.status = 'active' and m.open_hours is not null
$$;
revoke all on function public.store_hours(text[]) from public;
grant execute on function public.store_hours(text[]) to anon, authenticated;
