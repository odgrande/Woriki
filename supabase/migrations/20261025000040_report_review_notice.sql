-- Reports: the store that flagged a buyer also hears when Woriki starts a
-- review, not only when it is closed.

create or replace function public.admin_set_report(p_id uuid, p_status text, p_note text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare r public.reports; v_note text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform public.admin_guard();
  if p_status not in ('open', 'reviewing', 'actioned', 'dismissed') then raise exception 'bad_value' using errcode = '22023'; end if;
  select * into r from public.reports where id = p_id for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  update public.reports set status = p_status, admin_note = coalesce(left(v_note, 1000), admin_note),
         resolved_at = case when p_status in ('actioned', 'dismissed') then now() end,
         resolved_by = case when p_status in ('actioned', 'dismissed') then auth.uid() end
   where id = p_id;
  if r.kind = 'buyer' and r.merchant_id is not null and p_status in ('reviewing', 'actioned', 'dismissed') and p_status <> r.status then
    perform public.notify_store(r.merchant_id,
      case p_status when 'reviewing' then 'Woriki is looking into the buyer you flagged'
                    when 'actioned' then 'Woriki acted on the buyer you flagged' else 'Woriki reviewed the buyer you flagged' end,
      coalesce(v_note, case p_status when 'reviewing' then 'We have started a review and will tell you what we decide.'
                                     when 'actioned' then 'Thank you for telling us. We took action.' else 'We looked into it and took no action this time.' end),
      'info', '/app/orders', 'Open orders');
  end if;
  return public.admin_log('report.update', 'report', p_id::text, r.kind || ' report (' || r.reason || '): ' || r.status || ' → ' || p_status,
    jsonb_build_object('status', r.status, 'admin_note', r.admin_note), jsonb_build_object('status', p_status, 'admin_note', coalesce(v_note, r.admin_note)), v_note, false);
end $$;

select 'migration 40 ok' as done;
