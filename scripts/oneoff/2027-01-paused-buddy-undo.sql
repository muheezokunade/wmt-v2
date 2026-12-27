-- Undo PAUSED-BY-ACTIONS (20270222998100), by itself: sync_miss_items and overdue_items as before, and the helper gone.
-- Run with psql -v ON_ERROR_STOP=1 -1 -f. Afterwards remove the migration's row from supabase_migrations.schema_migrations.
do $$
declare
  f regprocedure;
  v_old text;
  v_new text;
begin
  f := 'private.sync_miss_items(uuid, uuid, date, boolean, uuid)'::regprocedure;
  v_old := pg_get_functiondef(f);
  v_new := replace(v_old,
    E'     -- DEC-24 and PAUSED-BY-ACTIONS (998100): paused the morning it''s due, by an admin''s pause or every action of theirs.\n' ||
    E'     and not private.paused_whole_day(p_space, p_buddy, p_day + 1) then',
    E'     and not exists (select 1 from public.pauses where space_id = p_space and user_id = p_buddy   -- DEC-24\n' ||
    E'                      and cancelled_at is null and p_day + 1 between start_day and end_day) then');
  if v_new = v_old then raise exception 'sync_miss_items is not as 998100 left it'; end if;
  execute v_new;

  f := 'private.overdue_items(uuid, uuid, timestamp with time zone)'::regprocedure;
  v_old := pg_get_functiondef(f);
  v_new := replace(v_old,
    E'     -- PAUSED-BY-ACTIONS (998100): a buddy note due on a day its owner was paused all day never blocks.\n' ||
    E'     and not (i.kind = ''buddy_note'' and private.paused_whole_day(i.space_id, i.owner_id, i.day + 1))\n', '');
  if v_new = v_old then raise exception 'overdue_items is not as 998100 left it'; end if;
  execute v_new;
end;
$$;
drop function private.paused_whole_day(uuid, uuid, date);
