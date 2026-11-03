-- Phone alerts and signing out (3 Nov). "Sign out everywhere else" left the other phones
-- getting the seller's order alerts: a borrowed phone, or someone who got in and turned
-- alerts on, kept seeing orders after being signed out. Now it switches off this person's
-- alerts on every phone except the one they are using. (Signing out on a phone asks whether
-- to keep its alerts; the sign-out after an hour without activity keeps them.)

create function public.push_forget_others(p_keep_endpoint text default null) returns int
language plpgsql security definer set search_path = '' as $$
declare v int;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  delete from public.push_subscriptions s
   where s.user_id = auth.uid() and s.endpoint is distinct from p_keep_endpoint;
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function public.push_forget_others(text) from public, anon;
grant execute on function public.push_forget_others(text) to authenticated;

-- Admin history (3 Nov). A store's or account's panel in Woriki Control shows its five
-- latest admin changes; "Full history" opens the Audit log for that store or account only,
-- page by page, where it can also be downloaded.
drop function public.admin_audit_log(int, int, text, text, timestamptz);
create function public.admin_audit_log(p_limit int default 50, p_offset int default 0, p_search text default null,
                                       p_type text default null, p_from timestamptz default null, p_target_id text default null)
returns table (id bigint, admin text, action text, target_type text, target_id text, summary text, reason text,
               undoable boolean, undone_at timestamptz, undo_of bigint, created_at timestamptz, total bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  return query
  select a.id, coalesce(pa.label, 'Admin'), a.action, a.target_type, a.target_id, a.summary, a.reason,
         a.undoable, a.undone_at, a.undo_of, a.created_at, count(*) over ()
    from public.admin_audit a left join public.platform_admins pa on pa.user_id = a.admin_id
   where (p_type is null or a.target_type = p_type or (p_type = 'undo' and a.action = 'undo'))
     and (p_target_id is null or a.target_id = p_target_id)
     and (p_from is null or a.created_at >= p_from)
     and (q is null or a.summary ilike '%' || q || '%' or coalesce(a.reason, '') ilike '%' || q || '%' or a.action ilike '%' || q || '%')
   order by a.created_at desc
   limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end $$;
revoke all on function public.admin_audit_log(int, int, text, text, timestamptz, text) from public, anon;
grant execute on function public.admin_audit_log(int, int, text, text, timestamptz, text) to authenticated;
