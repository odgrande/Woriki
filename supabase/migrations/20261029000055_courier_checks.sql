-- "Courier not updating?": once a courier is booked, only the courier's own
-- updates move an order, so a store whose courier goes quiet asks Woriki to
-- check. Woriki checks with the courier and, from Woriki Control, moves the
-- order on (picked up, out for delivery, delivered) with a note. The buyer's
-- tracking page and emails follow, and every step is in the audit log. A
-- store never marks a courier order delivered itself: delivery releases its
-- money.

alter table public.reports drop constraint reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('buyer', 'store', 'feedback', 'courier'));
alter table public.reports drop constraint reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason in ('fake_payment', 'no_show', 'chargeback', 'abusive', 'fake_order',
  'fraud', 'not_delivered', 'counterfeit', 'wrong_item', 'bug', 'idea', 'other',
  'no_pickup', 'no_news', 'delivered_not_shown'));
create unique index reports_one_open_courier_check on public.reports (order_id) where kind = 'courier' and status in ('open', 'reviewing');

-- The store's team sees its own buyer flags and courier checks, with Woriki's answer.
drop policy reports_own_flags on public.reports;
create policy reports_own_flags on public.reports for select to authenticated using (kind in ('buyer', 'courier') and public.is_member(merchant_id));

-- Courier checks email the admins too (same hourly cap as serious reports).
create or replace function public.alert_admins_report(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reports; a record; v_data jsonb;
begin
  select * into r from public.reports where id = p_id;
  if not found or (r.kind <> 'courier' and r.reason not in ('fake_payment', 'chargeback', 'fake_order', 'fraud', 'not_delivered', 'counterfeit')) then return; end if;
  if (select count(*) from public.notifications where kind = 'admin_report' and created_at > now() - interval '1 hour') >= 40 then return; end if;
  v_data := jsonb_build_object('report', jsonb_build_object(
    'kind', r.kind, 'reason', r.reason, 'details', r.details,
    'store', coalesce((select name from public.merchants where id = r.merchant_id), r.store_text),
    'buyer', nullif(concat_ws(' · ', r.buyer_name, r.buyer_phone, r.buyer_email), ''),
    'order', (select reference from public.orders where id = r.order_id)));
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('admin_report', 'report:' || r.id || ':' || a.id, null, null, null, a.email, v_data);
  end loop;
end $$;

-- The store asks Woriki to check the courier of one of its orders.
create function public.report_courier(p_order_id uuid, p_reason text, p_details text default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  o public.orders; c public.customers; v_id uuid;
  v_label text := case p_reason when 'no_pickup' then 'The rider has not picked it up'
                                when 'no_news' then 'Picked up, but no news for a long time'
                                when 'delivered_not_shown' then 'The buyer has it, but it does not say delivered'
                                when 'other' then 'Something else' end;
  v_details text := nullif(trim(coalesce(p_details, '')), '');
begin
  select * into o from public.orders where id = p_order_id;
  if not found or not public.is_member(o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if v_label is null then raise exception 'bad_reason' using errcode = '22023'; end if;
  if o.courier_order_id is null or o.status::text not in ('paid', 'packaged', 'dispatched', 'arrived') then
    raise exception 'no_courier_to_check' using errcode = '22023';
  end if;
  if (select count(*) from public.reports where merchant_id = o.merchant_id and kind = 'courier' and created_at > now() - interval '1 day') >= 30 then
    raise exception 'too_many_reports' using errcode = 'P0001';
  end if;
  select * into c from public.customers where id = o.customer_id;
  insert into public.reports (kind, reason, merchant_id, order_id, buyer_name, buyer_phone, buyer_email, reporter_user, details)
  values ('courier', p_reason, o.merchant_id, o.id, coalesce(o.buyer_name, c.name), c.phone, coalesce(o.buyer_email, c.email), auth.uid(),
          left(v_label || coalesce('. ' || v_details, '.'), 2000))
  returning id into v_id;
  perform public.alert_admins_report(v_id);
  return v_id;
exception when unique_violation then
  raise exception 'already_checking' using errcode = 'P0001';
end $$;

-- Woriki Control: after checking with the courier, move the order on (logged).
create function public.admin_courier_step(p_report uuid, p_status text, p_note text) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  r public.reports; o public.orders;
  v_note text := nullif(trim(coalesce(p_note, '')), '');
  rank_of constant jsonb := '{"paid":1,"packaged":2,"dispatched":3,"arrived":4,"delivered":5}';
begin
  perform public.admin_guard();
  if p_status not in ('dispatched', 'arrived', 'delivered') then raise exception 'bad_value' using errcode = '22023'; end if;
  if v_note is null or length(v_note) < 5 then raise exception 'reason_required' using errcode = '22023'; end if;
  select * into r from public.reports where id = p_report and kind = 'courier' for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  select * into o from public.orders where id = r.order_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if o.status::text not in ('paid', 'packaged', 'dispatched', 'arrived')
     or (rank_of->>p_status)::int <= (rank_of->>o.status::text)::int then
    raise exception 'invalid_status_change' using errcode = '22023', detail = o.status::text || ' -> ' || p_status;
  end if;

  update public.orders set status = p_status::public.order_status where id = o.id;
  insert into public.order_events (order_id, merchant_id, status, note, courier, created_by)
  values (o.id, o.merchant_id, p_status::public.order_status, left('Woriki checked with the courier: ' || v_note, 300), o.delivery ->> 'courier', auth.uid());

  update public.reports set status = 'actioned', admin_note = left(v_note, 1000), resolved_at = now(), resolved_by = auth.uid() where id = r.id;
  perform public.notify_store(r.merchant_id, 'Woriki checked the courier for ' || o.reference,
    v_note || ' The order now says ' || case p_status when 'dispatched' then 'picked up' when 'arrived' then 'out for delivery' else 'delivered' end || '.',
    'info', '/app/orders', 'Open orders');
  return public.admin_log('order.courier_step', 'order', o.id::text, o.reference || ': ' || o.status || ' → ' || p_status || ' (courier check)',
    jsonb_build_object('status', o.status), jsonb_build_object('status', p_status, 'report', r.id), v_note, false);
end $$;

-- Answering a courier check also tells the store (as for a flagged buyer).
create or replace function public.admin_set_report(p_id uuid, p_status text, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r public.reports; v_note text := nullif(trim(coalesce(p_note, '')), ''); v_ref text;
begin
  perform public.admin_guard();
  if p_status not in ('open', 'reviewing', 'actioned', 'dismissed') then raise exception 'bad_value' using errcode = '22023'; end if;
  select * into r from public.reports where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.reports set status = p_status, admin_note = coalesce(left(v_note, 1000), admin_note),
         resolved_at = case when p_status in ('actioned', 'dismissed') then now() end,
         resolved_by = case when p_status in ('actioned', 'dismissed') then auth.uid() end
   where id = p_id;
  if r.kind = 'buyer' and r.merchant_id is not null and p_status in ('reviewing', 'actioned', 'dismissed') and p_status <> r.status then
    perform public.notify_store(r.merchant_id,
      case p_status when 'reviewing' then 'Woriki is looking into the buyer you flagged'
                    when 'actioned' then 'Woriki acted on the buyer you flagged' else 'Woriki reviewed the buyer you flagged' end,
      coalesce(v_note, case p_status when 'reviewing' then 'We have started a review and will tell you what we decide.'
                                     when 'actioned' then 'Thank you for telling us. We took action.' else 'We looked into it and took no action this time.' end),
      'info', '/app/orders', 'Open orders');
  elsif r.kind = 'courier' and r.merchant_id is not null and p_status in ('reviewing', 'actioned', 'dismissed') and p_status <> r.status then
    select reference into v_ref from public.orders where id = r.order_id;
    perform public.notify_store(r.merchant_id,
      case p_status when 'reviewing' then 'Woriki is checking the courier for ' || coalesce(v_ref, 'your order')
                    else 'Woriki checked the courier for ' || coalesce(v_ref, 'your order') end,
      coalesce(v_note, case p_status when 'reviewing' then 'We are asking the courier and will tell you what they say.'
                                     else 'We checked with the courier. The order shows the latest news.' end),
      'info', '/app/orders', 'Open orders');
  end if;
  return public.admin_log('report.update', 'report', p_id::text, r.kind || ' report (' || r.reason || '): ' || r.status || ' → ' || p_status,
    jsonb_build_object('status', r.status, 'admin_note', r.admin_note), jsonb_build_object('status', p_status, 'admin_note', coalesce(v_note, r.admin_note)), v_note, false);
end $$;

-- The reports list also shows a courier check's order: where it is, which courier, whose account booked it.
create or replace function public.admin_reports(p_status text default 'open', p_kind text default null, p_size int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.reports
                         where p_kind is null or kind = p_kind group by 1) x), '{}'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select r.id, r.kind, r.reason, r.status, r.details, r.admin_note, r.created_at, r.resolved_at,
             r.buyer_name, r.buyer_phone, r.buyer_email, r.store_text, r.reporter_email,
             m.id as merchant_id, m.name as store, m.slug, m.status as store_status,
             o.reference as order_reference,
             case when r.kind = 'courier' then jsonb_build_object(
               'status', o.status, 'courier', o.delivery ->> 'courier', 'courier_order_id', o.courier_order_id,
               'tracking_url', o.tracking_url, 'tracking_token', o.tracking_token, 'by_woriki', o.delivery_by = 'woriki',
               'waybill', (select e.waybill_number from public.order_events e where e.order_id = o.id and e.waybill_number is not null order by e.created_at desc limit 1),
               'last_news', (select max(e.created_at) from public.order_events e where e.order_id = o.id)) end as courier_check,
             (select count(*) from public.reports r2 where r2.kind = 'buyer' and r.kind = 'buyer' and r2.id <> r.id
                and (r2.buyer_phone = r.buyer_phone or (r.buyer_email is not null and r2.buyer_email = r.buyer_email))) as same_buyer,
             (select count(*) from public.reports r3 where r3.kind = 'store' and r.kind = 'store' and r3.id <> r.id and r3.merchant_id = r.merchant_id) as same_store
        from public.reports r
        left join public.merchants m on m.id = r.merchant_id
        left join public.orders o on o.id = r.order_id
       where (p_status is null or r.status = p_status) and (p_kind is null or r.kind = p_kind)
       order by r.created_at desc
       limit least(greatest(coalesce(p_size, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

revoke all on function public.report_courier(uuid, text, text), public.admin_courier_step(uuid, text, text) from public, anon, authenticated;
grant execute on function public.report_courier(uuid, text, text), public.admin_courier_step(uuid, text, text) to authenticated;

select 'migration 55 ok' as done;
