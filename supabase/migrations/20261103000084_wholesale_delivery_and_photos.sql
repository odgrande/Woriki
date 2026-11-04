-- Wholesale delivery and imported photos (3 Nov, M12 and M13).
--
-- M12a Courier prices at checkout for stores with their own courier account
--      (Shipbubble): the buyer picks a courier and pays its price with the goods,
--      straight to the store, exactly what the courier charges. Woriki adds
--      nothing and holds nothing. Then the courier the buyer paid for is booked.
-- M12b "Send to a bus park": a buyer in another state names the park they collect
--      from (and the bus company they like); the store sends it by bus with a
--      waybill. The store can charge a fixed bus fee at checkout, or the buyer pays
--      it at the park. On by default (wholesale sellers send this way every day).
-- M12c A limit for booking by itself: when the buyer did not pay for the courier,
--      Woriki books it alone only up to an amount the store sets (₦10,000 to
--      start); a dearer courier waits for the seller.
-- M13  Photos imported from another store (Shopify, WooCommerce, a spreadsheet)
--      are copied into Woriki's own photo storage, a few at a time, so they stay
--      after the old store closes.

-- ---------------------------------------------------------------- M12a + M12c
alter table public.merchant_shipping
  add column charge_buyer boolean not null default true,
  add column ask_above_kobo bigint default 1000000 check (ask_above_kobo is null or ask_above_kobo between 0 and 100000000);

-- The store's own courier prices are shown at checkout.
create function public.store_courier_checkout(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchant_shipping s join public.merchants m on m.id = s.merchant_id
                  where s.merchant_id = p_merchant and s.charge_buyer and m.status = 'active')
$$;
revoke all on function public.store_courier_checkout(uuid) from public, anon, authenticated;
grant execute on function public.store_courier_checkout(uuid) to service_role;

drop function public.shipping_status(uuid);
create function public.shipping_status(p_merchant uuid)
returns table (connected boolean, provider text, sender jsonb, auto_book boolean, category_id bigint, charge_buyer boolean, ask_above_kobo bigint)
language sql stable security definer set search_path = '' as $$
  select true, s.provider, s.sender - 'email', s.auto_book, s.category_id, s.charge_buyer, s.ask_above_kobo
    from public.merchant_shipping s where s.merchant_id = p_merchant and public.is_member(p_merchant)
$$;
revoke all on function public.shipping_status(uuid) from public, anon;
grant execute on function public.shipping_status(uuid) to authenticated;

