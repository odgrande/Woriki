-- Pro trial reminders, and Market listings when Pro ends.
-- * Trial started / ends tomorrow / ended: an email to the owner and a notice
--   in the store's dashboard, saying what Pro gives and what goes back to Free.
-- * When a store goes back to Free (trial or paid Pro ending), an owner with
--   more than one store on Market has them all taken off; they pick one to
--   list again (Free lists one). Paying keeps everything listed.

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended'));

create or replace function public.claim_notifications(p_limit int default 20)
returns table (id bigint, kind text, recipients text[], data jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  return query
  with picked as (
    select n.* from public.notifications n
     where n.status = 'queued' and n.attempts < 5
     order by n.created_at
     limit p_limit
     for update skip locked
  ), bumped as (
    update public.notifications n set attempts = n.attempts + 1 from picked where n.id = picked.id returning n.id
  )
  select p.id, p.kind,
    case
      when p.to_email is not null then array[p.to_email]
      when p.kind in ('order_update', 'wholesale_approved') then
        array_remove(array[(select coalesce(c.email, u.email) from public.customers c left join auth.users u on u.id = c.user_id where c.id = p.customer_id)], null)
      when p.kind in ('new_order', 'wholesale_request', 'low_stock', 'daily_summary', 'pro_ending', 'pro_ended') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and u.email is not null)
      when p.kind in ('referral_joined', 'referral_reward', 'trial_started', 'trial_ending', 'trial_ended') then
        array(select u.email::text from public.merchant_members mm join auth.users u on u.id = mm.user_id where mm.merchant_id = p.merchant_id and mm.role = 'owner' and u.email is not null)
      else array[]::text[]
    end,
    p.data || jsonb_build_object(
      'store', (select jsonb_build_object('name', m.name, 'slug', m.slug) from public.merchants m where m.id = p.merchant_id),
      'customer', (select jsonb_build_object('name', c.name, 'business', c.business_name, 'phone', c.phone) from public.customers c where c.id = p.customer_id),
      'order', (select jsonb_build_object(
          'reference', o.reference, 'tracking_token', o.tracking_token, 'subtotal_kobo', o.subtotal_kobo, 'delivery_fee_kobo', o.delivery_fee_kobo, 'courier', o.delivery ->> 'courier', 'channel', o.channel,
          'items', (select coalesce(jsonb_agg(jsonb_build_object('name', pr.name, 'label', v.label, 'quantity', oi.quantity, 'unit_price_kobo', oi.unit_price_kobo) order by pr.name), '[]'::jsonb)
                      from public.order_items oi join public.product_variants v on v.id = oi.variant_id join public.products pr on pr.id = v.product_id
                     where oi.order_id = o.id))
        from public.orders o where o.id = p.order_id)
    )
  from picked p;
end $$;


-- Pro that came from "Try Pro free" and was not paid for since.
create function public.is_pro_trial(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select m.plan = 'pro' and not m.enterprise and m.pro_trial_used_at is not null and m.pro_until is not null
                          and m.pro_until <= m.pro_trial_used_at + interval '3 days 1 minute'
                     from public.merchants m where m.id = p_merchant), false)
$$;

-- What Pro is doing for this store right now, for the reminder emails.
create function public.pro_usage(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'until', m.pro_until,
    'listed', (select count(*) from public.merchants o join public.merchant_members mo on mo.merchant_id = o.id and mo.role = 'owner'
                where mo.user_id in (select mm.user_id from public.merchant_members mm where mm.merchant_id = m.id and mm.role = 'owner') and o.listed),
    'domain', m.custom_domain,
    'locations', (select count(*) from public.merchant_locations l where l.merchant_id = m.id))
  from public.merchants m where m.id = p_merchant
$$;

