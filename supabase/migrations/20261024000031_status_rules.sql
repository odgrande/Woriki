-- Woriki Control: a store or an account moves between suspended and banned
-- only through active. Reactivate first, then suspend or ban: every step is
-- its own audited change, so undo always puts back exactly one step.

create or replace function public.check_status_step(p_from text, p_to text) returns void
language plpgsql immutable set search_path = '' as $$
begin
  if p_from in ('suspended', 'banned') and p_to in ('suspended', 'banned') and p_from <> p_to then
    raise exception 'reactivate_first' using errcode = '22023';
  end if;
end $$;

create or replace function public.admin_set_store(p_id uuid, p_patch jsonb, p_reason text default null) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  v_name text;
  v_status text;
  v_keys text[];
  v_before jsonb;
  v_after jsonb;
  v_patch jsonb := coalesce(p_patch, '{}'::jsonb);
begin
  perform public.admin_guard();
  select name, status into v_name, v_status from public.merchants where id = p_id for update;
  if not found then raise exception 'store_not_found' using errcode = 'P0002'; end if;
  if jsonb_typeof(v_patch) <> 'object' or v_patch = '{}'::jsonb
     or exists (select 1 from jsonb_object_keys(v_patch) k
                 where k not in ('status', 'status_reason', 'plan', 'pro_until', 'enterprise', 'listed', 'featured_until', 'delivery_mode')) then
    raise exception 'bad_change' using errcode = '22023';
  end if;
  if v_patch ? 'status' and v_patch ->> 'status' not in ('active', 'suspended', 'banned') then raise exception 'bad_status' using errcode = '22023'; end if;
  if v_patch ? 'status' then perform public.check_status_step(v_status, v_patch ->> 'status'); end if;
  if v_patch ? 'plan' and v_patch ->> 'plan' not in ('free', 'pro') then raise exception 'bad_plan' using errcode = '22023'; end if;
  if v_patch ? 'delivery_mode' and v_patch ->> 'delivery_mode' not in ('own', 'woriki') then raise exception 'bad_delivery_mode' using errcode = '22023'; end if;
  if v_patch ? 'status' and not v_patch ? 'status_reason' then
    v_patch := v_patch || jsonb_build_object('status_reason',
      case when v_patch ->> 'status' = 'active' then null else nullif(left(trim(coalesce(p_reason, '')), 500), '') end);
  end if;
  select array_agg(k) into v_keys from jsonb_object_keys(v_patch) k;
  v_before := public.admin_store_fields(p_id, v_keys);
  perform public.admin_apply_store(p_id, v_patch);
  v_after := public.admin_store_fields(p_id, v_keys);
  return public.admin_log('store.update', 'store', p_id::text,
    v_name || ': ' || coalesce((select string_agg(k || ' ' || coalesce(v_before ->> k, '—') || ' → ' || coalesce(v_after ->> k, '—'), ', ')
                         from unnest(v_keys) k where k <> 'status_reason'), 'reason updated'),
    v_before, v_after, p_reason, true);
end $$;

create or replace function public.admin_set_user(p_id uuid, p_status text, p_until timestamptz default null, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_email text; v_before jsonb; v_after jsonb; v_audit bigint;
begin
  perform public.admin_guard();
  select email into v_email from auth.users where id = p_id;
  if not found then raise exception 'user_not_found' using errcode = 'P0002'; end if;
  if p_id = auth.uid() or exists (select 1 from public.platform_admins where user_id = p_id) then
    raise exception 'cannot_change_admin' using errcode = '42501';
  end if;
  if p_status not in ('active', 'suspended', 'banned') then raise exception 'bad_status' using errcode = '22023'; end if;
  if p_until is not null and p_until <= now() then raise exception 'bad_until' using errcode = '22023'; end if;
  v_before := public.admin_user_state(p_id);
  perform public.check_status_step(v_before ->> 'status', p_status);
  perform public.admin_apply_user(p_id, jsonb_build_object('status', p_status,
    'reason', case when p_status = 'active' then null else nullif(left(trim(coalesce(p_reason, '')), 500), '') end,
    'until', case when p_status = 'suspended' then p_until end));
  v_after := public.admin_user_state(p_id);
  v_audit := public.admin_log('user.status', 'user', p_id::text,
    v_email || ': ' || (v_before ->> 'status') || ' → ' || (v_after ->> 'status'), v_before, v_after, p_reason, true);
  return v_after || jsonb_build_object('audit_id', v_audit, 'user_id', p_id);
end $$;

revoke all on function public.check_status_step(text, text) from public, anon, authenticated;
