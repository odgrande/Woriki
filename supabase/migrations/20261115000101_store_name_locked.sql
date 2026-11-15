-- A store's name is fixed once the store is made (founders' decision, 15 Nov 2026).
-- Buyers, invoices and bank checks go by it, so a seller cannot change it from Settings:
-- they email Woriki, and Woriki renames it in Woriki Control (logged, with a reason, undoable).

-- Patches a live function in place. Line breaks and spaces are matched loosely (the live database
-- may hold \r\n where this file has \n), and a patch already applied is skipped, so this file can
-- be run again safely.
create or replace function pg_temp.patch(p_fn text, p_from text, p_to text) returns void
language plpgsql as $$
declare def text; fixed text;
  rx_from text := regexp_replace(regexp_replace(p_from, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g'), '\s+', '\\s+', 'g');
  rx_to text := regexp_replace(regexp_replace(p_to, '([.^$*+?()\[\]{}|\\])', '\\\1', 'g'), '\s+', '\\s+', 'g');
begin
  def := pg_get_functiondef(p_fn::regprocedure);
  if def ~ rx_to then return; end if;
  fixed := regexp_replace(def, rx_from, replace(p_to, '\', '\\'));
  if fixed = def then raise exception 'patch did not apply to %: %', p_fn, left(p_from, 80); end if;
  execute fixed;
end $$;

create or replace function public.lock_store_name() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'authenticated' then return new; end if;
  if coalesce(current_setting('woriki.store_rename', true), '') = 'on' then return new; end if;
  if new.name is distinct from old.name then raise exception 'name_locked' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists lock_store_name on public.merchants;
create trigger lock_store_name before update on public.merchants for each row execute function public.lock_store_name();

-- Woriki Control may rename a store.
select pg_temp.patch('public.admin_set_store(uuid,jsonb,text)',
  'where k not in (''status'', ''status_reason'', ''plan'', ''pro_until'', ''enterprise'', ''listed'', ''featured_until'', ''delivery_mode'')) then',
  'where k not in (''status'', ''status_reason'', ''plan'', ''pro_until'', ''enterprise'', ''listed'', ''featured_until'', ''delivery_mode'', ''name'')) then');
select pg_temp.patch('public.admin_set_store(uuid,jsonb,text)',
  'if v_patch ? ''plan'' and',
  'if v_patch ? ''name'' and length(trim(coalesce(v_patch ->> ''name'', ''''))) not between 2 and 80 then raise exception ''bad_name'' using errcode = ''22023''; end if;
  if v_patch ? ''plan'' and');
select pg_temp.patch('public.admin_apply_store(uuid,jsonb)',
  'begin
  update public.merchants set',
  'begin
  perform set_config(''woriki.store_rename'', ''on'', true);
  update public.merchants set
    name              = case when p ? ''name'' then trim(p ->> ''name'') else name end,');
select pg_temp.patch('public.admin_apply_store(uuid,jsonb)',
  '  where id = p_id;
end',
  '  where id = p_id;
  perform set_config(''woriki.store_rename'', '''', true);
end');

-- Erasing a deleted store renames it to "Deleted store", and now also drops its bank details.
select pg_temp.patch('public.erase_store(uuid)',
  '  update public.merchants set
    name = ''Deleted store'',',
  '  perform set_config(''woriki.store_rename'', ''on'', true);
  perform set_config(''woriki.pay_review'', ''on'', true);
  update public.merchants set
    pay_note = null, pay_note_pending = null, pay_note_pending_at = null, pay_note_check = null, pay_note_pending_check = null,
    name = ''Deleted store'',');
select pg_temp.patch('public.erase_store(uuid)',
  '   where id = p_merchant;
  insert into public.storage_purges',
  '   where id = p_merchant;
  perform set_config(''woriki.store_rename'', '''', true);
  perform set_config(''woriki.pay_review'', '''', true);
  insert into public.storage_purges');
