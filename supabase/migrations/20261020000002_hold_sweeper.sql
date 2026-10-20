-- Release unpaid holds every minute. pg_cron is available on every Supabase
-- plan; enable it once under Database > Extensions if this migration warns.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('woriki-release-expired-holds', '* * * * *',
                        'select public.release_expired_holds()');
exception when others then
  raise warning 'pg_cron not available (%). Holds will not be released automatically.', sqlerrm;
end $$;
