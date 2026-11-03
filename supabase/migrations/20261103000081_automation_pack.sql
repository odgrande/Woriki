-- Automation pack (3 Nov), before the 15 Nov freeze. Everything works with what is already
-- there: invoices become orders, so sales, profit, the buyers map, reorder nudges and the
-- monthly records all see them.
--
--  1. Who owes me (free): credit sales are invoices marked "goods given now". Their stock
--     comes off when they are sent, the buyer joins the store's buyers, overdue reminders
--     go out by themselves, and paying in full turns them into a paid order as before.
--  2. Running out (free): each product's sales speed over 28 days, days left, and how many
--     to reorder for the next 30 days.
--  3. Profit (free): a cost price per product option, kept with each sale as it happens.
--  4. Reorder nudges (Pro): buyers who order regularly and are now late.
--  5. Unpaid follow-up (free): a buyer who held items and has not paid gets one reminder.
--  6. Reviews (free): buyers rate delivered orders; stores and the Market show the stars.
--  7. Morning price list (Pro) and 8. monthly records (Pro): emails that arrive by themselves.
--  9. A buyer who already has an unpaid order is asked before a second one is made.
-- 11. Cart recovery: a signed-in buyer's cart is kept, and one email goes out if they leave it.
-- 10. The Pro trial lasts 30 days. Automatic courier booking is on for new courier accounts.

-- ---------------------------------------------------------------------------
-- 3. Profit: cost prices, kept with each sale
-- ---------------------------------------------------------------------------
alter table public.product_variants add column cost_price_kobo bigint check (cost_price_kobo >= 0);
grant insert (cost_price_kobo), update (cost_price_kobo) on public.product_variants to authenticated;
-- Per piece, as it was when the sale happened (a later change of cost does not rewrite history).
alter table public.order_items add column cost_kobo bigint check (cost_kobo >= 0);
-- Stall sales: the cost of the pieces sold.
alter table public.stock_movements add column cost_kobo bigint check (cost_kobo >= 0);

create function public.snap_item_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cost_kobo is null then
    select v.cost_price_kobo into new.cost_kobo from public.product_variants v where v.id = new.variant_id;
  end if;
  return new;
end $$;
create trigger order_items_cost before insert on public.order_items for each row execute function public.snap_item_cost();

create function public.snap_sale_cost() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.reason = 'sale' and new.amount_kobo is not null and new.cost_kobo is null and new.delta < 0 then
    select v.cost_price_kobo * (-new.delta) into new.cost_kobo from public.product_variants v where v.id = new.variant_id;
  end if;
  return new;
end $$;
create trigger stock_movements_cost before insert on public.stock_movements for each row execute function public.snap_sale_cost();

-- Sales and profit for a period: paid orders (website, WhatsApp, paid invoices) and stall sales.
-- Profit counts only what has a cost price; "covered" says how much of the sales that is.
create function public.profit_between(p_merchant uuid, p_from timestamptz, p_to timestamptz)
returns table (sales_kobo bigint, profit_kobo bigint, covered_kobo bigint)
language sql stable security definer set search_path = '' as $$
  with items as (
    select i.line_total_kobo as sale, case when i.cost_kobo is not null then i.line_total_kobo - i.quantity::bigint * i.cost_kobo end as profit
      from public.orders o join public.order_items i on i.order_id = o.id
     where o.merchant_id = p_merchant and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered')
       and coalesce(o.paid_at, o.paid_direct_at) >= p_from and coalesce(o.paid_at, o.paid_direct_at) < p_to
    union all
    select m.amount_kobo, case when m.cost_kobo is not null then m.amount_kobo - m.cost_kobo end
      from public.stock_movements m
     where m.merchant_id = p_merchant and m.reason = 'sale' and m.order_id is null and m.amount_kobo is not null
       and m.created_at >= p_from and m.created_at < p_to
  )
  select coalesce(sum(sale), 0)::bigint, coalesce(sum(profit), 0)::bigint, coalesce(sum(sale) filter (where profit is not null), 0)::bigint
    from items
   where public.is_member(p_merchant)
$$;
revoke all on function public.profit_between(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.profit_between(uuid, timestamptz, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 1. Who owes me: credit sales on invoices
-- ---------------------------------------------------------------------------
alter table public.invoices add column credit boolean not null default false;
alter table public.invoices add column stock_taken_at timestamptz;

create or replace function public.save_invoice(p_merchant uuid, p_id uuid, p jsonb) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  i public.invoices; m public.merchants; v_seq int; l jsonb; n int := 0;
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'buyer_phone', ''), '[\s().-]', '', 'g'), '');
  v_email text := nullif(lower(trim(coalesce(p ->> 'buyer_email', ''))), '');
  v_credit boolean := coalesce((p ->> 'credit')::boolean, false);
