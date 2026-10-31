-- Audit fix (31 Oct): with only a seller's email, someone could change where
-- buyers pay (the "pay to" note sent in WhatsApp replies) or the store's
-- WhatsApp number, and divert the money. Changing either (not setting it the
-- first time, during store set-up) now needs the authenticator code, like
-- withdrawals and bank changes. Woriki's own servers are not affected.
create function public.lock_payment_details() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- Signed-in website users only; Woriki itself (servers, SQL editor) is not checked here.
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if (old.pay_note is not null and new.pay_note is distinct from old.pay_note)
     or (old.whatsapp_phone is not null and new.whatsapp_phone is distinct from old.whatsapp_phone) then
    perform public.need_strong_sign_in();
  end if;
  return new;
end $$;
create trigger lock_payment_details before update of pay_note, whatsapp_phone on public.merchants
  for each row execute function public.lock_payment_details();
