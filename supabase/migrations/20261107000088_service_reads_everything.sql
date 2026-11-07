-- Withdrawals said "Could not read your bank account" for an approved account: Woriki's server
-- functions (the service role) had no read right on store_payout_banks or store_payouts. The
-- first migration granted the service role every table that existed then; tables added later
-- needed their own grant, and these two never got one (migration 23 fixed the same gap for the
-- delivery tables). Now the service role can use every table, and every table made from here on.
-- The service key never leaves Woriki's servers; Row Level Security still guards the website's keys.
-- Tables only: which functions the server may call stays decided function by function (it can never,
-- for example, make someone a Woriki admin: that is done in the SQL editor only).

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- Founders are added in the SQL editor only: the server may read the list, never change it.
revoke insert, update, delete, truncate on public.platform_admins from service_role;
