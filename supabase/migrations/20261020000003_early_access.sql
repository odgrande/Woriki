-- Merchants who ask for early access from the landing page. Visitors can add
-- a row; nobody but the service role can read them back.
create table public.early_access (
  id            bigint generated always as identity primary key,
  business_name text not null check (length(business_name) between 2 and 120),
  phone         text not null check (phone ~ '^\+?[0-9]{10,15}$'),
  sells         text check (length(sells) <= 120),
  market        text check (length(market) <= 80),
  created_at    timestamptz not null default now()
);

alter table public.early_access enable row level security;
grant insert (business_name, phone, sells, market) on public.early_access to anon, authenticated;
grant all on public.early_access to service_role;

create policy early_access_insert on public.early_access for insert to anon, authenticated
  with check (true);

-- Store numbers in one format: "0803..." becomes "+234803...".
create function public.early_access_normalise() returns trigger
language plpgsql as $$
begin
  new.phone := public.normalise_phone(new.phone);
  return new;
end $$;
create trigger early_access_normalise before insert on public.early_access
  for each row execute function public.early_access_normalise();
