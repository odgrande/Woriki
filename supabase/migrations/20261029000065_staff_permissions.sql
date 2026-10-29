-- Staff with permission settings (asked 29 Oct).
-- * Free: the owner alone. Pro: the owner plus up to 2 staff. Enterprise: no limit.
-- * The owner ticks what each staff member may do:
--     stock     record stall sales, new stock and counts
--     orders    see and handle orders, WhatsApp orders and couriers (with buyers' names and phones)
--     products  add and edit products, photos and bundles
--     buyers    messages with buyers and wholesaler approvals
--     invoices  make and send invoices and record payments
-- * Money, payouts, plan, design, team and store settings stay with the owner.
-- * Staff act only while the store is on Pro or Enterprise.
-- Existing staff keep everything they could do before.

alter table public.merchant_members
  add column permissions text[] not null default array['stock', 'orders', 'products', 'buyers', 'invoices']
  check (permissions <@ array['stock', 'orders', 'products', 'buyers', 'invoices']);
alter table public.merchant_invites
  add column permissions text[] not null default array['stock', 'orders']
  check (permissions <@ array['stock', 'orders', 'products', 'buyers', 'invoices']);

-- May the signed-in person do this in this store? Owners, Woriki and admins always;
-- staff when the owner ticked it and the store is on Pro or Enterprise.
create function public.member_can(p_perm text, p_merchant uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_service_role()
      or public.is_owner(p_merchant)
      or (public.is_member(p_merchant)
          and public.is_pro(p_merchant)
          and exists (select 1 from public.merchant_members m
                       where m.merchant_id = p_merchant and m.user_id = auth.uid()
                         and m.role = 'staff' and p_perm = any(m.permissions)))
$$;
revoke all on function public.member_can(text, uuid) from public, anon;
grant execute on function public.member_can(text, uuid) to authenticated, service_role;

-- A new staff member gets the permissions the owner chose on their invite.
create function public.staff_permissions_from_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v text[];
begin
  if new.role = 'staff' then
    select i.permissions into v from public.merchant_invites i join auth.users u on lower(u.email) = i.email
     where i.merchant_id = new.merchant_id and u.id = new.user_id;
    if v is not null then new.permissions := v; end if;
  end if;
  return new;
end $$;
create trigger staff_permissions_from_invite before insert on public.merchant_members
  for each row execute function public.staff_permissions_from_invite();

-- Every action a staff member can take checks the matching permission. The live
-- definitions are rewritten in place, so nothing else in them changes.
do $$
declare
  r record;
  def text;
  fixed text;
  total int := 0;
  plan jsonb := '{
    "orders":   ["checkout", "update_order_status", "report_buyer", "report_courier", "confirm_direct_payment", "decline_direct_order"],
    "stock":    ["record_stock_movement"],
    "buyers":   ["decide_wholesaler", "send_buyer_message", "store_thread", "store_reply", "store_threads", "store_unread_messages"],
    "invoices": ["save_invoice", "send_invoice", "record_invoice_payment", "cancel_invoice"]
  }';
  perm text;
  fn text;
begin
  for perm in select jsonb_object_keys(plan) loop
    for fn in select jsonb_array_elements_text(plan -> perm) loop
      for r in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.proname = fn loop
        def := pg_get_functiondef(r.oid);
        fixed := replace(def, 'public.is_member(', format('public.member_can(%L, ', perm));
        if fixed = def then raise exception 'no membership check found in %', fn; end if;
        execute fixed;
        total := total + 1;
      end loop;
    end loop;
  end loop;
  if total < 17 then raise exception 'expected at least 17 functions, changed %', total; end if;
end $$;

-- Products, photos and bundles: everyone on the team can see them; changing them needs "products".
drop policy products_member_all on public.products;
create policy products_member_read on public.products for select to authenticated using (public.is_member(merchant_id));
create policy products_staff_write on public.products for insert to authenticated with check (public.member_can('products', merchant_id));
create policy products_staff_update on public.products for update to authenticated
  using (public.member_can('products', merchant_id)) with check (public.member_can('products', merchant_id));
create policy products_staff_delete on public.products for delete to authenticated using (public.member_can('products', merchant_id));

drop policy variants_member_all on public.product_variants;
create policy variants_member_read on public.product_variants for select to authenticated using (public.is_member(merchant_id));
create policy variants_staff_write on public.product_variants for insert to authenticated with check (public.member_can('products', merchant_id));
create policy variants_staff_update on public.product_variants for update to authenticated
  using (public.member_can('products', merchant_id)) with check (public.member_can('products', merchant_id));
create policy variants_staff_delete on public.product_variants for delete to authenticated using (public.member_can('products', merchant_id));

drop policy bundles_member_all on public.bundles;
create policy bundles_member_read on public.bundles for select to authenticated using (public.is_member(merchant_id));
create policy bundles_staff_write on public.bundles for insert to authenticated with check (public.member_can('products', merchant_id));
create policy bundles_staff_update on public.bundles for update to authenticated
  using (public.member_can('products', merchant_id)) with check (public.member_can('products', merchant_id));
create policy bundles_staff_delete on public.bundles for delete to authenticated using (public.member_can('products', merchant_id));

drop policy bundle_items_member_all on public.bundle_items;
create policy bundle_items_member_read on public.bundle_items for select to authenticated using (public.is_member(merchant_id));
create policy bundle_items_staff_write on public.bundle_items for insert to authenticated with check (public.member_can('products', merchant_id));
create policy bundle_items_staff_update on public.bundle_items for update to authenticated
  using (public.member_can('products', merchant_id)) with check (public.member_can('products', merchant_id));
create policy bundle_items_staff_delete on public.bundle_items for delete to authenticated using (public.member_can('products', merchant_id));

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage') then
    execute 'drop policy if exists "products write by members" on storage.objects';
    execute 'drop policy if exists "products update by members" on storage.objects';
    execute 'drop policy if exists "products delete by members" on storage.objects';
    execute $p$create policy "products write by members" on storage.objects for insert to authenticated
      with check (bucket_id = 'products' and public.member_can('products', ((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy "products update by members" on storage.objects for update to authenticated
      using (bucket_id = 'products' and public.member_can('products', ((storage.foldername(name))[1])::uuid))$p$;
    execute $p$create policy "products delete by members" on storage.objects for delete to authenticated
      using (bucket_id = 'products' and public.member_can('products', ((storage.foldername(name))[1])::uuid))$p$;
  end if;
end $$;

-- Orders and buyers' details: only staff with "orders" (or "buyers" for buyer details). Buyers still see their own.
drop policy orders_read on public.orders;
create policy orders_read on public.orders for select to authenticated
  using (public.member_can('orders', merchant_id)
         or exists (select 1 from public.customers c
                     where c.id = customer_id and c.user_id = auth.uid()
                       and (c.linked_at is null or orders.created_at >= c.linked_at)));
drop policy order_items_read on public.order_items;
create policy order_items_read on public.order_items for select to authenticated
  using (public.member_can('orders', merchant_id)
         or exists (select 1 from public.orders o join public.customers c on c.id = o.customer_id
                     where o.id = order_id and c.user_id = auth.uid()));
drop policy order_events_read on public.order_events;
create policy order_events_read on public.order_events for select to authenticated
  using (public.member_can('orders', merchant_id)
         or exists (select 1 from public.orders o join public.customers c on c.id = o.customer_id
                     where o.id = order_id and c.user_id = auth.uid()));
drop policy order_bundles_member_read on public.order_bundles;
create policy order_bundles_member_read on public.order_bundles for select to authenticated using (public.member_can('orders', merchant_id));

drop policy customers_member_read on public.customers;
create policy customers_member_read on public.customers for select to authenticated
  using (public.member_can('orders', merchant_id) or public.member_can('buyers', merchant_id) or user_id = auth.uid());
drop policy customers_member_update on public.customers;
create policy customers_member_update on public.customers for update to authenticated
  using (public.member_can('buyers', merchant_id));

drop policy invoices_member_read on public.invoices;
create policy invoices_member_read on public.invoices for select to authenticated using (public.member_can('invoices', merchant_id));
drop policy invoice_lines_member_read on public.invoice_lines;
create policy invoice_lines_member_read on public.invoice_lines for select to authenticated using (public.member_can('invoices', merchant_id));
drop policy invoice_payments_member_read on public.invoice_payments;
create policy invoice_payments_member_read on public.invoice_payments for select to authenticated using (public.member_can('invoices', merchant_id));

-- Inviting: Pro has up to 2 staff, Enterprise no limit; the owner picks the permissions.
drop function public.invite_staff(uuid, text);
create function public.invite_staff(p_merchant_id uuid, p_email text, p_permissions text[] default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_perms text[] := coalesce(p_permissions, array['stock', 'orders']);
  v_last timestamptz;
begin
  if not public.is_owner(p_merchant_id) then
    raise exception 'owner_only' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'invalid_email' using errcode = '22023';
  end if;
  if v_email = lower(coalesce(auth.jwt() ->> 'email', '')) then
    raise exception 'invite_yourself' using errcode = '22023';
  end if;
  if cardinality(v_perms) = 0 or not (v_perms <@ array['stock', 'orders', 'products', 'buyers', 'invoices']) then
    raise exception 'bad_permissions' using errcode = '22023';
  end if;
  if exists (select 1 from public.merchant_members m join auth.users u on u.id = m.user_id
              where m.merchant_id = p_merchant_id and lower(u.email) = v_email) then
    raise exception 'already_member' using errcode = '23505';
  end if;
  -- Staff come with Pro (up to 2) and Enterprise (no limit); Free is the owner alone.
  if not public.is_pro(p_merchant_id) then raise exception 'pro_only_staff' using errcode = '42501'; end if;
  if not (select enterprise from public.merchants where id = p_merchant_id)
     and (select count(*) from public.merchant_members where merchant_id = p_merchant_id and role = 'staff')
       + (select count(*) from public.merchant_invites i where i.merchant_id = p_merchant_id and i.email <> v_email) >= 2 then
    raise exception 'staff_limit' using errcode = '22023';
  end if;
  select created_at into v_last from public.merchant_invites where merchant_id = p_merchant_id and email = v_email;
  if v_last is not null and v_last > now() - interval '10 minutes' then
    raise exception 'invite_just_sent' using errcode = '22023';
  end if;
  insert into public.merchant_invites (merchant_id, email, invited_by, permissions)
  values (p_merchant_id, v_email, auth.uid(), v_perms)
  on conflict (merchant_id, email) do update set created_at = now(), invited_by = excluded.invited_by, permissions = excluded.permissions;
end $$;
revoke all on function public.invite_staff(uuid, text, text[]) from public, anon;
grant execute on function public.invite_staff(uuid, text, text[]) to authenticated, service_role;

-- The owner changes what a staff member (or a pending invite) may do.
create function public.set_staff_permissions(p_merchant_id uuid, p_user_id uuid, p_email text, p_permissions text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not public.is_owner(p_merchant_id) then raise exception 'owner_only' using errcode = '42501'; end if;
  if p_permissions is null or not (p_permissions <@ array['stock', 'orders', 'products', 'buyers', 'invoices']) then
    raise exception 'bad_permissions' using errcode = '22023';
  end if;
  if p_user_id is not null then
    update public.merchant_members set permissions = p_permissions
     where merchant_id = p_merchant_id and user_id = p_user_id and role = 'staff';
  else
    update public.merchant_invites set permissions = p_permissions
     where merchant_id = p_merchant_id and email = lower(trim(coalesce(p_email, '')));
  end if;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'not_found' using errcode = 'P0002'; end if;
end $$;
revoke all on function public.set_staff_permissions(uuid, uuid, text, text[]) from public, anon;
grant execute on function public.set_staff_permissions(uuid, uuid, text, text[]) to authenticated, service_role;

-- The team list shows each person's permissions.
drop function public.store_team(uuid);
create function public.store_team(p_merchant_id uuid)
returns table (user_id uuid, email text, role public.member_role, pending boolean, invited_at timestamptz, permissions text[])
language sql stable security definer set search_path = '' as $$
  select m.user_id, u.email::text, m.role, false, null::timestamptz, m.permissions from public.merchant_members m
    join auth.users u on u.id = m.user_id where m.merchant_id = p_merchant_id and public.is_member(p_merchant_id)
  union all
  select null, i.email, i.role, true, i.created_at, i.permissions from public.merchant_invites i
   where i.merchant_id = p_merchant_id and public.is_member(p_merchant_id)
$$;
revoke all on function public.store_team(uuid) from public, anon;
grant execute on function public.store_team(uuid) to authenticated, service_role;

select 'migration 65 ok' as done;
