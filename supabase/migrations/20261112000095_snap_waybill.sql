-- Snap the waybill (12 Nov 2026). Wholesalers send goods with the courier, bus or
-- driver they already use, on a paper waybill. Instead of typing it, the seller
-- takes one photo of the waybill (or the bus and its plate) and, if they like, adds
-- the driver's number. The order moves to "sent" and the buyer's tracking page
-- shows the photo and the driver's number, so the buyer stops calling to ask.
-- Free: photos go to Supabase storage (no paid service), about 150 KB each.

-- Photos: anyone with the link can see one (the tracking page is the only place
-- that links to it, behind the order's secret token); only the store's members can
-- add one, under a folder named after the store's id: waybills/<merchant_id>/<uuid>.webp.
-- Nobody can list the bucket.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('waybills', 'waybills', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do nothing;
    if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'waybills write by members') then
      execute $p$create policy "waybills write by members" on storage.objects for insert to authenticated
        with check (bucket_id = 'waybills' and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
    end if;
  end if;
end $$;

alter table public.order_events
  add column if not exists photo_path text check (photo_path is null or length(photo_path) <= 200),
  add column if not exists driver_phone text check (driver_phone is null or driver_phone ~ '^\+?[0-9]{10,15}$');

-- Sent, with the waybill photo: the usual "sent" step, then the photo and the driver's
-- number on that step. The waybill number and the courier are optional with a photo.
create or replace function public.send_with_photo(p_order_id uuid, p_courier text, p_waybill text, p_photo_path text, p_driver_phone text)
returns void
language plpgsql security definer set search_path = '' as $$
declare o public.orders; v_phone text := nullif(regexp_replace(coalesce(p_driver_phone, ''), '[\s().-]', '', 'g'), '');
begin
  select * into o from public.orders where id = p_order_id;
  if not found or not public.is_member(o.merchant_id) then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if p_photo_path is null or p_photo_path not like o.merchant_id::text || '/%' or length(p_photo_path) > 200 then
    raise exception 'bad_photo' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^\+?[0-9]{10,15}$' then raise exception 'bad_phone' using errcode = '22023'; end if;
  perform public.update_order_status(p_order_id, 'dispatched', null,
    nullif(left(trim(coalesce(p_courier, '')), 80), ''), nullif(left(trim(coalesce(p_waybill, '')), 80), ''));
  update public.order_events set photo_path = p_photo_path, driver_phone = v_phone
   where id = (select id from public.order_events where order_id = p_order_id and status = 'dispatched' order by created_at desc, id desc limit 1);
end $$;
revoke all on function public.send_with_photo(uuid, text, text, text, text) from public, anon;
grant execute on function public.send_with_photo(uuid, text, text, text, text) to authenticated;

-- The tracking page shows the photo and the driver's number with the "sent" step.
do $$
declare def text; fixed text;
begin
  def := pg_get_functiondef('public.order_tracking(text)'::regprocedure);
  fixed := replace(def, '''courier'', e.courier, ''waybill_number'', e.waybill_number)',
                        '''courier'', e.courier, ''waybill_number'', e.waybill_number, ''photo_path'', e.photo_path, ''driver_phone'', e.driver_phone)');
  if fixed = def then raise exception 'order_tracking: line not found'; end if;
  execute fixed;
end $$;

-- Migration 94's paused-admin list: the server reads and writes every table (see the
-- service-role rule in migration 88). Bringing an admin back still needs the SQL editor.
grant select, insert, update, delete on public.platform_admins_paused to service_role;