-- Owner: buyers pay the courier at checkout, and the most Woriki books alone (null: no limit).
create function public.set_courier_rules(p_merchant uuid, p_charge_buyer boolean, p_ask_above_kobo bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_owner(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_ask_above_kobo is not null and (p_ask_above_kobo < 0 or p_ask_above_kobo > 100000000 or p_ask_above_kobo % 100 <> 0) then
    raise exception 'bad_amount' using errcode = '22023';
  end if;
  update public.merchant_shipping set charge_buyer = coalesce(p_charge_buyer, charge_buyer), ask_above_kobo = p_ask_above_kobo
   where merchant_id = p_merchant;
end $$;
revoke all on function public.set_courier_rules(uuid, boolean, bigint) from public, anon;
grant execute on function public.set_courier_rules(uuid, boolean, bigint) to authenticated;

-- Quotes say whose courier account they came from.
alter table public.delivery_quotes add column account text not null default 'woriki' check (account in ('woriki', 'store'));

create or replace function public.allow_delivery_quote(p_merchant_slug text, p_ip_hash text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select id into v_id from public.merchants where slug = p_merchant_slug;
  if v_id is null or not (public.woriki_delivery_on(v_id) or public.store_courier_checkout(v_id)) or not public.store_ready(v_id) then
    raise exception 'delivery_not_available' using errcode = 'P0001';
  end if;
  if p_ip_hash is not null and (select count(*) from public.delivery_quotes
       where ip_hash = p_ip_hash and created_at > now() - interval '30 minutes') >= 30 then
    raise exception 'too_many_quotes' using errcode = 'P0001';
  end if;
  delete from public.delivery_quotes where created_at < now() - interval '2 days'
     and id in (select id from public.delivery_quotes order by created_at limit 50);
  return v_id;
end $$;

-- The buyer's courier goes on their unpaid order. On the store's own account the fee is
-- exactly the courier's price and it is the store's money (delivery_by 'store').
create or replace function public.set_order_courier(p_order_reference text, p_quote_id uuid, p_courier_id text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare o public.orders; q public.delivery_quotes; c jsonb;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into o from public.orders where reference = p_order_reference for update;
  if not found or o.status <> 'pending_payment' then raise exception 'order_not_open' using errcode = 'P0001'; end if;
  if coalesce(o.delivery ->> 'method', '') <> 'delivery' then raise exception 'not_a_delivery' using errcode = 'P0001'; end if;
  select * into q from public.delivery_quotes where id = p_quote_id;
  if not found or q.merchant_id <> o.merchant_id or q.created_at < now() - interval '30 minutes' then
    raise exception 'quote_expired' using errcode = 'P0001';
  end if;
  select x into c from jsonb_array_elements(q.couriers) x where x ->> 'courier_id' = p_courier_id limit 1;
  if c is null then raise exception 'courier_not_offered' using errcode = 'P0001'; end if;
  update public.orders
     set delivery_by = q.account,
         delivery_fee_kobo = (c ->> 'fee_kobo')::bigint,
         courier_cost_kobo = (c ->> 'cost_kobo')::bigint,
         courier_choice = jsonb_build_object('courier_id', c ->> 'courier_id', 'service_code', c ->> 'service_code',
                            'name', c ->> 'name', 'request_token', q.request_token, 'quote_id', q.id, 'quoted_at', q.created_at),
         delivery = o.delivery || jsonb_build_object('courier', c ->> 'name')
   where id = o.id;
  return (c ->> 'fee_kobo')::bigint;
end $$;

-- ---------------------------------------------------------------- M12b bus parks
alter table public.merchants
  add column park_sending boolean not null default true,
  add column park_fee_kobo bigint not null default 0 check (park_fee_kobo between 0 and 10000000 and park_fee_kobo % 100 = 0);
grant update (park_sending, park_fee_kobo) on public.merchants to authenticated;

-- The delivery choice, kept with the order. A bus park order gets the store's bus fee (if it charges one at checkout).
create or replace function public.set_order_delivery(p_order_reference text, p_delivery jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v jsonb; v_method text; o public.orders; m public.merchants;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_delivery is null or jsonb_typeof(p_delivery) <> 'object' then return; end if;
  v_method := case p_delivery ->> 'method' when 'pickup' then 'pickup' when 'park' then 'park' else 'delivery' end;
  select * into o from public.orders where reference = p_order_reference for update;
  if not found then return; end if;
  if v_method = 'park' then
    select * into m from public.merchants where id = o.merchant_id;
    if not m.park_sending then raise exception 'park_not_offered' using errcode = 'P0001'; end if;
    if length(trim(coalesce(p_delivery ->> 'park', ''))) < 3 or length(trim(coalesce(p_delivery ->> 'city', ''))) < 2 then
      raise exception 'park_missing' using errcode = '22023';
    end if;
  end if;
  -- Keep only known fields, trimmed to sane lengths.
  v := jsonb_strip_nulls(jsonb_build_object(
    'method', v_method,
    'address', left(nullif(trim(p_delivery ->> 'address'), ''), 200),
    'city', left(nullif(trim(p_delivery ->> 'city'), ''), 80),
    'state', left(nullif(trim(p_delivery ->> 'state'), ''), 40),
    'note', left(nullif(trim(p_delivery ->> 'note'), ''), 200),
    'pickup', left(nullif(trim(p_delivery ->> 'pickup'), ''), 60),
    'park', case when v_method = 'park' then left(nullif(trim(p_delivery ->> 'park'), ''), 80) end,
    'company', case when v_method = 'park' then left(nullif(trim(p_delivery ->> 'company'), ''), 60) end,
    'courier', case when v_method = 'park' then 'Bus park' end));
  if v_method = 'park' and o.status = 'pending_payment' then
    update public.orders set delivery = v, delivery_by = 'store', delivery_fee_kobo = m.park_fee_kobo where id = o.id;
  else
    update public.orders set delivery = v where id = o.id;
  end if;
end $$;

-- What the checkout offers: the store's courier prices, bus parks and the bus fee.
create function public.store_delivery_options(p_slug text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'courier_prices', public.store_courier_checkout(m.id) and not public.woriki_delivery_on(m.id),
    'park', m.park_sending, 'park_fee_kobo', m.park_fee_kobo)
    from public.merchants m where m.slug = p_slug and m.deleted_at is null
$$;
revoke all on function public.store_delivery_options(text) from public;
grant execute on function public.store_delivery_options(text) to anon, authenticated;

-- ---------------------------------------------------------------- money stays the store's
-- A delivery fee the store charged (its own courier, or its bus fee) is the store's money,
-- like the goods: it counts in what Woriki owes a store it collected for (older stores),
-- and in the amount a WhatsApp order was paid. Woriki Delivery fees stay Woriki's (they pay the courier).
create or replace function public.order_fee_kobo(o public.orders) returns bigint language sql immutable set search_path = '' as $$
  select coalesce(o.processing_fee_kobo, ((o.subtotal_kobo + case when o.delivery_by = 'store' then o.delivery_fee_kobo else 0 end) * 200 + 9999) / 10000)
$$;

create or replace function public.set_order_processing_fee(p_order_reference text, p_fee_kobo bigint) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_fee_kobo is null or p_fee_kobo < 0 then return; end if;
  update public.orders
     set processing_fee_kobo = round(p_fee_kobo::numeric * (subtotal_kobo + case when delivery_by = 'store' then delivery_fee_kobo else 0 end)
                                     / greatest(subtotal_kobo + delivery_fee_kobo, 1))::bigint
   where reference = p_order_reference and paid_into is null;
end $$;

do $$
declare def text; fixed text;
begin
  -- What Woriki holds for a store: goods plus the store's own delivery fee.
  def := pg_get_functiondef('public.store_balance(uuid)'::regprocedure);
  fixed := replace(def, 'o.subtotal_kobo - o.platform_fee_kobo - public.order_fee_kobo(o) as net',
                        'o.subtotal_kobo + case when o.delivery_by = ''store'' then o.delivery_fee_kobo else 0 end - o.platform_fee_kobo - public.order_fee_kobo(o) as net');
  if fixed = def then raise exception 'store_balance: line not found'; end if;
  execute fixed;
  -- A WhatsApp order paid to the store: the amount includes the delivery fee shown to the buyer.
  def := pg_get_functiondef('public.confirm_direct_payment(uuid, text)'::regprocedure);
  fixed := replace(def, 'paid_amount_kobo = o.subtotal_kobo,', 'paid_amount_kobo = o.subtotal_kobo + o.delivery_fee_kobo,');
  if fixed = def then raise exception 'confirm_direct_payment: line not found'; end if;
  execute fixed;
  -- The tracking page shows the bus park and bus company.
  def := pg_get_functiondef('public.order_tracking(text)'::regprocedure);
  fixed := replace(def, '''pickup'', o.delivery->>''pickup'',', '''pickup'', o.delivery->>''pickup'', ''park'', o.delivery->>''park'', ''company'', o.delivery->>''company'',');
  if fixed = def then raise exception 'order_tracking: line not found'; end if;
  execute fixed;
end $$;

-- ---------------------------------------------------------------- M13 imported photos
create table public.photo_copies (
  id          bigint generated always as identity primary key,
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  src         text not null check (length(src) <= 1000),
  path        text check (length(path) <= 200),
  tries       int not null default 0,
  next_try_at timestamptz not null default now(),
  last_error  text check (length(last_error) <= 300),
  copied_at   timestamptz,
  created_at  timestamptz not null default now(),
  unique (merchant_id, src)
);
create index on public.photo_copies (next_try_at) where copied_at is null and tries < 4;
alter table public.photo_copies enable row level security;  -- no policies: server only
revoke all on public.photo_copies from anon, authenticated;

-- A photo link from another website: an external http(s) address that is not already Woriki's.
create function public.is_outside_photo(p text) returns boolean language sql immutable set search_path = '' as $$
  select p is not null and length(p) <= 1000 and p ~* '^https?://[^/]+'
     and p !~* '/storage/v1/object/public/products/' and p !~* '^https?://([a-z0-9-]+\.)?woriki\.(app|pages\.dev)(/|$)'
$$;

-- On save: a link already copied is swapped for the copy at once; a new one is queued.
create function public.queue_photo_copy() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_path text;
begin
  if not public.is_outside_photo(new.image_path) then return new; end if;
  select c.path into v_path from public.photo_copies c
   where c.merchant_id = new.merchant_id and c.src = new.image_path and c.copied_at is not null;
  if v_path is not null then new.image_path := v_path; return new; end if;
  insert into public.photo_copies (merchant_id, src) values (new.merchant_id, new.image_path)
  on conflict (merchant_id, src) do update set tries = 0, next_try_at = now(), last_error = null
   where public.photo_copies.copied_at is null and public.photo_copies.tries >= 4;  -- imported again: try again
  return new;
end $$;
create trigger queue_photo_copy before insert or update of image_path on public.product_variants
  for each row execute function public.queue_photo_copy();
create trigger queue_photo_copy before insert or update of image_path on public.bundles
  for each row execute function public.queue_photo_copy();

-- Photos already imported before today.
insert into public.photo_copies (merchant_id, src)
select distinct merchant_id, image_path from public.product_variants where public.is_outside_photo(image_path)
union
select distinct merchant_id, image_path from public.bundles where public.is_outside_photo(image_path)
on conflict (merchant_id, src) do nothing;

-- Woriki's job: the next photos to copy. Each is tried at most 4 times, waiting longer each time.
create function public.claim_photo_copies(p_limit int) returns table (id bigint, merchant_id uuid, src text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with c as (
    select x.id from public.photo_copies x
     where x.copied_at is null and x.tries < 4 and x.next_try_at <= now()
     order by x.next_try_at, x.id
     limit greatest(1, least(coalesce(p_limit, 8), 20))
     for update skip locked
  )
  update public.photo_copies x
     set tries = x.tries + 1, next_try_at = now() + make_interval(mins => 10 * (x.tries + 1) * (x.tries + 1))
    from c where x.id = c.id
  returning x.id, x.merchant_id, x.src;
end $$;

-- Copied: every product and bundle of that store using the old link now uses the copy.
create function public.photo_copied(p_id bigint, p_path text) returns int
language plpgsql security definer set search_path = '' as $$
declare r public.photo_copies; n int; b int;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into r from public.photo_copies where id = p_id for update;
  if not found then return 0; end if;
  if p_path is null or p_path !~ ('^' || r.merchant_id::text || '/imported-[0-9a-f]{16}\.(jpg|png|webp)$') then
    raise exception 'bad_path' using errcode = '22023';
  end if;
  update public.photo_copies set path = p_path, copied_at = now(), last_error = null where id = p_id;
  update public.product_variants set image_path = p_path where merchant_id = r.merchant_id and image_path = r.src;
  get diagnostics n = row_count;
  update public.bundles set image_path = p_path where merchant_id = r.merchant_id and image_path = r.src;
  get diagnostics b = row_count;
  return n + b;
end $$;

create function public.photo_copy_failed(p_id bigint, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.photo_copies set last_error = left(coalesce(p_error, 'failed'), 300) where id = p_id;
end $$;

-- For the seller (Switch page): photos waiting, copied, and ones that could not be copied.
create function public.my_photo_copies(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.is_member(p_merchant) then jsonb_build_object(
    'waiting', count(*) filter (where copied_at is null and tries < 4),
    'copied', count(*) filter (where copied_at is not null),
    'failed', count(*) filter (where copied_at is null and tries >= 4))
  end
  from public.photo_copies where merchant_id = p_merchant
$$;

revoke all on function public.is_outside_photo(text), public.queue_photo_copy(), public.claim_photo_copies(int),
  public.photo_copied(bigint, text), public.photo_copy_failed(bigint, text), public.my_photo_copies(uuid) from public, anon;
revoke all on function public.claim_photo_copies(int), public.photo_copied(bigint, text), public.photo_copy_failed(bigint, text) from authenticated;
grant execute on function public.claim_photo_copies(int), public.photo_copied(bigint, text), public.photo_copy_failed(bigint, text) to service_role;
grant execute on function public.my_photo_copies(uuid) to authenticated;

-- Every two minutes Woriki copies the next photos (the copy-photos function only works through the queue).
do $$
begin
  perform cron.unschedule('woriki-copy-photos') where exists (select 1 from cron.job where jobname = 'woriki-copy-photos');
  perform cron.schedule('woriki-copy-photos', '*/2 * * * *', $job$
    select net.http_post(
      url := 'https://otftabzkboedhzxusxtv.supabase.co/functions/v1/copy-photos',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90ZnRhYnprYm9lZGh6eHVzeHR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI0NzgyMzksImV4cCI6MjEwODA1NDIzOX0.M9AKkFpynHjLTgOf7mf6wRGvihLfwogTvBRF7e1Sreg'),
      body := '{}'::jsonb
    )
  $job$);
exception when others then
  raise warning 'photo copy schedule not created (%): photos stay on their old links until it is.', sqlerrm;
end $$;
