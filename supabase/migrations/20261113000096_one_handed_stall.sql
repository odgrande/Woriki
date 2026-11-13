-- One-handed stall (13 Nov 2026). Everything here makes a trader's day shorter:
--   1. Snap the waybill for credit sales (invoices), not only orders.
--   2. A paid sale keeps the buyer's name (and their record, when their number is known).
--   3. A store opens to buyers as soon as it is finished; Woriki reviews it afterwards.
--   4. A credit sale can be saved with the buyer's name only; the number comes when reminding.
--   5. "Today so far": sales, money in, who owes, low stock, and who sold what.
--   6. The 7pm summary also pops up on the owner's phone (free), with late payers.

-- ---------------------------------------------------------------- 1. Snap the waybill on a credit sale
alter table public.invoices
  add column if not exists goods_sent_at timestamptz,
  add column if not exists goods_courier text check (goods_courier is null or length(goods_courier) <= 80),
  add column if not exists goods_waybill text check (goods_waybill is null or length(goods_waybill) <= 80),
  add column if not exists goods_photo_path text check (goods_photo_path is null or length(goods_photo_path) <= 200),
  add column if not exists goods_driver_phone text check (goods_driver_phone is null or goods_driver_phone ~ '^\+?[0-9]{10,15}$');

create or replace function public.invoice_goods_sent(p_id uuid, p_courier text, p_waybill text, p_photo_path text, p_driver_phone text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; v_phone text := nullif(regexp_replace(coalesce(p_driver_phone, ''), '[\s().-]', '', 'g'), '');
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.member_can('invoices', i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.status not in ('sent', 'paid') or not i.take_stock then raise exception 'invalid_status_change' using errcode = '22023'; end if;
  if p_photo_path is null or p_photo_path not like i.merchant_id::text || '/%' or length(p_photo_path) > 200 then
    raise exception 'bad_photo' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  update public.invoices
     set goods_sent_at = now(), goods_courier = nullif(left(trim(coalesce(p_courier, '')), 80), ''),
         goods_waybill = nullif(left(trim(coalesce(p_waybill, '')), 80), ''), goods_photo_path = p_photo_path, goods_driver_phone = v_phone,
         updated_at = now()
   where id = i.id returning * into i;
  return jsonb_build_object('link', public.invoice_link(i.token), 'number', i.number);
end $$;
revoke all on function public.invoice_goods_sent(uuid, text, text, text, text) from public, anon;
grant execute on function public.invoice_goods_sent(uuid, text, text, text, text) to authenticated;

-- The buyer's invoice page shows the waybill photo, the carrier and the driver's number.
do $$
declare def text; fixed text;
begin
  def := pg_get_functiondef('public.invoice_public(text)'::regprocedure);
  fixed := replace(def, '''paid_at'', i.paid_at,',
    '''paid_at'', i.paid_at, ''goods'', case when i.goods_sent_at is null then null else jsonb_build_object(''at'', i.goods_sent_at, ''courier'', i.goods_courier, ''waybill'', i.goods_waybill, ''photo_path'', i.goods_photo_path, ''driver_phone'', i.goods_driver_phone) end,');
  if fixed = def then raise exception 'invoice_public: line not found'; end if;
  execute fixed;
end $$;

-- ---------------------------------------------------------------- 2. A paid sale keeps its buyer
alter table public.stock_movements
  add column if not exists buyer_name text check (buyer_name is null or length(buyer_name) <= 80),
  add column if not exists customer_id uuid references public.customers (id) on delete set null;

-- Built from the live definition, so the staff permission check already in it stays.
do $$
declare def text; fixed text;
begin
  def := pg_get_functiondef('public.record_stock_movement(uuid, integer, public.movement_reason, public.sales_channel, uuid, text, bigint)'::regprocedure);
  fixed := replace(def, 'p_amount_kobo bigint DEFAULT NULL::bigint)', 'p_amount_kobo bigint DEFAULT NULL::bigint, p_buyer text DEFAULT NULL::text, p_buyer_phone text DEFAULT NULL::text)');
  fixed := replace(fixed, 'created_by, amount_kobo)', 'created_by, amount_kobo, buyer_name, customer_id)');
  fixed := replace(fixed, 'auth.uid(), p_amount_kobo)',
    'auth.uid(), p_amount_kobo, nullif(left(trim(coalesce(p_buyer, '''')), 80), ''''),
          (select c.id from public.customers c where c.merchant_id = v_variant.merchant_id and p_buyer_phone is not null
              and c.phone = public.normalise_phone(p_buyer_phone) limit 1))');
  if fixed = def or position('p_buyer_phone' in fixed) = 0 or position('buyer_name, customer_id)' in fixed) = 0 then
    raise exception 'record_stock_movement: lines not found';
  end if;
  execute fixed;
end $$;
drop function public.record_stock_movement(uuid, integer, public.movement_reason, public.sales_channel, uuid, text, bigint);
revoke all on function public.record_stock_movement(uuid, integer, public.movement_reason, public.sales_channel, uuid, text, bigint, text, text) from public, anon;
grant execute on function public.record_stock_movement(uuid, integer, public.movement_reason, public.sales_channel, uuid, text, bigint, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------- 3. Open when finished, reviewed after
-- A new store opens to buyers as soon as it has 3 products, its WhatsApp number and its town.
-- It stays "pending" in Woriki Control's Approvals list until a founder has looked at it;
-- declining it still closes it at once.
create or replace function public.store_ready(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.merchants m
                  where m.id = p_merchant and m.status = 'active' and m.approval <> 'declined' and m.store_mode = 'live'
                    and m.delete_after is null)
     and public.store_finished(p_merchant)
$$;

create or replace function public.store_closed_reason(p_merchant uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when m.delete_after is not null or m.status = 'deleted' then 'closing'
    when m.status = 'suspended' then 'break'
    when m.store_mode <> 'live' then m.store_mode
    when m.approval = 'declined' then 'coming_soon'
    when not public.store_finished(m.id) then 'opening_soon'
  end
  from public.merchants m where m.id = p_merchant
$$;

-- ---------------------------------------------------------------- 4. Credit sale with a name only
do $$
declare def text; fixed text;
begin
  def := pg_get_functiondef('public.save_invoice(uuid, uuid, jsonb)'::regprocedure);
  fixed := replace(def, 'if v_credit and v_phone is null then raise exception ''phone_required'' using errcode = ''22023''; end if;',
    '-- A credit sale may be saved with the buyer''s name only: the number is asked for when reminding.');
  if fixed = def then raise exception 'save_invoice: phone line not found'; end if;
  execute fixed;
end $$;

-- The number for a buyer saved by name: every unpaid invoice of theirs gets it, and they join the store's buyers.
create or replace function public.set_debtor_phone(p_merchant uuid, p_name text, p_phone text) returns int
language plpgsql security definer set search_path = '' as $$
declare v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[\s().-]', '', 'g'), ''); v_n int;
begin
  if not public.member_can('invoices', p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  if v_phone is null or v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  if length(trim(coalesce(p_name, ''))) < 1 then raise exception 'buyer_required' using errcode = '22023'; end if;
  update public.invoices set buyer_phone = v_phone, updated_at = now()
   where merchant_id = p_merchant and status = 'sent' and buyer_phone is null and lower(trim(buyer_name)) = lower(trim(p_name));
  get diagnostics v_n = row_count;
  insert into public.customers (merchant_id, name, phone) values (p_merchant, left(trim(p_name), 80), public.normalise_phone(v_phone))
  on conflict (merchant_id, phone) do nothing;
  return v_n;
end $$;
revoke all on function public.set_debtor_phone(uuid, text, text) from public, anon;
grant execute on function public.set_debtor_phone(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------- 5. Today so far, and who sold what
-- Sold: paid orders, stall sales and goods given on credit today. Money in: stall sales, orders
-- paid today and invoice payments recorded today. "Who sold what" comes from who recorded each
-- sale or payment; the owner sees everyone, staff see only themselves.
create or replace function public.today_summary(p_merchant uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_from timestamptz := date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos';
  v_owner boolean;
  v jsonb;
begin
  if not public.is_member(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  v_owner := exists (select 1 from public.merchant_members mm where mm.merchant_id = p_merchant and mm.user_id = auth.uid() and mm.role = 'owner')
          or public.is_service_role();
  with people as (
    -- Stall and spoken sales (paid), and goods given on credit (no money yet).
    select sm.created_by as who, -sm.delta as pieces, coalesce(sm.amount_kobo, 0) as sold, coalesce(sm.amount_kobo, 0) as received, 1 as sales
      from public.stock_movements sm
     where sm.merchant_id = p_merchant and sm.reason = 'sale' and sm.order_id is null and sm.created_at >= v_from
    union all
    -- Orders whose money the store confirmed (Payment received).
    select e.created_by, 0, o.subtotal_kobo + o.delivery_fee_kobo, o.subtotal_kobo + o.delivery_fee_kobo, 1
      from public.order_events e join public.orders o on o.id = e.order_id
     where e.merchant_id = p_merchant and e.status = 'paid' and e.created_at >= v_from and e.created_by is not null
       -- An invoice paid in full also becomes an order: its money is already counted below.
       and not exists (select 1 from public.invoices iv where iv.order_id = o.id)
    union all
    -- Money recorded on invoices (a debtor paying).
    select ip.recorded_by, 0, 0, ip.amount_kobo, 0
      from public.invoice_payments ip
     where ip.merchant_id = p_merchant and ip.created_at >= v_from
  ),
  credit as (
    select coalesce(sum(i.total_kobo), 0) as kobo from public.invoices i
     where i.merchant_id = p_merchant and i.credit and i.stock_taken_at >= v_from
  ),
  by_person as (
    select p.who, sum(p.sales)::int as sales, sum(p.pieces)::int as pieces, sum(p.sold)::bigint as sold_kobo, sum(p.received)::bigint as received_kobo
      from people p where p.who is not null and (v_owner or p.who = auth.uid())
     group by p.who
  )
  select jsonb_build_object(
    'sold_kobo', (select coalesce(sum(p.sold), 0) from people p) + (select kobo from credit)
                 + (select coalesce(sum(o.subtotal_kobo + o.delivery_fee_kobo), 0) from public.orders o
                     where o.merchant_id = p_merchant and o.paid_at >= v_from and o.pay_route = 'online'),
    'received_kobo', (select coalesce(sum(p.received), 0) from people p),
    'credit_kobo', (select kobo from credit),
    'owed_kobo', (select coalesce(sum(i.total_kobo - i.paid_kobo), 0) from public.invoices i
                   where i.merchant_id = p_merchant and i.status = 'sent' and i.total_kobo > i.paid_kobo),
    'late', (select count(distinct coalesce(i.buyer_phone, lower(i.buyer_name))) from public.invoices i
              where i.merchant_id = p_merchant and i.status = 'sent' and i.total_kobo > i.paid_kobo
                and i.due_date <= (now() at time zone 'Africa/Lagos')::date),
    'low', (select count(*) from public.product_variants pv where pv.merchant_id = p_merchant and pv.is_active
             and pv.stock_on_hand - pv.stock_reserved <= coalesce((select (m.alerts->>'low_stock_at')::int from public.merchants m where m.id = p_merchant), 3)),
    'owner', v_owner,
    'people', (select coalesce(jsonb_agg(jsonb_build_object(
                  'name', case when b.who = auth.uid() then 'You' else split_part(coalesce(u.email::text, 'Staff'), '@', 1) end,
                  'role', mm.role, 'sales', b.sales, 'pieces', b.pieces, 'sold_kobo', b.sold_kobo, 'received_kobo', b.received_kobo)
                  order by b.sold_kobo desc), '[]'::jsonb)
                 from by_person b left join auth.users u on u.id = b.who
                 left join public.merchant_members mm on mm.merchant_id = p_merchant and mm.user_id = b.who)
  ) into v;
  return v;
end $$;
revoke all on function public.today_summary(uuid) from public, anon;
grant execute on function public.today_summary(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------- 6. The 7pm summary on the owner's phone
-- Free, owners only (staff do not get the store's totals). The words are in the sender (push.ts).
create or replace function public.push_targets(p_notification bigint) returns table (endpoint text, p256dh text, auth text)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with n as (
    update public.notifications x set pushed_at = now()
     where x.id = p_notification and x.pushed_at is null
       and x.kind in ('new_order', 'order_update', 'low_stock', 'wholesale_request', 'store_message', 'new_sign_in', 'authenticator_added', 'authenticator_removed', 'push_test', 'daily_summary')
    returning x.kind, x.merchant_id, x.order_id, x.data
  )
  select distinct s.endpoint, s.p256dh, s.auth
    from n join public.push_subscriptions s on
      (n.kind = 'push_test' and s.user_id = (n.data ->> 'user_id')::uuid and s.endpoint = n.data ->> 'endpoint')
      or (n.kind in ('new_sign_in', 'authenticator_added', 'authenticator_removed') and s.user_id = (n.data ->> 'user_id')::uuid)
      or (n.kind = 'order_update' and s.order_id = n.order_id and public.is_pro(n.merchant_id))
      or (n.kind = 'daily_summary' and s.user_id in (
        select mm.user_id from public.merchant_members mm where mm.merchant_id = n.merchant_id and mm.role = 'owner'))
      or (n.kind not in ('order_update', 'new_sign_in', 'authenticator_added', 'authenticator_removed', 'push_test', 'daily_summary')
          and (n.kind = 'new_order' or public.is_pro(n.merchant_id)) and s.user_id in (
        select mm.user_id from public.merchant_members mm
         where mm.merchant_id = n.merchant_id
           and (mm.role = 'owner'
             or (public.is_pro(n.merchant_id) and mm.role = 'staff'
                 and (case n.kind when 'new_order' then 'orders' when 'low_stock' then 'stock' else 'buyers' end) = any(mm.permissions)))));
end $$;
