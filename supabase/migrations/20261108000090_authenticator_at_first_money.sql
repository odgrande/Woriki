-- The authenticator at the first money moment, not at sign-up (8 Nov, founders' decision).
-- A new seller found the authenticator app at sign-up too much. Now a store owner without an
-- authenticator can use their store (products, stock, orders, design) with their email code,
-- at any time, not only in the first 24 hours. The authenticator is asked for where money is:
--   * unchanged, always the code (need_strong_sign_in, the payout and team functions): setting up
--     payments, the bank account, withdrawals, Payment received on WhatsApp orders, recording an
--     invoice payment, staff, deleting the store;
--   * still strict (setup_window_ok): setting where buyers pay you (pay-to details) or the
--     WhatsApp number for the first time after the first 24 hours, so someone in a seller's
--     email can never point buyers' money at their own account. Changing them always needs the code.
-- An owner who has set up an authenticator must still type its code (aal2) for every session.

create or replace function public.session_ok(p_role text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_service_role()
      or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or not public.has_authenticator()
$$;

-- The old, strict window: the authenticator code, or a brand-new account without one (set-up).
create function public.setup_window_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_service_role()
      or coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
      or (not public.has_authenticator()
          and exists (select 1 from auth.users u where u.id = auth.uid() and u.created_at > now() - interval '24 hours'))
$$;
revoke all on function public.setup_window_ok() from public, anon;
grant execute on function public.setup_window_ok() to authenticated, service_role;

do $$
declare def text; fixed text;
begin
  def := pg_get_functiondef('public.lock_payment_details()'::regprocedure);
  fixed := replace(def, 'elsif not public.session_ok(''owner'') then', 'elsif not public.setup_window_ok() then');
  if fixed = def then raise exception 'lock_payment_details: line not found'; end if;
  execute fixed;
end $$;
