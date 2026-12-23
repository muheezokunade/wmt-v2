-- CLEAR-OWED (Muheez, 22 Dec: "make it easy for me to clear them without them actually tapping"): an admin clears what a
-- member's missed day still asks for, in one go, before anybody has sent anything.
--
-- * What nobody has sent is cancelled; what was sent and waits for an admin is confirmed, so the voice note stays.
--   Items already confirmed or paid with coins stay as they are. The day itself still counts as missed: "Undo a missed
--   day" is for a day that wrongly counted.
-- * Never the admin's own item, as with Confirm: another admin clears that one.
-- * miss_items.cleared_at keeps it cleared: a day that closes again (a free day, a pardon vote, I slept off) asks again
--   for what it cancelled itself, but never for what an admin cleared.
-- * Whoever owed something gets one notice, and each item is audit-logged with who cleared it.

alter table public.miss_items add column cleared_at timestamptz;

do $$
declare
  def text := pg_get_functiondef('private.sync_miss_items(uuid, uuid, date, boolean, uuid)'::regprocedure);
  again text := 'where miss_items.status = ''void'';';
  voucher text := 'and day = p_day and status = ''void'';';
begin
  if (length(def) - length(replace(def, again, ''))) / length(again) <> 3 or (length(def) - length(replace(def, voucher, ''))) / length(voucher) <> 1 then
    raise exception 'CLEAR-OWED: sync_miss_items has changed; update this migration';
  end if;
  def := replace(def, again, 'where miss_items.status = ''void'' and miss_items.cleared_at is null;  -- CLEAR-OWED');
  execute replace(def, voucher, 'and day = p_day and status = ''void'' and cleared_at is null;  -- CLEAR-OWED');
end $$;

create function public.clear_missed_items(p_space uuid, p_member uuid, p_day date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.current_user_id();
  v_item public.miss_items;
  v_people uuid[] := '{}';
  v_cleared integer := 0;
  v_own integer := 0;
begin
  perform private.require_admin(p_space);
  for v_item in
    select * from public.miss_items
     where space_id = p_space and member_id = p_member and day = p_day and status in ('open', 'submitted') order by id for update
  loop
    if v_item.owner_id = v_admin then
      v_own := v_own + 1;
      continue;
    end if;
    if v_item.status = 'open' then
      update public.miss_items set status = 'void', voided_at = now(), cleared_at = now() where id = v_item.id;
    else
      update public.miss_items set status = 'confirmed', confirmed_at = now(), confirmed_by = v_admin, cleared_at = now() where id = v_item.id;
      if v_item.kind = 'donation' and v_item.file_id is not null then
        perform private.set_file_retention_from_confirmation(v_item.file_id, now());
      end if;
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_admin, 'miss_item.cleared', 'miss_items', v_item.id,
            jsonb_build_object('kind', v_item.kind, 'member', p_member, 'day', p_day, 'was', v_item.status));
    v_cleared := v_cleared + 1;
    if not v_item.owner_id = any (v_people) then v_people := v_people || v_item.owner_id; end if;
  end loop;
  if v_cleared = 0 then
    raise exception '%', case when v_own > 0 then 'own_item' else 'nothing_owed' end using errcode = 'P0001';
  end if;

  perform private.queue_notification(p_space, x, 'system', 'Cleared by an admin',
            'You no longer owe anything for the missed day on ' || to_char(p_day, 'Dy FMDD Mon') || '.',
            '/today', 'miss-cleared:' || p_member || ':' || p_day || ':' || x, true)
     from unnest(v_people) x;
  return jsonb_build_object('cleared', v_cleared, 'kept_own', v_own);
end;
$$;
revoke execute on function public.clear_missed_items(uuid, uuid, date) from public, anon;
grant execute on function public.clear_missed_items(uuid, uuid, date) to authenticated;