-- A notice in the store's dashboard from Woriki (shown once to each of its team).
create function public.notify_store(p_merchant uuid, p_title text, p_body text, p_level text default 'info', p_link text default null, p_label text default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.announcements (audience, merchant_id, title, body, level, link_url, link_label, ends_at)
  values ('store', p_merchant, p_title, p_body, p_level, p_link, p_label, now() + interval '14 days')
$$;

-- Free lists one store on Market: an owner with several listed Free stores has them taken off to pick one.
create function public.free_listing_cleanup(p_merchant uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid; v_n int := 0; v_k int;
begin
  for v_owner in select mm.user_id from public.merchant_members mm where mm.merchant_id = p_merchant and mm.role = 'owner' loop
    if (select count(*) from public.merchants o join public.merchant_members mo on mo.merchant_id = o.id and mo.role = 'owner'
         where mo.user_id = v_owner and o.listed and o.plan <> 'pro' and not o.enterprise) > 1 then
      update public.merchants o set listed = false
        from public.merchant_members mo
       where mo.merchant_id = o.id and mo.role = 'owner' and mo.user_id = v_owner and o.listed and o.plan <> 'pro' and not o.enterprise;
      get diagnostics v_k = row_count;
      v_n := v_n + v_k;
    end if;
  end loop;
  return v_n;
end $$;

create or replace function public.start_pro_trial(p_merchant uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare m public.merchants; v_until timestamptz := now() + interval '3 days';
begin
  if not public.is_owner(p_merchant) then raise exception 'owner_only' using errcode = '42501'; end if;
  select * into m from public.merchants where id = p_merchant for update;
  if not found then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if m.plan = 'pro' or m.enterprise then raise exception 'already_pro' using errcode = '22023'; end if;
  if m.pro_trial_used_at is not null
     or exists (select 1 from public.plan_payments p where p.merchant_id = m.id and p.status = 'paid')
     or exists (select 1 from public.merchants o
                  join public.merchant_members mo on mo.merchant_id = o.id and mo.role = 'owner'
                 where mo.user_id = auth.uid() and o.pro_trial_used_at is not null) then
    raise exception 'trial_used' using errcode = '22023';
  end if;
  update public.merchants set plan = 'pro', pro_until = v_until, pro_trial_used_at = now() where id = p_merchant;
  perform public.enqueue_notification('trial_started', 'trial_started:' || p_merchant, p_merchant, null, null, null, public.pro_usage(p_merchant));
  perform public.notify_store(p_merchant, 'Your 3-day Pro trial is on',
    E'Try everything Pro gives you until ' || to_char(v_until at time zone 'Africa/Lagos', 'FMDay DD Mon, HH24:MI') || E':\n'
    || E'• List every store you own on Woriki Market\n• Your own web address (shop.yourname.com)\n• An Instagram and Facebook shop that follows your stock\n'
    || E'• Low-stock alerts and a 7pm daily sales email\n• Up to 5 shops and pickup points, and 5 staff\n• Bulk tools, ad images and QR cards, no Woriki line',
    'success', '/app/grow', 'See Pro');
  return v_until;
end $$;

create or replace function public.sweep_pro_plans() returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; v_key text; v_off int; v_trial boolean;
begin
  -- A day before a trial ends: what they keep by paying, and what goes.
  for r in select id, pro_until, pro_trial_used_at from public.merchants
            where public.is_pro_trial(id) and pro_until between now() and now() + interval '24 hours' loop
    v_key := 'trial_ending:' || r.id || ':' || to_char(r.pro_trial_used_at, 'YYYYMMDDHH24MI');
    if not exists (select 1 from public.notifications where dedupe_key = v_key) then
      perform public.enqueue_notification('trial_ending', v_key, r.id, null, null, null, public.pro_usage(r.id));
      perform public.notify_store(r.id, 'Your Pro trial ends tomorrow',
        E'On ' || to_char(r.pro_until at time zone 'Africa/Lagos', 'FMDay DD Mon, HH24:MI') || E' your store goes back to Free:\n'
        || E'• Only one of your stores stays on Woriki Market, and you pick which\n• Your own web address stops working\n• The Instagram shop, low-stock alerts and daily sales email stop\n'
        || E'• Extra shops and staff above Free are kept but locked\n\nPay for Pro before then and nothing changes.',
        'warning', '/app/grow', 'Keep Pro');
    end if;
  end loop;
  -- Paid Pro ending soon (not trials: they have their own reminder).
  for r in select id, pro_until from public.merchants
            where plan = 'pro' and not enterprise and pro_until is not null and pro_until between now() and now() + interval '3 days'
              and not public.is_pro_trial(id) loop
    perform public.enqueue_notification('pro_ending', 'pro_ending:' || r.id || ':' || to_char(r.pro_until, 'YYYY-MM-DD'), r.id, null, null, null,
      jsonb_build_object('until', r.pro_until));
  end loop;
  -- Ended: back to Free, tidy Market, and say what changed.
  for r in select id, pro_trial_used_at from public.merchants where plan = 'pro' and not enterprise and pro_until is not null and pro_until < now() loop
    v_trial := public.is_pro_trial(r.id);
    update public.merchants set plan = 'free' where id = r.id;
    v_off := public.free_listing_cleanup(r.id);
    if v_trial then
      perform public.enqueue_notification('trial_ended', 'trial_ended:' || r.id || ':' || to_char(r.pro_trial_used_at, 'YYYYMMDDHH24MI'), r.id, null, null, null,
        public.pro_usage(r.id) || jsonb_build_object('unlisted', v_off));
    else
      perform public.enqueue_notification('pro_ended', 'pro_ended:' || r.id || ':' || to_char(now(), 'YYYY-MM-DD'), r.id, null, null, null,
        jsonb_build_object('unlisted', v_off));
    end if;
    perform public.notify_store(r.id, case when v_trial then 'Your Pro trial has ended' else 'Your store is back on Free' end,
      E'Your store, products and orders are all still here.'
      || case when v_off > 0 then E'\n\n' || v_off || E' of your stores came off Woriki Market: Free lists one. Open Market & Pro and pick the store to list.' else '' end
      || E'\n\nGo Pro any time and every Pro feature comes back at once.',
      'info', '/app/grow', 'Go Pro');
    n := n + 1;
  end loop;
  return n;
end $$;

revoke all on function public.is_pro_trial(uuid), public.pro_usage(uuid), public.notify_store(uuid, text, text, text, text, text),
  public.free_listing_cleanup(uuid) from public, anon, authenticated;
grant execute on function public.is_pro_trial(uuid) to authenticated, service_role;