begin
  if not public.is_member(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(trim(coalesce(p ->> 'buyer_name', ''))) < 1 then raise exception 'buyer_required' using errcode = '22023'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  -- A credit sale needs the buyer's number: reminders and the buyer's record go by it.
  if v_credit and v_phone is null then raise exception 'phone_required' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email' using errcode = '22023'; end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') = 0 then raise exception 'lines_required' using errcode = '22023'; end if;
  if jsonb_array_length(p -> 'lines') > 200 then raise exception 'too_many_lines' using errcode = '22023'; end if;

  if p_id is null then
    select * into m from public.merchants where id = p_merchant for update;   -- one number at a time per store
    -- Free: 10 invoices a month; credit sales (Who owes me) are not counted.
    if not v_credit and not public.is_pro(p_merchant) and (select count(*) from public.invoices where merchant_id = p_merchant and not credit
         and created_at >= date_trunc('month', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos') >= 10 then
      raise exception 'invoice_limit' using errcode = 'P0001';
    end if;
    select coalesce(max(seq), 0) + 1 into v_seq from public.invoices where merchant_id = p_merchant;
    insert into public.invoices (merchant_id, seq, number, buyer_name, pay_note, created_by)
    values (p_merchant, v_seq, 'INV-' || lpad(v_seq::text, 4, '0'), trim(p ->> 'buyer_name'), m.pay_note, auth.uid())
    returning * into i;
  else
    select * into i from public.invoices where id = p_id and merchant_id = p_merchant for update;
    if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
    -- Paid, cancelled, part-paid, or goods already given: the invoice stays as it is.
    if i.status in ('paid', 'cancelled') or i.paid_kobo > 0 or i.stock_taken_at is not null then raise exception 'invoice_locked' using errcode = 'P0001'; end if;
  end if;

  update public.invoices set
    buyer_name = left(trim(p ->> 'buyer_name'), 120),
    buyer_business = nullif(left(trim(coalesce(p ->> 'buyer_business', '')), 120), ''),
    buyer_phone = v_phone, buyer_email = v_email,
    buyer_address = nullif(left(trim(coalesce(p ->> 'buyer_address', '')), 300), ''),
    issue_date = coalesce(nullif(p ->> 'issue_date', '')::date, issue_date),
    due_date = nullif(p ->> 'due_date', '')::date,
    discount_kobo = greatest(coalesce((p ->> 'discount_kobo')::bigint, 0), 0),
    delivery_kobo = greatest(coalesce((p ->> 'delivery_kobo')::bigint, 0), 0),
    vat_percent = least(greatest(coalesce((p ->> 'vat_percent')::numeric, 0), 0), 50),
    notes = nullif(left(trim(coalesce(p ->> 'notes', '')), 1000), ''),
    pay_note = case when p ? 'pay_note' then nullif(left(trim(coalesce(p ->> 'pay_note', '')), 300), '') else pay_note end,
    credit = v_credit,
    -- Goods given on credit always come off stock.
    take_stock = v_credit or coalesce((p ->> 'take_stock')::boolean, true)
   where id = i.id;

  delete from public.invoice_lines where invoice_id = i.id;
  for l in select * from jsonb_array_elements(p -> 'lines') loop
    if nullif(l ->> 'variant_id', '') is not null and not exists (
      select 1 from public.product_variants v where v.id = (l ->> 'variant_id')::uuid and v.merchant_id = p_merchant) then
      raise exception 'bad_product' using errcode = '22023';
    end if;
    if length(trim(coalesce(l ->> 'description', ''))) < 1 then raise exception 'line_description_required' using errcode = '22023'; end if;
    if coalesce((l ->> 'quantity')::int, 0) < 1 then raise exception 'bad_quantity' using errcode = '22023'; end if;
    if coalesce((l ->> 'unit_price_kobo')::bigint, -1) < 0 then raise exception 'bad_price' using errcode = '22023'; end if;
    insert into public.invoice_lines (invoice_id, merchant_id, variant_id, description, quantity, unit_price_kobo, position)
    values (i.id, p_merchant, nullif(l ->> 'variant_id', '')::uuid, left(trim(l ->> 'description'), 200), (l ->> 'quantity')::int, (l ->> 'unit_price_kobo')::bigint, n);
    n := n + 1;
  end loop;
  perform public.invoice_recalc(i.id);
  select * into i from public.invoices where id = i.id;
  if i.discount_kobo > i.subtotal_kobo then raise exception 'discount_too_big' using errcode = '22023'; end if;
  return i;
end $$;

-- Sent: the buyer joins the store's buyers (by phone), and goods given on credit come off stock now.
create or replace function public.send_invoice(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; m public.merchants; l record;
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.is_member(i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.status = 'cancelled' then raise exception 'invoice_cancelled' using errcode = 'P0001'; end if;
  if i.total_kobo <= 0 then raise exception 'nothing_to_pay' using errcode = '22023'; end if;
  update public.invoices set status = case when status = 'draft' then 'sent' else status end, sent_at = coalesce(sent_at, now()) where id = p_id returning * into i;
  select * into m from public.merchants where id = i.merchant_id;
  if i.buyer_phone is not null then
    insert into public.customers (merchant_id, name, phone, email) values (i.merchant_id, left(i.buyer_name, 80), public.normalise_phone(i.buyer_phone), i.buyer_email)
    on conflict (merchant_id, phone) do nothing;
  end if;
  if i.credit and i.take_stock and i.stock_taken_at is null and i.status <> 'paid' then
    for l in select variant_id, sum(quantity)::int q from public.invoice_lines
              where invoice_id = i.id and variant_id is not null group by variant_id order by variant_id loop
      update public.product_variants set stock_on_hand = stock_on_hand - l.q where id = l.variant_id;
      insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, note, created_by)
      values (i.merchant_id, l.variant_id, -l.q, 'sale', 'whatsapp', 'Credit · ' || i.number, auth.uid());
    end loop;
    update public.invoices set stock_taken_at = now() where id = i.id returning * into i;
  end if;
  if i.buyer_email is not null then
    perform public.enqueue_notification('invoice_sent', 'invoice:' || i.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
      i.merchant_id, null, null, i.buyer_email,
      jsonb_build_object('number', i.number, 'store_name', m.name, 'buyer', i.buyer_name, 'total_kobo', i.total_kobo,
                         'due_date', i.due_date, 'link', public.invoice_link(i.token), 'credit', i.credit));
  end if;
  return jsonb_build_object('link', public.invoice_link(i.token), 'number', i.number, 'emailed', i.buyer_email is not null);
end $$;

-- Paid in full: a paid order, as before. Goods already given on credit do not come off stock twice.
create or replace function public.record_invoice_payment(p_id uuid, p_amount_kobo bigint, p_method text, p_note text default null, p_received_on date default null) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; c public.customers; o public.orders; l record; v_goods bigint; v_tier public.customer_tier;
begin
  perform public.need_strong_sign_in();
  perform public.need_settled_authenticator();
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.is_member(i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.status in ('draft', 'cancelled', 'paid') then raise exception 'invalid_status_change' using errcode = '22023', detail = i.status; end if;
  if p_method not in ('transfer', 'cash', 'pos', 'other') then raise exception 'bad_method' using errcode = '22023'; end if;
  if coalesce(p_amount_kobo, 0) <= 0 or p_amount_kobo > i.total_kobo - i.paid_kobo then raise exception 'bad_amount' using errcode = '22023'; end if;
  insert into public.invoice_payments (invoice_id, merchant_id, amount_kobo, method, note, received_on, recorded_by)
  values (i.id, i.merchant_id, p_amount_kobo, p_method, nullif(left(trim(coalesce(p_note, '')), 200), ''),
          coalesce(p_received_on, (now() at time zone 'Africa/Lagos')::date), auth.uid());
  update public.invoices set paid_kobo = paid_kobo + p_amount_kobo, updated_at = now() where id = i.id returning * into i;
  if i.paid_kobo < i.total_kobo then return i; end if;

  update public.invoices set status = 'paid', paid_at = now() where id = i.id returning * into i;
  if not i.take_stock then return i; end if;
  -- Product lines become a paid order (paid to the store directly) when the buyer has a phone number.
  select coalesce(sum(quantity::bigint * unit_price_kobo), 0) into v_goods from public.invoice_lines
   where invoice_id = i.id and variant_id is not null and unit_price_kobo > 0;
  if i.buyer_phone is not null and v_goods > 0 then
    insert into public.customers (merchant_id, name, phone) values (i.merchant_id, left(i.buyer_name, 80), public.normalise_phone(i.buyer_phone))
    on conflict (merchant_id, phone) do nothing;
    select * into c from public.customers where merchant_id = i.merchant_id and phone = public.normalise_phone(i.buyer_phone);
    insert into public.orders (merchant_id, customer_id, channel, status, subtotal_kobo, paid_amount_kobo, paid_direct_at, pay_route, buyer_name, buyer_email, delivery)
    values (i.merchant_id, c.id, 'whatsapp', 'paid', v_goods, i.total_kobo, now(), 'direct', left(i.buyer_name, 80), i.buyer_email,
            case when i.buyer_address is not null then jsonb_build_object('method', 'delivery', 'address', i.buyer_address) end)
    returning * into o;
    update public.invoices set order_id = o.id where id = i.id returning * into i;
  end if;
  for l in select variant_id, sum(quantity)::int q, min(unit_price_kobo) price from public.invoice_lines
            where invoice_id = i.id and variant_id is not null group by variant_id order by variant_id loop
    if o.id is not null and l.price > 0 then
      select case when l.price <= v.wholesale_price_kobo then 'wholesale' else 'retail' end::public.customer_tier into v_tier
        from public.product_variants v where v.id = l.variant_id;
      insert into public.order_items (order_id, merchant_id, variant_id, quantity, unit_price_kobo, price_tier)
      values (o.id, i.merchant_id, l.variant_id, l.q, l.price, v_tier);
    end if;
    if i.stock_taken_at is null then
      update public.product_variants set stock_on_hand = stock_on_hand - l.q where id = l.variant_id;
      insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, order_id, note, created_by)
      values (i.merchant_id, l.variant_id, -l.q, 'sale', 'whatsapp', o.id, 'Invoice ' || i.number, auth.uid());
    end if;
  end loop;
  if i.stock_taken_at is null then update public.invoices set stock_taken_at = now() where id = i.id returning * into i; end if;
  if o.id is not null then
    -- Already with the buyer when it was a credit sale: delivered, not waiting to be packed.
    if i.credit then update public.orders set status = 'delivered' where id = o.id; end if;
    insert into public.order_events (order_id, merchant_id, status, note, created_by)
    values (o.id, i.merchant_id, case when i.credit then 'delivered'::public.order_status else 'paid'::public.order_status end,
            'Invoice ' || i.number || case when i.credit then ' (credit) paid in full' else ' paid to the store directly' end, auth.uid());
  end if;
  return i;
end $$;

-- Cancelled before any payment: goods given on credit come back to stock (they were returned).
create or replace function public.cancel_invoice(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; l record;
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.is_member(i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.paid_kobo > 0 or i.status = 'paid' then raise exception 'invoice_locked' using errcode = 'P0001'; end if;
  if i.credit and i.stock_taken_at is not null then
    for l in select variant_id, sum(quantity)::int q from public.invoice_lines
              where invoice_id = i.id and variant_id is not null group by variant_id order by variant_id loop
      update public.product_variants set stock_on_hand = stock_on_hand + l.q where id = l.variant_id;
      insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, note, created_by)
      values (i.merchant_id, l.variant_id, l.q, 'return', 'whatsapp', 'Credit cancelled · ' || i.number, auth.uid());
    end loop;
  end if;
  update public.invoices set status = 'cancelled', cancelled_at = now() where id = p_id;
end $$;

-- Overdue reminders: free for credit sales, Pro for other invoices.
do $$
declare def text; fixed text;
begin
  select pg_get_functiondef('public.send_invoice_reminders()'::regprocedure) into def;
  fixed := replace(def, 'and public.is_pro(inv.merchant_id)', 'and (inv.credit or public.is_pro(inv.merchant_id))');
  if fixed = def then raise exception 'send_invoice_reminders: Pro check not found'; end if;
  execute fixed;
end $$;

-- Who owes the store, by buyer: what is left to pay on sent invoices, oldest due first.
create function public.who_owes_me(p_merchant uuid)
returns table (buyer text, phone text, owed_kobo bigint, invoices int, credit_invoices int, oldest_due date, days_overdue int, token text, number text)
language sql stable security definer set search_path = '' as $$
  select max(i.buyer_name), i.buyer_phone, sum(i.total_kobo - i.paid_kobo)::bigint, count(*)::int, (count(*) filter (where i.credit))::int,
         min(i.due_date),
         greatest(((now() at time zone 'Africa/Lagos')::date - min(i.due_date)), 0)::int,
         (array_agg(i.token order by i.due_date nulls last, i.issue_date))[1],
         (array_agg(i.number order by i.due_date nulls last, i.issue_date))[1]
    from public.invoices i
   where i.merchant_id = p_merchant and i.status = 'sent' and i.total_kobo > i.paid_kobo and public.is_member(p_merchant)
   group by coalesce(i.buyer_phone, lower(i.buyer_name)), i.buyer_phone
   order by min(i.due_date) nulls last, 3 desc
$$;
revoke all on function public.who_owes_me(uuid) from public, anon;
grant execute on function public.who_owes_me(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Running out: sales speed, days left, how many to reorder
-- ---------------------------------------------------------------------------
create function public.stock_forecast(p_merchant uuid)
returns table (variant_id uuid, product text, label text, available int, sold_28d int, days_left int, reorder int)
language sql stable security definer set search_path = '' as $$
  select v.id, p.name, v.label, (v.stock_on_hand - v.stock_reserved)::int, s.sold::int,
         greatest(floor((v.stock_on_hand - v.stock_reserved) / (s.sold / 28.0)), 0)::int,
         greatest(ceil(s.sold / 28.0 * 30 - (v.stock_on_hand - v.stock_reserved)), 0)::int
    from public.product_variants v
    join public.products p on p.id = v.product_id
    -- Sales less what came back (undone payments, cancelled credit) in the last 28 days.
    join lateral (select -coalesce(sum(m.delta), 0) as sold from public.stock_movements m
                   where m.variant_id = v.id and m.reason in ('sale', 'return') and m.created_at > now() - interval '28 days') s on true
   where v.merchant_id = p_merchant and v.is_active and p.is_active and not coalesce(p.is_digital, false)
     and s.sold > 0 and public.is_member(p_merchant)
   order by 6, 2, 3
$$;
revoke all on function public.stock_forecast(uuid) from public, anon;
grant execute on function public.stock_forecast(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Reorder nudges: regular buyers who are now late (shown on Pro)
-- ---------------------------------------------------------------------------
create function public.reorder_due(p_merchant uuid)
returns table (customer_id uuid, name text, phone text, orders int, every_days int, last_order date, days_since int, usual text)
language sql stable security definer set search_path = '' as $$
  with o as (
    select c.id, c.name, c.phone, count(*)::int n,
           min(coalesce(x.paid_at, x.paid_direct_at)) first_at, max(coalesce(x.paid_at, x.paid_direct_at)) last_at,
           (array_agg(x.id order by coalesce(x.paid_at, x.paid_direct_at) desc))[1] last_id
      from public.customers c join public.orders x on x.customer_id = c.id
     where c.merchant_id = p_merchant and x.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered')
       and coalesce(x.paid_at, x.paid_direct_at) > now() - interval '365 days'
     group by c.id, c.name, c.phone
  )
  select o.id, o.name, o.phone, o.n,
         greatest(round(extract(epoch from (o.last_at - o.first_at)) / 86400 / (o.n - 1)), 1)::int,
         (o.last_at at time zone 'Africa/Lagos')::date,
         ((now() at time zone 'Africa/Lagos')::date - (o.last_at at time zone 'Africa/Lagos')::date)::int,
         (select string_agg(distinct p.name, ', ') from public.order_items i join public.product_variants v on v.id = i.variant_id
            join public.products p on p.id = v.product_id where i.order_id = o.last_id)
    from o
   where o.n >= 3 and public.is_member(p_merchant)
     and ((now() at time zone 'Africa/Lagos')::date - (o.last_at at time zone 'Africa/Lagos')::date)
         between greatest(round(extract(epoch from (o.last_at - o.first_at)) / 86400 / (o.n - 1)), 1) + 2
             and greatest(round(extract(epoch from (o.last_at - o.first_at)) / 86400 / (o.n - 1)), 1) * 3 + 2
   order by 7 desc
$$;
revoke all on function public.reorder_due(uuid) from public, anon;
grant execute on function public.reorder_due(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Unpaid follow-up: one reminder to a buyer who held items and has not paid
-- ---------------------------------------------------------------------------
alter table public.orders add column unpaid_reminded_at timestamptz;
create function public.remind_unpaid_orders() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in select o.id, o.merchant_id, o.customer_id, o.reference, o.tracking_token, o.subtotal_kobo, o.hold_expires_at, o.buyer_email, o.buyer_name, m.name store_name
             from public.orders o join public.merchants m on m.id = o.merchant_id
            where o.status = 'pending_payment' and o.buyer_email is not null and o.unpaid_reminded_at is null
              and o.created_at < now() - interval '1 hour' and o.hold_expires_at > now() + interval '1 hour' and m.status = 'active'
            for update of o skip locked loop
    perform public.enqueue_notification('unpaid_reminder', 'unpaid:' || r.id, r.merchant_id, r.id, r.customer_id, r.buyer_email,
      jsonb_build_object('store_name', r.store_name, 'reference', r.reference, 'tracking_token', r.tracking_token,
                         'total_kobo', r.subtotal_kobo, 'hold_expires_at', r.hold_expires_at, 'buyer', r.buyer_name));
    update public.orders set unpaid_reminded_at = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.remind_unpaid_orders() from public, anon, authenticated;
grant execute on function public.remind_unpaid_orders() to service_role;

-- ---------------------------------------------------------------------------
-- 6. Reviews of delivered orders
-- ---------------------------------------------------------------------------
create table public.reviews (
  id          uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  order_id    uuid not null unique references public.orders (id) on delete cascade,
  rating      int not null check (rating between 1 and 5),
  comment     text check (char_length(comment) <= 400),
  buyer       text not null check (char_length(buyer) between 1 and 40),
  hidden      boolean not null default false,
  hidden_reason text check (char_length(hidden_reason) <= 200),
  created_at  timestamptz not null default now()
);
create index on public.reviews (merchant_id, created_at desc) where not hidden;
alter table public.reviews enable row level security;
-- The store's team reads its own reviews; everything else goes through the functions below.
create policy reviews_member_read on public.reviews for select to authenticated using (public.is_member(merchant_id));
grant select on public.reviews to authenticated;
grant all on public.reviews to service_role;
alter table public.orders add column review_requested_at timestamptz;

-- The tracking page: can this order be reviewed, and what was said.
create function public.order_review(p_tracking_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'can', o.status = 'delivered' and r.id is null and o.updated_at > now() - interval '60 days',
    'review', case when r.id is not null then jsonb_build_object('rating', r.rating, 'comment', r.comment) end)
    from public.orders o left join public.reviews r on r.order_id = o.id
   where o.tracking_token = p_tracking_token
$$;

create function public.leave_review(p_tracking_token text, p_rating int, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_name text;
begin
  select * into o from public.orders where tracking_token = p_tracking_token;
  if not found then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if o.status <> 'delivered' then raise exception 'not_delivered' using errcode = '22023'; end if;
  if coalesce(p_rating, 0) not between 1 and 5 then raise exception 'bad_rating' using errcode = '22023'; end if;
  select coalesce(nullif(split_part(trim(coalesce(o.buyer_name, c.name)), ' ', 1), ''), 'A buyer') into v_name
    from public.customers c where c.id = o.customer_id;
  insert into public.reviews (merchant_id, order_id, rating, comment, buyer)
  values (o.merchant_id, o.id, p_rating, nullif(left(trim(coalesce(p_comment, '')), 400), ''), left(coalesce(v_name, 'A buyer'), 40));
exception when unique_violation then
  raise exception 'already_reviewed' using errcode = '23505';
end $$;

-- What buyers see on the store: the average, the count and the latest ones (hidden ones never).
create function public.store_reviews(p_merchant_slug text, p_limit int default 6) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'count', count(r.id), 'average', round(avg(r.rating)::numeric, 1),
    'latest', coalesce((select jsonb_agg(x) from (
        select r2.rating, r2.comment, r2.buyer, r2.created_at from public.reviews r2
         where r2.merchant_id = m.id and not r2.hidden order by r2.created_at desc limit least(greatest(p_limit, 1), 20)) x), '[]'::jsonb))
    from public.merchants m left join public.reviews r on r.merchant_id = m.id and not r.hidden
   where m.slug = p_merchant_slug and m.status = 'active'
   group by m.id
$$;

-- Stars for the Market cards, many stores at once.
create function public.store_ratings(p_slugs text[]) returns table (slug text, average numeric, reviews int)
language sql stable security definer set search_path = '' as $$
  select m.slug, round(avg(r.rating)::numeric, 1), count(r.id)::int
    from public.merchants m join public.reviews r on r.merchant_id = m.id and not r.hidden
   where m.slug = any(p_slugs[1:200]) and m.status = 'active'
   group by m.slug
$$;

-- Founders hide a review that breaks the rules (insults, phone numbers, not about the order).
create function public.admin_hide_review(p_id uuid, p_hidden boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reviews;
begin
  perform public.admin_guard();
  update public.reviews set hidden = p_hidden, hidden_reason = case when p_hidden then left(nullif(trim(coalesce(p_reason, '')), ''), 200) end
   where id = p_id returning * into r;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform public.admin_log(case when p_hidden then 'review.hide' else 'review.show' end, 'store', r.merchant_id::text,
    (case when p_hidden then 'Hid' else 'Showed' end) || ' a ' || r.rating || '-star review by ' || r.buyer,
    null, null, p_reason, false);
end $$;

-- A day after delivery, the buyer is asked once how it went (only buyers who gave an email).
create function public.request_reviews() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in select o.id, o.merchant_id, o.customer_id, o.reference, o.tracking_token, o.buyer_email, o.buyer_name, m.name store_name
             from public.orders o join public.merchants m on m.id = o.merchant_id
            where o.status = 'delivered' and o.buyer_email is not null and o.review_requested_at is null
              and o.updated_at < now() - interval '1 day' and o.updated_at > now() - interval '14 days'
              and not exists (select 1 from public.reviews x where x.order_id = o.id)
            for update of o skip locked loop
    perform public.enqueue_notification('review_request', 'review:' || r.id, r.merchant_id, r.id, r.customer_id, r.buyer_email,
      jsonb_build_object('store_name', r.store_name, 'reference', r.reference, 'tracking_token', r.tracking_token, 'buyer', r.buyer_name));
    update public.orders set review_requested_at = now() where id = r.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.order_review(text), public.leave_review(text, int, text), public.store_reviews(text, int),
  public.store_ratings(text[]), public.admin_hide_review(uuid, boolean, text), public.request_reviews() from public;
grant execute on function public.order_review(text), public.leave_review(text, int, text), public.store_reviews(text, int),
  public.store_ratings(text[]) to anon, authenticated;
grant execute on function public.admin_hide_review(uuid, boolean, text) to authenticated;
grant execute on function public.request_reviews() to service_role;

-- ---------------------------------------------------------------------------
-- 7. Morning price list and 8. monthly records (Pro): emails to the owners
-- ---------------------------------------------------------------------------
create function public.enqueue_owner_mail(p_kind text, p_key text, p_merchant uuid, p_data jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in select u.email from public.merchant_members mm join auth.users u on u.id = mm.user_id
            where mm.merchant_id = p_merchant and mm.role = 'owner' and u.email is not null loop
    perform public.enqueue_notification(p_kind, p_key || ':' || r.email, p_merchant, null, null, r.email, p_data);
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

create function public.enqueue_price_lists() returns int
language plpgsql security definer set search_path = '' as $$
declare m record; v_n int := 0; v_day text := to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD');
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then raise exception 'forbidden' using errcode = '42501'; end if;
  for m in select x.id, x.name from public.merchants x
            where x.status = 'active' and public.is_pro(x.id) and coalesce((x.alerts ->> 'price_list')::boolean, true)
              and exists (select 1 from public.product_variants v where v.merchant_id = x.id and v.is_active and v.stock_on_hand - v.stock_reserved > 0) loop
    v_n := v_n + public.enqueue_owner_mail('price_list_ready', 'price-list:' || m.id || ':' || v_day, m.id, jsonb_build_object('store_name', m.name, 'day', v_day));
  end loop;
  return v_n;
end $$;

create function public.enqueue_monthly_records() returns int
language plpgsql security definer set search_path = '' as $$
declare m record; v_n int := 0;
  v_month date := (date_trunc('month', now() at time zone 'Africa/Lagos') - interval '1 month')::date;
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then raise exception 'forbidden' using errcode = '42501'; end if;
  for m in select x.id, x.name from public.merchants x where x.status = 'active' and public.is_pro(x.id) loop
    v_n := v_n + public.enqueue_owner_mail('monthly_records', 'records:' || m.id || ':' || to_char(v_month, 'YYYY-MM'), m.id,
      jsonb_build_object('store_name', m.name, 'merchant_id', m.id, 'month', to_char(v_month, 'YYYY-MM')));
  end loop;
  return v_n;
end $$;

-- The month's records, one row per sale or payment, for the spreadsheet attached to the email.
create function public.monthly_records_rows(p_merchant uuid, p_month text)
returns table (day date, kind text, reference text, buyer text, items text, amount_kobo bigint, cost_kobo bigint, profit_kobo bigint, note text)
language sql stable security definer set search_path = '' as $$
  with span as (
    select (to_date(p_month, 'YYYY-MM')::timestamp at time zone 'Africa/Lagos') as f,
           ((to_date(p_month, 'YYYY-MM') + interval '1 month')::timestamp at time zone 'Africa/Lagos') as t
  )
  select (coalesce(o.paid_at, o.paid_direct_at) at time zone 'Africa/Lagos')::date,
         case when o.channel = 'web' then 'Website order' else 'WhatsApp order' end,
         o.reference, coalesce(o.buyer_name, c.name),
         (select string_agg(i.quantity || ' × ' || p.name || coalesce(nullif(' (' || v.label || ')', ' ()'), ''), '; ')
            from public.order_items i join public.product_variants v on v.id = i.variant_id join public.products p on p.id = v.product_id where i.order_id = o.id),
         o.subtotal_kobo,
         (select sum(i.quantity::bigint * i.cost_kobo) from public.order_items i where i.order_id = o.id having bool_and(i.cost_kobo is not null)),
         o.subtotal_kobo - (select sum(i.quantity::bigint * i.cost_kobo) from public.order_items i where i.order_id = o.id having bool_and(i.cost_kobo is not null)),
         o.status::text
    from public.orders o join public.customers c on c.id = o.customer_id, span
   where o.merchant_id = p_merchant and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered')
     and coalesce(o.paid_at, o.paid_direct_at) >= span.f and coalesce(o.paid_at, o.paid_direct_at) < span.t
  union all
  select (m.created_at at time zone 'Africa/Lagos')::date, 'Stall sale', null, null,
         (-m.delta) || ' × ' || p.name || coalesce(nullif(' (' || v.label || ')', ' ()'), ''),
         m.amount_kobo, m.cost_kobo, m.amount_kobo - m.cost_kobo, m.note
    from public.stock_movements m join public.product_variants v on v.id = m.variant_id join public.products p on p.id = v.product_id, span
   where m.merchant_id = p_merchant and m.reason = 'sale' and m.order_id is null and m.amount_kobo is not null
     and m.created_at >= span.f and m.created_at < span.t
  union all
  select ip.received_on, 'Invoice payment', inv.number, inv.buyer_name, null, ip.amount_kobo, null, null, ip.method || coalesce(' · ' || ip.note, '')
    from public.invoice_payments ip join public.invoices inv on inv.id = ip.invoice_id, span
   where ip.merchant_id = p_merchant and ip.received_on >= (span.f at time zone 'Africa/Lagos')::date and ip.received_on < (span.t at time zone 'Africa/Lagos')::date
  order by 1, 2
$$;
revoke all on function public.enqueue_owner_mail(text, text, uuid, jsonb), public.enqueue_price_lists(), public.enqueue_monthly_records(),
  public.monthly_records_rows(uuid, text) from public, anon, authenticated;
grant execute on function public.enqueue_price_lists(), public.enqueue_monthly_records(), public.monthly_records_rows(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- 9. A buyer who already has an unpaid order: the checkout server asks first
-- ---------------------------------------------------------------------------
create function public.open_orders_for_phone(p_merchant_slug text, p_phone text) returns int
language sql stable security definer set search_path = '' as $$
  select count(*)::int from public.orders o join public.merchants m on m.id = o.merchant_id join public.customers c on c.id = o.customer_id
   where m.slug = p_merchant_slug and c.phone = public.normalise_phone(p_phone)
     and o.status = 'pending_payment' and (o.hold_expires_at is null or o.hold_expires_at > now())
$$;
revoke all on function public.open_orders_for_phone(text, text) from public, anon, authenticated;
grant execute on function public.open_orders_for_phone(text, text) to service_role;

-- ---------------------------------------------------------------------------
-- 11. Cart recovery: signed-in buyers' carts, and one reminder email
-- ---------------------------------------------------------------------------
create table public.saved_carts (
  user_id     uuid not null references auth.users (id) on delete cascade,
  merchant_id uuid not null references public.merchants (id) on delete cascade,
  items       jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 100),
  pieces      int not null check (pieces > 0),
  total_kobo  bigint not null check (total_kobo >= 0),
  updated_at  timestamptz not null default now(),
  reminded_at timestamptz,
  primary key (user_id, merchant_id)
);
alter table public.saved_carts enable row level security;   -- only through the functions below
grant all on public.saved_carts to service_role;

-- The store page keeps a signed-in buyer's cart here (an empty cart is removed).
create function public.save_cart(p_merchant_slug text, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_m uuid; v_pieces int; v_total bigint;
begin
  if auth.uid() is null then return; end if;
  select id into v_m from public.merchants where slug = p_merchant_slug and status = 'active';
  if v_m is null then return; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    delete from public.saved_carts where user_id = auth.uid() and merchant_id = v_m; return;
  end if;
  if jsonb_array_length(p_items) > 100 then raise exception 'too_many_items' using errcode = '22023'; end if;
  -- Only this store's own products, at today's prices (what the buyer typed is never trusted).
  select coalesce(sum(greatest(least((x ->> 'quantity')::int, 100000), 1)), 0), coalesce(sum(greatest(least((x ->> 'quantity')::int, 100000), 1) * v.retail_price_kobo), 0)
    into v_pieces, v_total
    from jsonb_array_elements(p_items) x join public.product_variants v on v.id = (x ->> 'variant_id')::uuid and v.merchant_id = v_m and v.is_active;
  if v_pieces = 0 then delete from public.saved_carts where user_id = auth.uid() and merchant_id = v_m; return; end if;
  insert into public.saved_carts (user_id, merchant_id, items, pieces, total_kobo)
  values (auth.uid(), v_m, p_items, v_pieces, v_total)
  on conflict (user_id, merchant_id) do update set items = excluded.items, pieces = excluded.pieces, total_kobo = excluded.total_kobo,
    updated_at = now(), reminded_at = case when public.saved_carts.items = excluded.items then public.saved_carts.reminded_at end;
exception when invalid_text_representation then
  raise exception 'bad_items' using errcode = '22023';
end $$;

-- Three hours after a cart was left (and no order since), one email; never twice for the same cart.
create function public.remind_saved_carts() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; v_n int := 0;
begin
  if not (public.is_service_role() or session_user in ('postgres', 'supabase_admin')) then raise exception 'forbidden' using errcode = '42501'; end if;
  for r in select sc.user_id, sc.merchant_id, sc.pieces, sc.total_kobo, sc.updated_at, u.email, m.name store_name, m.slug
             from public.saved_carts sc join auth.users u on u.id = sc.user_id join public.merchants m on m.id = sc.merchant_id
            where sc.reminded_at is null and sc.updated_at < now() - interval '3 hours' and sc.updated_at > now() - interval '2 days'
              and u.email is not null and m.status = 'active'
              and not exists (select 1 from public.orders o join public.customers c on c.id = o.customer_id
                               where o.merchant_id = sc.merchant_id and c.user_id = sc.user_id and o.created_at > sc.updated_at - interval '5 minutes')
            for update of sc skip locked loop
    perform public.enqueue_notification('cart_reminder', 'cart:' || r.user_id || ':' || r.merchant_id || ':' || extract(epoch from r.updated_at)::bigint,
      r.merchant_id, null, null, r.email,
      jsonb_build_object('store_name', r.store_name, 'slug', r.slug, 'pieces', r.pieces, 'total_kobo', r.total_kobo));
    update public.saved_carts set reminded_at = now() where user_id = r.user_id and merchant_id = r.merchant_id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke all on function public.save_cart(text, jsonb), public.remind_saved_carts() from public, anon, authenticated;
grant execute on function public.save_cart(text, jsonb) to authenticated;
grant execute on function public.remind_saved_carts() to service_role;

-- ---------------------------------------------------------------------------
-- New emails, the daily email with profit, money owed and stock running out
-- ---------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'buyer_message', 'store_message', 'tester_feedback', 'seller_invite', 'partner_application',
  'invoice_sent', 'invoice_reminder', 'seller_birthday', 'affiliate_application', 'affiliate_decision', 'affiliate_paid',
  'new_sign_in', 'authenticator_added', 'authenticator_removed',
  'unpaid_reminder', 'review_request', 'price_list_ready', 'monthly_records', 'cart_reminder'));

create or replace function public.enqueue_daily_summaries() returns int language plpgsql security definer set search_path = '' as $$
declare v_n int := 0; r record; p record;
  v_day text := to_char(now() at time zone 'Africa/Lagos', 'YYYY-MM-DD');
  v_from timestamptz := date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos';
begin
  for r in
    select m.id,
      (select count(*) from public.orders o where o.merchant_id = m.id and coalesce(o.paid_at, o.paid_direct_at) >= v_from
          and o.status in ('paid', 'packaged', 'dispatched', 'arrived', 'delivered')) as orders,
      (select count(*) from public.orders o where o.merchant_id = m.id and o.status in ('paid', 'packaged')) as to_send,
      (select count(*) from public.product_variants v where v.merchant_id = m.id and v.is_active
          and v.stock_on_hand - v.stock_reserved <= coalesce((m.alerts->>'low_stock_at')::int, 3)) as low,
      (select count(*) from public.customers c where c.merchant_id = m.id and c.wholesale_status = 'pending') as waiting,
      (select coalesce(sum(i.total_kobo - i.paid_kobo), 0) from public.invoices i where i.merchant_id = m.id and i.status = 'sent' and i.total_kobo > i.paid_kobo) as owed,
      (select count(distinct coalesce(i.buyer_phone, i.buyer_name)) from public.invoices i where i.merchant_id = m.id and i.status = 'sent'
          and i.total_kobo > i.paid_kobo and i.due_date < (now() at time zone 'Africa/Lagos')::date) as overdue,
      (select count(*) from public.stock_forecast(m.id) f where f.days_left <= 7) as running_out
    from public.merchants m
    -- Every plan gets the 7pm sales email (Free since migration 35).
    where m.status = 'active' and coalesce((m.alerts->>'daily_summary')::boolean, true)
  loop
    select * into p from public.profit_between(r.id, v_from, now());
    perform public.enqueue_notification('daily_summary', 'daily:' || r.id || ':' || v_day, r.id, null, null, null,
      jsonb_build_object('day', v_day, 'orders', r.orders, 'sales_kobo', p.sales_kobo, 'profit_kobo', p.profit_kobo, 'covered_kobo', p.covered_kobo,
                         'to_send', r.to_send, 'low', r.low, 'waiting', r.waiting, 'owed_kobo', r.owed, 'overdue', r.overdue, 'running_out', r.running_out));
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

do $$
begin
  perform cron.unschedule(j) from unnest(array['woriki-unpaid-reminders', 'woriki-review-requests', 'woriki-price-lists', 'woriki-monthly-records', 'woriki-cart-reminders']) j
   where exists (select 1 from cron.job where jobname = j);
  perform cron.schedule('woriki-unpaid-reminders', '*/15 * * * *', 'select public.remind_unpaid_orders()');
  perform cron.schedule('woriki-review-requests', '30 * * * *', 'select public.request_reviews()');
  perform cron.schedule('woriki-cart-reminders', '45 * * * *', 'select public.remind_saved_carts()');
  -- 06:30 UTC is 07:30 in Lagos: the price list is ready before the market opens.
  perform cron.schedule('woriki-price-lists', '30 6 * * *', 'select public.enqueue_price_lists()');
  -- 06:00 UTC on the 1st: last month's records, at 7am in Lagos.
  perform cron.schedule('woriki-monthly-records', '0 6 1 * *', 'select public.enqueue_monthly_records()');
exception when others then
  raise warning 'automation schedules not created (%)', sqlerrm;
end $$;

-- ---------------------------------------------------------------------------
-- 10. The Pro trial lasts 30 days; automatic courier booking is on from the start
-- ---------------------------------------------------------------------------
do $$
declare def text; fixed text;
begin
  select pg_get_functiondef('public.start_pro_trial(uuid)'::regprocedure) into def;
  fixed := replace(replace(def, 'now() + interval ''3 days''', 'now() + interval ''30 days'''), 'Your 3-day Pro trial is on', 'Your 30-day Pro trial is on');
  if fixed = def or fixed !~ '30 days' then raise exception 'start_pro_trial: 3 days not found'; end if;
  execute fixed;
  select pg_get_functiondef('public.is_pro_trial(uuid)'::regprocedure) into def;
  fixed := replace(def, 'interval ''3 days 1 minute''', 'interval ''30 days 1 minute''');
  if fixed = def then raise exception 'is_pro_trial: 3 days not found'; end if;
  execute fixed;
end $$;
alter table public.merchant_shipping alter column auto_book set default true;
