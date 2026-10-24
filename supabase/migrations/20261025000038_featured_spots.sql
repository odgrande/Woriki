-- Featured spots on Woriki Market, bought by the week (approved by the founders).
--
-- A verified store that is listed on Market can pay to show first, with a
-- "Featured" label, for 1, 2 or 4 weeks. Woriki sets the weekly price and how
-- many stores can be featured at once (so a Featured spot keeps its value).
-- Paying again before it ends adds the weeks on. Woriki can still feature a
-- store by hand from Stores in Woriki Control.

alter table public.platform_settings drop constraint platform_settings_key_check;
alter table public.platform_settings add constraint platform_settings_key_check check (key in
  ('signups_open', 'checkout_open', 'market_open', 'woriki_delivery', 'delivery_markup', 'site_banner',
   'throne_open', 'throne_min_bid_kobo', 'featured_week_kobo', 'featured_max'));
insert into public.platform_settings (key, value) values
  ('featured_week_kobo', '300000'::jsonb), ('featured_max', '12'::jsonb)
on conflict (key) do nothing;

create or replace function public.admin_set_setting(p_key text, p_value jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare v_before jsonb;
begin
  perform public.admin_guard();
  p_value := coalesce(p_value, 'null'::jsonb);
  select value into v_before from public.platform_settings where key = p_key for update;
  if not found then raise exception 'unknown_setting' using errcode = '22023'; end if;
  if p_key = 'site_banner' then
    if not (p_value = 'null'::jsonb or (jsonb_typeof(p_value) = 'object'
            and length(coalesce(p_value ->> 'text', '')) between 1 and 200
            and coalesce(p_value ->> 'level', 'info') in ('info', 'warning'))) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    if p_value <> 'null'::jsonb then
      p_value := jsonb_build_object('text', trim(p_value ->> 'text'), 'level', coalesce(p_value ->> 'level', 'info'));
    end if;
  elsif p_key = 'delivery_markup' then
    if jsonb_typeof(p_value) <> 'object' or jsonb_typeof(p_value -> 'flat_kobo') <> 'number' or jsonb_typeof(p_value -> 'percent') <> 'number'
       or (p_value ->> 'flat_kobo')::numeric not between 0 and 500000 or (p_value ->> 'percent')::numeric not between 0 and 50
       or (p_value ->> 'flat_kobo')::numeric <> trunc((p_value ->> 'flat_kobo')::numeric) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
    p_value := jsonb_build_object('flat_kobo', (p_value ->> 'flat_kobo')::bigint, 'percent', (p_value ->> 'percent')::numeric);
  elsif p_key in ('featured_week_kobo', 'featured_max') then
    if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric)
       or (p_key = 'featured_week_kobo' and (p_value #>> '{}')::numeric not between 10000 and 100000000)
       or (p_key = 'featured_max' and (p_value #>> '{}')::numeric not between 1 and 100) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
  elsif p_key = 'throne_min_bid_kobo' then
    if jsonb_typeof(p_value) <> 'number' or (p_value #>> '{}')::numeric not between 10000 and 100000000 or (p_value #>> '{}')::numeric <> trunc((p_value #>> '{}')::numeric) then
      raise exception 'bad_value' using errcode = '22023';
    end if;
  elsif jsonb_typeof(p_value) <> 'boolean' then
    raise exception 'bad_value' using errcode = '22023';
  end if;
  update public.platform_settings set value = p_value, updated_at = now(), updated_by = auth.uid() where key = p_key;
  return public.admin_log('setting', 'setting', p_key, p_key || ': ' || v_before::text || ' → ' || p_value::text,
    jsonb_build_object('value', v_before), jsonb_build_object('value', p_value), null, true);
end $$;

create table public.featured_payments (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  reference   text not null unique,
  weeks       int not null check (weeks in (1, 2, 4)),
  amount_kobo bigint not null check (amount_kobo > 0),
  status      text not null default 'pending' check (status in ('pending', 'paid', 'mismatch')),
  created_by  uuid,
  created_at  timestamptz not null default now(),
  paid_at     timestamptz
);
create index on public.featured_payments (merchant_id, created_at desc);
alter table public.featured_payments enable row level security;
create policy featured_payments_member_read on public.featured_payments for select to authenticated using (public.is_member(merchant_id));
grant select on public.featured_payments to authenticated;
grant all on public.featured_payments to service_role;

-- What the seller sees: the price, whether they can buy, and how long they are featured.
create function public.featured_status(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with m as (select * from public.merchants where id = p_merchant),
  s as (select (select (value #>> '{}')::bigint from public.platform_settings where key = 'featured_week_kobo') price,
               (select (value #>> '{}')::int from public.platform_settings where key = 'featured_max') cap),
  n as (select count(*) used from public.merchants x where x.featured_until > now() and x.id <> p_merchant)
  select jsonb_build_object(
    'until', case when m.featured_until > now() then m.featured_until end,
    'week_kobo', s.price,
    'verified', public.store_verified(m.id),
    'listed', m.listed and public.store_ready(m.id),
    'full', not coalesce(m.featured_until > now(), false) and n.used >= s.cap,
    'spots_left', greatest(s.cap - n.used, 0))
    from m, s, n
   where public.is_member(p_merchant) or public.plan_exempt()
$$;

-- The checkout server: the price comes from Woriki's setting, never the browser.
create function public.start_featured_payment(p_merchant uuid, p_weeks int, p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_st jsonb; v_ref text; v_amount bigint;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if not exists (select 1 from public.merchant_members where merchant_id = p_merchant and user_id = p_user and role = 'owner') then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if p_weeks not in (1, 2, 4) then raise exception 'invalid_weeks' using errcode = '22023'; end if;
  v_st := public.featured_status(p_merchant);
  if not (v_st ->> 'verified')::boolean or not (v_st ->> 'listed')::boolean then raise exception 'list_first' using errcode = 'P0001'; end if;
  if (v_st ->> 'full')::boolean then raise exception 'featured_full' using errcode = 'P0001'; end if;
  v_amount := (v_st ->> 'week_kobo')::bigint * p_weeks;
  v_ref := 'FEA-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.featured_payments (merchant_id, reference, weeks, amount_kobo, created_by)
  values (p_merchant, v_ref, p_weeks, v_amount, p_user);
  return jsonb_build_object('reference', v_ref, 'amount_kobo', v_amount, 'weeks', p_weeks);
end $$;

-- The payment webhook: paid in full, the store is featured (weeks add on).
create function public.activate_featured(p_reference text, p_amount_kobo bigint) returns text
language plpgsql security definer set search_path = '' as $$
declare v public.featured_payments; v_until timestamptz;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into v from public.featured_payments where reference = p_reference for update;
  if not found then return 'not_found'; end if;
  if v.status <> 'pending' then return 'already_' || v.status; end if;
  if p_amount_kobo <> v.amount_kobo then
    update public.featured_payments set status = 'mismatch' where id = v.id;
    return 'mismatch';
  end if;
  update public.merchants set featured_until = greatest(coalesce(featured_until, now()), now()) + make_interval(days => 7 * v.weeks)
   where id = v.merchant_id returning featured_until into v_until;
  update public.featured_payments set status = 'paid', paid_at = now() where id = v.id;
  perform public.notify_store(v.merchant_id, 'Your store is Featured on Woriki Market',
    'It shows first, with a Featured label, until ' || to_char(v_until at time zone 'Africa/Lagos', 'FMDD Mon YYYY') || '.', 'info', '/market', 'See Market');
  return 'paid';
end $$;

revoke all on function public.featured_status(uuid), public.start_featured_payment(uuid, int, uuid), public.activate_featured(text, bigint)
  from public, anon, authenticated;
grant execute on function public.featured_status(uuid) to authenticated, service_role;
grant execute on function public.start_featured_payment(uuid, int, uuid), public.activate_featured(text, bigint) to service_role;

select 'migration 38 ok' as done;
