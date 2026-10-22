-- The server functions (service role) read and write these tables directly:
-- woriki-delivery reads the switches and pickups and saves quotes; shipping
-- and bachs-webhook read pickups. Earlier tables say so explicitly; these did
-- not, so the server could not see that Woriki Delivery was on.
-- Everyone else still has no access (see 20261022000018 and ...19).
grant select on public.platform_settings to service_role;
grant select, insert, update, delete on public.woriki_pickups to service_role;
grant select, insert, delete on public.delivery_quotes to service_role;
