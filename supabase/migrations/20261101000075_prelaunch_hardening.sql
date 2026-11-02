-- Pre-launch hardening (1 Nov), from the leak hunt and test run.
-- 1. Product photos: anyone could list every file in the bucket (and so find unlisted
--    products). Photos stay public by their links; only a store's own team can list its folder.
-- 2. The email and alert job: anyone with the public key could start a run. It only ever
--    sends what is queued, but runs are now spaced a few seconds apart (set in send-notifications).
-- 3. Staff invite emails were keyed to the second, so a resend in the same second as the
--    invite (only possible in tests) was taken for a duplicate. Keyed to the millisecond now.

do $$
begin
  execute 'drop policy if exists "products read" on storage.objects';
  execute $p$create policy "products read" on storage.objects for select to authenticated
    using (bucket_id = 'products' and public.is_member(((storage.foldername(name))[1])::uuid))$p$;
exception when undefined_table or invalid_schema_name then
  raise notice 'storage schema not present (test database): products policy skipped';
end $$;

create table public.job_runs (
  job    text primary key,
  ran_at timestamptz not null
);
alter table public.job_runs enable row level security;
grant all on public.job_runs to service_role;

-- True (and records the run) when the job last ran at least p_seconds ago. Woriki's servers only.
create function public.job_may_run(p_job text, p_seconds int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v boolean;
begin
  if not public.is_service_role() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.job_runs (job, ran_at) values (p_job, now())
  on conflict (job) do update set ran_at = now()
   where public.job_runs.ran_at < now() - make_interval(secs => p_seconds)
  returning true into v;
  return coalesce(v, false);
end $$;
revoke all on function public.job_may_run(text, int) from public, anon, authenticated;
grant execute on function public.job_may_run(text, int) to service_role;

create or replace function public.notify_invite() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.enqueue_notification('staff_invite',
    'invite:' || new.merchant_id || ':' || new.email || ':' || floor(extract(epoch from new.created_at) * 1000)::bigint,
    new.merchant_id, null, null, new.email, '{}');
  return new;
end $$;
