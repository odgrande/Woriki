-- K2: Broadcast → Sent notices that still works with hundreds of notices.
-- Search, filter by who it went to and whether it is still showing, pages
-- of 25, and for each notice how many of the people it was for have seen
-- it, with the list of who has not.

-- Everyone a notice is for, by its audience (the same rule as announcement_for_me).
create function public.notice_audience(p_id uuid) returns table (user_id uuid)
language sql stable security definer set search_path = '' as $$
  select u.id from public.announcements a
    join auth.users u on
         a.audience = 'everyone'
      or (a.audience = 'sellers' and exists (select 1 from public.merchant_members mm where mm.user_id = u.id))
      or (a.audience = 'buyers' and exists (select 1 from public.customers c where c.user_id = u.id))
      or (a.audience = 'store' and exists (select 1 from public.merchant_members mm where mm.user_id = u.id and mm.merchant_id = a.merchant_id))
      or (a.audience = 'user' and u.id = a.user_id)
   where a.id = p_id
$$;

create function public.admin_notices(p_search text default null, p_audience text default null, p_state text default null,
                                     p_limit int default 25, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_q text := nullif(trim(coalesce(p_search, '')), '');
begin
  perform public.admin_guard();
  if p_state is not null and p_state not in ('live', 'ended', 'down') then raise exception 'bad_value' using errcode = '22023'; end if;
  return (
    with f as (
      select a.*, coalesce(m.name, u.email::text) as target
        from public.announcements a
        left join public.merchants m on m.id = a.merchant_id
        left join auth.users u on u.id = a.user_id
       where (p_audience is null or a.audience = p_audience)
         and (p_state is null
           or (p_state = 'down' and a.revoked_at is not null)
           or (p_state = 'ended' and a.revoked_at is null and a.ends_at is not null and a.ends_at <= now())
           or (p_state = 'live' and a.revoked_at is null and (a.ends_at is null or a.ends_at > now())))
         and (v_q is null or a.title ilike '%' || v_q || '%' or a.body ilike '%' || v_q || '%'
              or coalesce(m.name, u.email::text, '') ilike '%' || v_q || '%')
    ), page as (
      select * from f order by created_at desc
       limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0)
    )
    select jsonb_build_object(
      'total', (select count(*) from f),
      'rows', coalesce((select jsonb_agg(jsonb_build_object(
          'id', p.id, 'audience', p.audience, 'target', p.target, 'title', p.title, 'body', p.body, 'level', p.level,
          'require_ack', p.require_ack, 'link_url', p.link_url, 'created_at', p.created_at, 'ends_at', p.ends_at, 'revoked_at', p.revoked_at,
          'author', (select pa.label from public.platform_admins pa where pa.user_id = p.created_by),
          'for', (select count(*) from public.notice_audience(p.id)),
          'seen', (select count(*) from public.announcement_reads r where r.announcement_id = p.id),
          'acked', (select count(*) from public.announcement_reads r where r.announcement_id = p.id and r.acked_at is not null))
          order by p.created_at desc) from page p), '[]'::jsonb))
  );
end $$;

-- The people behind the counts: who has not seen it, who has, who has not agreed yet.
create function public.admin_notice_people(p_id uuid, p_which text, p_limit int default 50, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.admin_guard();
  if p_which not in ('unseen', 'seen', 'not_agreed') then raise exception 'bad_value' using errcode = '22023'; end if;
  return (
    with people as (
      select u.id, u.email::text as email, r.seen_at, r.acked_at
        from public.notice_audience(p_id) x
        join auth.users u on u.id = x.user_id
        left join public.announcement_reads r on r.announcement_id = p_id and r.user_id = u.id
       where (p_which = 'unseen' and r.user_id is null)
          or (p_which = 'seen' and r.user_id is not null)
          or (p_which = 'not_agreed' and r.acked_at is null)
    )
    select jsonb_build_object(
      'total', (select count(*) from people),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'email', p.email, 'seen_at', p.seen_at, 'acked_at', p.acked_at))
                          from (select * from people order by seen_at desc nulls last, email
                                 limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0)) p), '[]'::jsonb))
  );
end $$;

revoke all on function public.notice_audience(uuid), public.admin_notices(text, text, text, int, int),
  public.admin_notice_people(uuid, text, int, int) from public, anon, authenticated;
grant execute on function public.admin_notices(text, text, text, int, int), public.admin_notice_people(uuid, text, int, int) to authenticated;

select 'migration 52 ok' as done;
