-- Sign-in alerts (fix, 31 Oct): the first version skipped a seller's "very first"
-- recorded sign-in. Recording only started on 31 Oct, so every existing seller's
-- next sign-in was silent. Now every new sign-in is alerted, except in the first
-- 10 minutes of a brand-new account (the sign-up itself).
create or replace function public.record_sign_in(p_device text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_session uuid;
  v_ip text;
  v_email text;
  v_new boolean;
  v_brand_new boolean;
begin
  if v_user is null then return; end if;
  begin v_session := (auth.jwt() ->> 'session_id')::uuid; exception when others then return; end;
  if v_session is null then return; end if;
  begin
    v_ip := split_part(coalesce(current_setting('request.headers', true)::json ->> 'cf-connecting-ip',
                                current_setting('request.headers', true)::json ->> 'x-forwarded-for', ''), ',', 1);
  exception when others then v_ip := null; end;
  insert into public.sign_ins (user_id, session_id, device, ip)
  values (v_user, v_session, left(coalesce(nullif(trim(p_device), ''), 'A browser'), 80), nullif(trim(v_ip), ''))
  on conflict (user_id, session_id) do nothing
  returning true into v_new;
  if not coalesce(v_new, false) then return; end if;
  -- Sellers only. Not in the first 10 minutes of a brand-new account (that is the sign-up itself).
  if not exists (select 1 from public.merchant_members mm where mm.user_id = v_user) then return; end if;
  select u.email, u.created_at > now() - interval '10 minutes' into v_email, v_brand_new from auth.users u where u.id = v_user;
  if v_brand_new then return; end if;
  perform public.enqueue_notification('new_sign_in', 'signin:' || v_session, null, null, null, v_email,
    jsonb_build_object('user_id', v_user, 'device', left(coalesce(nullif(trim(p_device), ''), 'A browser'), 80),
                       'ip', nullif(trim(v_ip), ''), 'signed_in_at', now()));
end $$;
