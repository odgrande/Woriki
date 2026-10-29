-- A24 Invoices.
--
-- A seller makes an invoice for a buyer: lines from their products (price
-- filled in, can be changed) or free text, discount, delivery, VAT if they
-- charge it, a due date and how to pay them. Each store numbers its own
-- (INV-0001, INV-0002…). Sent as a link (woriki.app/i/TOKEN) on WhatsApp or
-- by email; the buyer's page can be printed or saved as a PDF, and Woriki
-- notes when it is first opened. The store records payments (in part or in
-- full: transfer, cash, POS). When an invoice is paid in full, its product
-- lines come off stock and it becomes a paid order (paid to the store
-- directly), so it can be packed, sent and tracked like any order. Overdue
-- invoices are reminded by email (the day after the due date, then a week
-- later). Woriki never takes or holds invoice money.
--
-- Free: 10 new invoices a month, with everything else. Pro: unlimited
-- invoices, the automatic overdue reminders, and no "Made with Woriki" line.

create table public.invoices (
  id              uuid primary key default gen_random_uuid(),
  merchant_id     uuid not null references public.merchants (id) on delete cascade,
  seq             int not null,
  number          text not null,
  token           text not null unique default encode(gen_random_bytes(16), 'hex'),
  status          text not null default 'draft' check (status in ('draft', 'sent', 'paid', 'cancelled')),
  buyer_name      text not null check (char_length(buyer_name) between 1 and 120),
  buyer_business  text check (char_length(buyer_business) <= 120),
  buyer_phone     text check (buyer_phone ~ '^\+?[0-9]{10,15}$'),
  buyer_email     text check (buyer_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(buyer_email) <= 200),
  buyer_address   text check (char_length(buyer_address) <= 300),
  issue_date      date not null default (now() at time zone 'Africa/Lagos')::date,
  due_date        date,
  discount_kobo   bigint not null default 0 check (discount_kobo >= 0),
  delivery_kobo   bigint not null default 0 check (delivery_kobo >= 0),
  vat_percent     numeric(5,2) not null default 0 check (vat_percent between 0 and 50),
  subtotal_kobo   bigint not null default 0,
  vat_kobo        bigint not null default 0,
  total_kobo      bigint not null default 0,
  paid_kobo       bigint not null default 0,
  notes           text check (char_length(notes) <= 1000),
  pay_note        text check (char_length(pay_note) <= 300),
  take_stock      boolean not null default true,
  order_id        uuid references public.orders (id) on delete set null,
  sent_at         timestamptz,
  seen_at         timestamptz,
  paid_at         timestamptz,
  cancelled_at    timestamptz,
  reminders       int not null default 0,
  reminded_at     timestamptz,
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (merchant_id, seq)
);
create index on public.invoices (merchant_id, created_at desc);
create index on public.invoices (status, due_date) where status = 'sent';

create table public.invoice_lines (
  id              uuid primary key default gen_random_uuid(),
  invoice_id      uuid not null references public.invoices (id) on delete cascade,
  merchant_id     uuid not null,
  variant_id      uuid references public.product_variants (id) on delete set null,
  description     text not null check (char_length(description) between 1 and 200),
  quantity        int not null check (quantity between 1 and 1000000),
  unit_price_kobo bigint not null check (unit_price_kobo >= 0),
  position        int not null default 0
);
create index on public.invoice_lines (invoice_id, position);

create table public.invoice_payments (
  id           uuid primary key default gen_random_uuid(),
  invoice_id   uuid not null references public.invoices (id) on delete cascade,
  merchant_id  uuid not null,
  amount_kobo  bigint not null check (amount_kobo > 0),
  method       text not null check (method in ('transfer', 'cash', 'pos', 'other')),
  note         text check (char_length(note) <= 200),
  received_on  date not null default (now() at time zone 'Africa/Lagos')::date,
  recorded_by  uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index on public.invoice_payments (invoice_id);

alter table public.invoices enable row level security;
alter table public.invoice_lines enable row level security;
alter table public.invoice_payments enable row level security;
-- The store's team reads its own; every change goes through the functions below.
create policy invoices_member_read on public.invoices for select to authenticated using (public.is_member(merchant_id));
create policy invoice_lines_member_read on public.invoice_lines for select to authenticated using (public.is_member(merchant_id));
create policy invoice_payments_member_read on public.invoice_payments for select to authenticated using (public.is_member(merchant_id));
grant select on public.invoices, public.invoice_lines, public.invoice_payments to authenticated;
grant all on public.invoices, public.invoice_lines, public.invoice_payments to service_role;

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
  'invoice_sent', 'invoice_reminder'));

create function public.invoice_link(p_token text) returns text language sql immutable set search_path = '' as $$
  select 'https://woriki.app/i/' || p_token
