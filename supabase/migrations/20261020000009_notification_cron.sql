-- Run the email sender every minute. pg_net makes the HTTP call; the anon
-- key is public (it ships in the website) and the function only sends what
-- is already queued, so calling it is harmless.
do $$
begin
  create extension if not exists pg_net;
  perform cron.unschedule('woriki-send-notifications') where exists (select 1 from cron.job where jobname = 'woriki-send-notifications');
  perform cron.schedule('woriki-send-notifications', '* * * * *', $job$
    select net.http_post(
      url := 'https://otftabzkboedhzxusxtv.supabase.co/functions/v1/send-notifications',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im90ZnRhYnprYm9lZGh6eHVzeHR2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTI0NzgyMzksImV4cCI6MjEwODA1NDIzOX0.M9AKkFpynHjLTgOf7mf6wRGvihLfwogTvBRF7e1Sreg'),
      body := '{}'::jsonb
    )
  $job$);
exception when others then
  raise warning 'notification schedule not created (%): emails stay queued until it is.', sqlerrm;
end $$;
