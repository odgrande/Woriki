-- A reseller who taps "Ask for wholesale prices" twice at once got an error
-- on the second tap (both taps tried to create the same customer). Each
-- store + account, and each store + phone, now registers one at a time: the
-- second tap simply updates the first. Asking again later also failed (a
-- text value was written to the status column); that is fixed here too.
create or replace function public.register_wholesaler(p_merchant_slug text, p_name text, p_phone text, p_business text)
returns public.customers
language plpgsql security definer set search_path = '' as $$
declare
  v_merchant_id uuid;
  v_customer public.customers;
  v_phone text := public.normalise_phone(p_phone);
begin
  if auth.uid() is null then
    raise exception 'sign_in_required' using errcode = '42501';
  end if;
  select id into v_merchant_id from public.merchants where slug = p_merchant_slug;
  if not found then
    raise exception 'merchant_not_found' using errcode = 'P0002';
  end if;
  -- Always in this order (account, then phone), so two requests never wait on each other in a circle.
  perform pg_advisory_xact_lock(hashtextextended('wholesaler:' || v_merchant_id || ':user:' || auth.uid(), 0));
  perform pg_advisory_xact_lock(hashtextextended('wholesaler:' || v_merchant_id || ':phone:' || coalesce(v_phone, ''), 0));

  -- Already registered with this store: update the request.
  select * into v_customer from public.customers where merchant_id = v_merchant_id and user_id = auth.uid();
  if found then
    update public.customers
       set name = trim(p_name), business_name = nullif(trim(p_business), ''),
           wholesale_status = (case when wholesale_status = 'approved' then 'approved' else 'pending' end)::public.wholesale_status
     where id = v_customer.id returning * into v_customer;
    return v_customer;
  end if;

  -- Same phone used at checkout before: link it. Earlier orders stay hidden
  -- from this account (see linked_at).
  select * into v_customer from public.customers where merchant_id = v_merchant_id and phone = v_phone;
  if found then
    if v_customer.user_id is not null then
      raise exception 'phone_belongs_to_another_account' using errcode = '23505';
    end if;
    update public.customers
       set user_id = auth.uid(), linked_at = now(), name = trim(p_name),
           business_name = nullif(trim(p_business), ''), wholesale_status = 'pending'
     where id = v_customer.id returning * into v_customer;
    return v_customer;
  end if;

  insert into public.customers (merchant_id, user_id, linked_at, name, phone, business_name, wholesale_status)
  values (v_merchant_id, auth.uid(), now(), trim(p_name), v_phone, nullif(trim(p_business), ''), 'pending')
  returning * into v_customer;
  return v_customer;
end $$;