$$;

-- Totals from the lines: VAT on the goods after the discount; delivery added after.
create function public.invoice_recalc(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  with s as (select coalesce(sum(quantity::bigint * unit_price_kobo), 0) sub from public.invoice_lines where invoice_id = p_id)
  update public.invoices i set
    subtotal_kobo = s.sub,
    vat_kobo = round(greatest(s.sub - i.discount_kobo, 0) * i.vat_percent / 100)::bigint,
    total_kobo = greatest(s.sub - i.discount_kobo, 0) + round(greatest(s.sub - i.discount_kobo, 0) * i.vat_percent / 100)::bigint + i.delivery_kobo,
    updated_at = now()
  from s where i.id = p_id
$$;

-- Create or change an invoice (its lines are replaced). Not once money is recorded on it.
create function public.save_invoice(p_merchant uuid, p_id uuid, p jsonb) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  i public.invoices; m public.merchants; v_seq int; l jsonb; n int := 0;
  v_phone text := nullif(regexp_replace(coalesce(p ->> 'buyer_phone', ''), '[\s().-]', '', 'g'), '');
  v_email text := nullif(lower(trim(coalesce(p ->> 'buyer_email', ''))), '');
begin
  if not public.is_member(p_merchant) then raise exception 'forbidden' using errcode = '42501'; end if;
  if length(trim(coalesce(p ->> 'buyer_name', ''))) < 1 then raise exception 'buyer_required' using errcode = '22023'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  if v_email is not null and v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email' using errcode = '22023'; end if;
  if jsonb_typeof(p -> 'lines') is distinct from 'array' or jsonb_array_length(p -> 'lines') = 0 then raise exception 'lines_required' using errcode = '22023'; end if;
  if jsonb_array_length(p -> 'lines') > 200 then raise exception 'too_many_lines' using errcode = '22023'; end if;

  if p_id is null then
    select * into m from public.merchants where id = p_merchant for update;   -- one number at a time per store
    if not public.is_pro(p_merchant) and (select count(*) from public.invoices where merchant_id = p_merchant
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
    if i.status in ('paid', 'cancelled') or i.paid_kobo > 0 then raise exception 'invoice_locked' using errcode = 'P0001'; end if;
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
    take_stock = coalesce((p ->> 'take_stock')::boolean, true)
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

-- Ready for the buyer: the link, and an email when the invoice has the buyer's address.
create function public.send_invoice(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; m public.merchants;
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.is_member(i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.status = 'cancelled' then raise exception 'invoice_cancelled' using errcode = 'P0001'; end if;
  if i.total_kobo <= 0 then raise exception 'nothing_to_pay' using errcode = '22023'; end if;
  update public.invoices set status = case when status = 'draft' then 'sent' else status end, sent_at = coalesce(sent_at, now()) where id = p_id returning * into i;
  select * into m from public.merchants where id = i.merchant_id;
  if i.buyer_email is not null then
    perform public.enqueue_notification('invoice_sent', 'invoice:' || i.id || ':' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
      i.merchant_id, null, null, i.buyer_email,
      jsonb_build_object('number', i.number, 'store_name', m.name, 'buyer', i.buyer_name, 'total_kobo', i.total_kobo,
                         'due_date', i.due_date, 'link', public.invoice_link(i.token)));
  end if;
  return jsonb_build_object('link', public.invoice_link(i.token), 'number', i.number, 'emailed', i.buyer_email is not null);
end $$;

-- What an invoice shows, now: overdue and part-paid are worked out, not stored.
create function public.invoice_state(i public.invoices) returns text language sql stable set search_path = '' as $$
  select case
    when i.status in ('draft', 'cancelled', 'paid') then i.status
    when i.due_date is not null and i.due_date < (now() at time zone 'Africa/Lagos')::date then 'overdue'
    when i.paid_kobo > 0 then 'part_paid'
    when i.seen_at is not null then 'seen'
    else 'sent' end
$$;

-- The buyer's page. Drafts are never shown; the first open is noted.
create function public.invoice_public(p_token text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare i public.invoices; m public.merchants;
begin
  select * into i from public.invoices where token = p_token;
  if not found or i.status = 'draft' then return null; end if;
  if i.seen_at is null and i.status = 'sent' then update public.invoices set seen_at = now() where id = i.id returning * into i; end if;
  select * into m from public.merchants where id = i.merchant_id;
  return jsonb_build_object(
    'number', i.number, 'state', public.invoice_state(i), 'issue_date', i.issue_date, 'due_date', i.due_date,
    'store', jsonb_build_object('name', m.name, 'slug', m.slug, 'logo_path', m.logo_path, 'whatsapp', m.whatsapp_phone, 'market', m.market, 'city', m.city),
    'buyer', jsonb_build_object('name', i.buyer_name, 'business', i.buyer_business, 'address', i.buyer_address),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('description', l.description, 'quantity', l.quantity, 'unit_price_kobo', l.unit_price_kobo) order by l.position), '[]'::jsonb)
                from public.invoice_lines l where l.invoice_id = i.id),
    'subtotal_kobo', i.subtotal_kobo, 'discount_kobo', i.discount_kobo, 'vat_percent', i.vat_percent, 'vat_kobo', i.vat_kobo,
    'delivery_kobo', i.delivery_kobo, 'total_kobo', i.total_kobo, 'paid_kobo', i.paid_kobo, 'due_kobo', greatest(i.total_kobo - i.paid_kobo, 0),
    'pay_note', i.pay_note, 'notes', i.notes, 'paid_at', i.paid_at, 'woriki_line', not public.is_pro(i.merchant_id));
end $$;

-- The store got money for an invoice. Paid in full: stock comes off and it becomes a paid order.
create function public.record_invoice_payment(p_id uuid, p_amount_kobo bigint, p_method text, p_note text default null, p_received_on date default null) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare i public.invoices; c public.customers; o public.orders; l record; v_goods bigint; v_tier public.customer_tier;
begin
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
    update public.product_variants set stock_on_hand = stock_on_hand - l.q where id = l.variant_id;
    insert into public.stock_movements (merchant_id, variant_id, delta, reason, channel, order_id, note, created_by)
    values (i.merchant_id, l.variant_id, -l.q, 'sale', 'whatsapp', o.id, 'Invoice ' || i.number, auth.uid());
  end loop;
  if o.id is not null then
    insert into public.order_events (order_id, merchant_id, status, note, created_by)
    values (o.id, i.merchant_id, 'paid', 'Invoice ' || i.number || ' paid to the store directly', auth.uid());
  end if;
  return i;
end $$;

create function public.cancel_invoice(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare i public.invoices;
begin
  select * into i from public.invoices where id = p_id for update;
  if not found or not public.is_member(i.merchant_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if i.paid_kobo > 0 or i.status = 'paid' then raise exception 'invoice_locked' using errcode = 'P0001'; end if;
  update public.invoices set status = 'cancelled', cancelled_at = now() where id = p_id;
end $$;

-- Overdue reminders by email: the day after the due date, then a week later. Run each morning.
create function public.send_invoice_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare i record; v_n int := 0; v_today date := (now() at time zone 'Africa/Lagos')::date;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  for i in select inv.*, m.name store_name from public.invoices inv join public.merchants m on m.id = inv.merchant_id
            where inv.status = 'sent' and inv.buyer_email is not null and inv.paid_kobo < inv.total_kobo
              and inv.due_date is not null and inv.due_date < v_today and inv.reminders < 2 and public.is_pro(inv.merchant_id)
              and (inv.reminded_at is null or inv.reminded_at < now() - interval '6 days')
            for update of inv skip locked loop
    perform public.enqueue_notification('invoice_reminder', 'invoice-reminder:' || i.id || ':' || (i.reminders + 1),
      i.merchant_id, null, null, i.buyer_email,
      jsonb_build_object('number', i.number, 'store_name', i.store_name, 'buyer', i.buyer_name, 'total_kobo', i.total_kobo - i.paid_kobo,
                         'due_date', i.due_date, 'link', public.invoice_link(i.token)));
    update public.invoices set reminders = reminders + 1, reminded_at = now() where id = i.id;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;

revoke all on function public.invoice_link(text), public.invoice_recalc(uuid), public.save_invoice(uuid, uuid, jsonb), public.send_invoice(uuid),
  public.invoice_state(public.invoices), public.invoice_public(text), public.record_invoice_payment(uuid, bigint, text, text, date),
  public.cancel_invoice(uuid), public.send_invoice_reminders() from public, anon, authenticated;
grant execute on function public.save_invoice(uuid, uuid, jsonb), public.send_invoice(uuid), public.invoice_state(public.invoices),
  public.record_invoice_payment(uuid, bigint, text, text, date), public.cancel_invoice(uuid) to authenticated;
grant execute on function public.invoice_public(text) to anon, authenticated;
grant execute on function public.send_invoice_reminders() to service_role;

do $$
begin
  perform cron.unschedule('woriki-invoice-reminders') where exists (select 1 from cron.job where jobname = 'woriki-invoice-reminders');
  perform cron.schedule('woriki-invoice-reminders', '0 8 * * *', 'select public.send_invoice_reminders()');
exception when others then
  raise warning 'invoice reminders schedule not created (%)', sqlerrm;
end $$;

select 'migration 62 ok' as done;
