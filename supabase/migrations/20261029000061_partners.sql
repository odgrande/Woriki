-- J4 Become a partner (/partner).
--
-- Organisations that work with traders (market associations, couriers,
-- banks and fintechs, trainers, agencies, suppliers) apply from /partner.
-- Applications land in Woriki Control → Partners, the admins are emailed,
-- and the team answers by email and keeps a status and note on each one.
-- Open to everyone, limited per connection so it cannot be flooded.

create table public.partner_applications (
  id          uuid primary key default gen_random_uuid(),
  org         text not null check (char_length(org) between 2 and 120),
  kind        text not null check (kind in ('market', 'logistics', 'finance', 'training', 'agency', 'supplier', 'other')),
  contact     text not null check (char_length(contact) between 2 and 80),
  email       text not null check (email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and char_length(email) <= 200),
  phone       text check (phone ~ '^\+?[0-9]{10,15}$'),
  website     text check (char_length(website) <= 200),
  city        text check (char_length(city) <= 80),
  reach       text check (char_length(reach) <= 80),           -- how many traders they work with, as they put it
  message     text not null check (char_length(message) between 10 and 2000),
  status      text not null default 'new' check (status in ('new', 'talking', 'partner', 'declined')),
  admin_note  text check (char_length(admin_note) <= 1000),
  ip_hash     text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index on public.partner_applications (status, created_at desc);
create index on public.partner_applications (ip_hash, created_at);
alter table public.partner_applications enable row level security;
revoke all on public.partner_applications from anon, authenticated;
grant all on public.partner_applications to service_role;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'welcome_merchant', 'new_order', 'order_update', 'wholesale_request', 'wholesale_approved', 'staff_invite',
  'early_access', 'low_stock', 'daily_summary', 'domain_request', 'pro_ending', 'pro_ended', 'referral_joined', 'referral_reward',
  'trial_started', 'trial_ending', 'trial_ended',
  'store_approved', 'store_declined', 'finish_store', 'admin_digest', 'admin_report',
  'store_deleting', 'store_deleted', 'admin_deletion',
  'payout_requested', 'payout_sent', 'payout_declined', 'payout_bank_changed',
  'payout_code', 'admin_payout_bank', 'payout_bank_reviewed',
  'buyer_message', 'store_message', 'tester_feedback', 'seller_invite', 'partner_application'));

create function public.submit_partner(p_org text, p_kind text, p_contact text, p_email text, p_phone text, p_website text,
                                      p_city text, p_reach text, p_message text) returns uuid
language plpgsql volatile security definer set search_path = '' as $$
declare v_hash text := public.request_ip_hash(); v_id uuid; a record;
        v_email text := lower(trim(coalesce(p_email, ''))); v_phone text := nullif(regexp_replace(coalesce(p_phone, ''), '[\s().-]', '', 'g'), '');
begin
  if length(trim(coalesce(p_org, ''))) < 2 then raise exception 'org_required' using errcode = '22023'; end if;
  if length(trim(coalesce(p_contact, ''))) < 2 then raise exception 'name_required' using errcode = '22023'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'bad_email' using errcode = '22023'; end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  if length(trim(coalesce(p_message, ''))) < 10 then raise exception 'say_more' using errcode = '22023'; end if;
  if p_kind not in ('market', 'logistics', 'finance', 'training', 'agency', 'supplier', 'other') then raise exception 'bad_kind' using errcode = '22023'; end if;
  if (v_hash is not null and (select count(*) from public.partner_applications where ip_hash = v_hash and created_at > now() - interval '1 hour') >= 3)
     or (select count(*) from public.partner_applications where created_at > now() - interval '1 hour') >= 60 then
    raise exception 'too_many_requests' using errcode = 'P0001';
  end if;
  insert into public.partner_applications (org, kind, contact, email, phone, website, city, reach, message, ip_hash)
  values (trim(p_org), p_kind, trim(p_contact), v_email, v_phone, nullif(left(trim(coalesce(p_website, '')), 200), ''),
          nullif(left(trim(coalesce(p_city, '')), 80), ''), nullif(left(trim(coalesce(p_reach, '')), 80), ''), left(trim(p_message), 2000), v_hash)
  returning id into v_id;
  for a in select u.id, u.email from public.platform_admins pa join auth.users u on u.id = pa.user_id where u.email is not null loop
    perform public.enqueue_notification('partner_application', 'partner:' || v_id || ':' || a.id, null, null, null, a.email,
      jsonb_build_object('org', trim(p_org), 'kind', p_kind, 'contact', trim(p_contact), 'email', v_email, 'city', p_city, 'message', left(trim(p_message), 600)));
  end loop;
  return v_id;
end $$;

create function public.admin_partners(p_status text default null, p_size int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  return jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from public.partner_applications group by 1) x), '{}'::jsonb),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.created_at desc) from (
      select id, org, kind, contact, email, phone, website, city, reach, message, status, admin_note, created_at, updated_at
        from public.partner_applications where p_status is null or status = p_status
       order by created_at desc
       limit least(greatest(coalesce(p_size, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) x), '[]'::jsonb));
end $$;

create function public.admin_set_partner(p_id uuid, p_status text, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r public.partner_applications; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.admin_guard();
  if p_status not in ('new', 'talking', 'partner', 'declined') then raise exception 'bad_value' using errcode = '22023'; end if;
  select * into r from public.partner_applications where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.partner_applications set status = p_status, admin_note = coalesce(left(v_note, 1000), admin_note), updated_at = now() where id = p_id;
  return public.admin_log('partner.update', 'partner', p_id::text, r.org || ': ' || r.status || ' → ' || p_status,
    jsonb_build_object('status', r.status), jsonb_build_object('status', p_status), v_note, false);
end $$;

revoke all on function public.submit_partner(text, text, text, text, text, text, text, text, text), public.admin_partners(text, int, int), public.admin_set_partner(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.submit_partner(text, text, text, text, text, text, text, text, text) to anon, authenticated;
grant execute on function public.admin_partners(text, int, int), public.admin_set_partner(uuid, text, text) to authenticated;

select 'migration 61 ok' as done;
