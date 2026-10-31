-- Audit fix (31 Oct): two bookings for one order at the same moment (the automatic
-- booking and a seller's tap, or a payment notice sent twice) could buy two courier
-- labels. Each booking now claims the order first; a second one is refused.
alter table public.orders add column booking_started_at timestamptz;

-- Claims the order for booking, unless it has a courier or another booking started
-- in the last 3 minutes. Woriki's servers only.
create function public.claim_courier_booking(p_order_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v boolean;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.orders set booking_started_at = now()
   where id = p_order_id and courier_order_id is null
     and (booking_started_at is null or booking_started_at < now() - interval '3 minutes')
  returning true into v;
  return coalesce(v, false);
end $$;

-- A booking that did not go through lets the next one try at once.
create function public.release_courier_booking(p_order_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.orders set booking_started_at = null where id = p_order_id and courier_order_id is null;
end $$;

revoke all on function public.claim_courier_booking(uuid), public.release_courier_booking(uuid) from public, anon, authenticated;
grant execute on function public.claim_courier_booking(uuid), public.release_courier_booking(uuid) to service_role;
