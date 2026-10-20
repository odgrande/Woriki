-- Deleting a product keeps its history: orders still name what was sold, so
-- the product is archived (gone from the dashboard and the store) instead.
-- Removing a colour or size sets that variant inactive, for the same reason.
alter table public.products add column archived_at timestamptz;
grant update (archived_at) on public.products to authenticated;

-- An archived product is never on the store, whatever is_active says.
create function public.archive_hides_product() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.archived_at is not null then new.is_active := false; end if;
  return new;
end $$;
create trigger archive_hides_product before update of archived_at, is_active on public.products
  for each row execute function public.archive_hides_product();
revoke all on function public.archive_hides_product() from public, anon, authenticated;
