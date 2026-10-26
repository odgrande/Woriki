-- "Verified" means checked, not just "payments switched on".
--
-- Until now a store counted as verified once Bachs switched its payouts on.
-- Bachs's sandbox switches everything on with nothing checked, and even in
-- live mode it is not a statement about who the seller is. The badge (and
-- Woriki Market) now needs all of:
--   * the owner's identity passed Bachs's check (government ID and a
--     selfie through Smile ID; the BVN against the national register when
--     Bachs asks for it);
--   * a business bank account in the store's name, named by the bank and
--     approved by Woriki;
--   * payments switched on.
-- Or Woriki checked the owner's ID or CAC papers itself (Woriki Control).

alter table public.merchants
  add column identity_status text not null default 'missing' check (identity_status in ('missing', 'pending', 'passed', 'failed')),
  add column identity_bvn text check (identity_bvn in ('ok', 'due', 'pending', 'failed', 'unknown')),
  add column identity_mode text check (identity_mode in ('live', 'sandbox')),
  add column identity_due text[] not null default '{}',
  add column identity_checked_at timestamptz;

-- Service role (connect-payouts): what Bachs says about the owner, statuses only.
create function public.set_store_identity(p_merchant uuid, p_identity text, p_bvn text, p_mode text, p_due text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.merchants
     set identity_status = p_identity, identity_bvn = p_bvn, identity_mode = p_mode,
         identity_due = coalesce(p_due[1:12], '{}'), identity_checked_at = now()
   where id = p_merchant;
end $$;

create or replace function public.store_verified(p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select m.verified_at is not null
        or (public.merchant_verified(m.payments) and m.identity_status = 'passed' and coalesce(m.identity_bvn, 'ok') not in ('failed', 'due')
            and exists (select 1 from public.store_payout_banks b where b.merchant_id = m.id and b.status = 'approved'))
      from public.merchants m where m.id = p_merchant), false)
$$;

-- The owner's checklist.
create function public.verification_status(p_merchant uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'verified', public.store_verified(m.id),
    'by_woriki', m.verified_at is not null,
    'connected', m.bachs_account_id is not null,
    'payments', coalesce(public.payments_ready(m.payments), false),
    'identity', m.identity_status, 'bvn', m.identity_bvn, 'mode', m.identity_mode, 'due', to_jsonb(m.identity_due),
    'checked_at', m.identity_checked_at,
    'bank', (select b.status from public.store_payout_banks b where b.merchant_id = m.id))
    from public.merchants m where m.id = p_merchant and public.is_member(m.id)
$$;

revoke all on function public.set_store_identity(uuid, text, text, text, text[]), public.verification_status(uuid) from public, anon, authenticated;
grant execute on function public.set_store_identity(uuid, text, text, text, text[]) to service_role;
grant execute on function public.verification_status(uuid) to authenticated;

select 'migration 45 ok' as done;
