-- Checkout only through Woriki's checkout server.
--
-- Until now the website's public key could call public.checkout() directly,
-- skipping the checks in the create-checkout function (store open, checkout
-- not paused, at most 10 checkouts per connection per 30 minutes). A bot could
-- use that to keep a store's stock on hold with made-up phone numbers.
-- Nobody could take money that way, but buyers could be blocked.
--
-- Now only the server can place an order. It checks who the buyer is first
-- (their sign-in, verified with Supabase) and passes that in, so prices still
-- follow the buyer's own account: approved wholesalers keep their prices and
-- store staff can still log WhatsApp orders.
create function public.checkout_as(
  p_user_id uuid, p_aal text,
  p_merchant_slug text, p_name text, p_phone text, p_items jsonb,
  p_channel public.sales_channel default 'web'
) returns table (order_reference text, tracking_token text, subtotal_kobo bigint, hold_expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  -- For the rest of this request, act as the buyer (or as a guest).
  perform set_config('request.jwt.claims', jsonb_build_object(
    'sub', p_user_id,
    'role', case when p_user_id is null then 'anon' else 'authenticated' end,
    'aal', case when p_aal = 'aal2' then 'aal2' else 'aal1' end)::text, true);
  return query select * from public.checkout(p_merchant_slug, p_name, p_phone, p_items, p_channel);
end $$;

revoke all on function public.checkout(text, text, text, jsonb, public.sales_channel) from public, anon, authenticated;
grant execute on function public.checkout(text, text, text, jsonb, public.sales_channel) to service_role;
revoke all on function public.checkout_as(uuid, text, text, text, text, jsonb, public.sales_channel) from public, anon, authenticated;
grant execute on function public.checkout_as(uuid, text, text, text, text, jsonb, public.sales_channel) to service_role;
