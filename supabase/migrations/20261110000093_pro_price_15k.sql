-- Pro costs less (founders' decision, 10 Nov 2026): ₦15,000 for a month, or
-- ₦144,000 for a year (₦12,000 a month). Everything that charges for Pro reads
-- pro_price: the Pro checkout, coupons and the launch offer (half of this).
-- Payments already started keep the amount they were started with.
create or replace function public.pro_price(p_period text) returns bigint language sql immutable set search_path = ''
  as $$ select case p_period when 'month' then 1500000 when 'year' then 14400000 end::bigint $$;
