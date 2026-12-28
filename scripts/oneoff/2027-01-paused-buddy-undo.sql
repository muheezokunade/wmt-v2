-- Undo PAUSED-BY-ACTIONS (20270222998100), by itself: sync_miss_items, overdue_items, family_space and quiet_days as
-- before, and the helper gone. With #987 (997500) live first, run this before undoing 997500.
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
  f := 'public.family_space(uuid)'::regprocedure;
  v_old := pg_get_functiondef(f);
  v_new := replace(v_old, E'                 \'paused\', private.paused_whole_day(p_space, fm.user_id, private.member_date(p_space, fm.user_id)),   -- PAUSED-BY-ACTIONS', E'                 \'paused\', exists (select 1 from public.pauses pz\n                                where pz.space_id = p_space and pz.user_id = fm.user_id and pz.cancelled_at is null\n                                  and private.member_date(p_space, fm.user_id) between pz.start_day and pz.end_day),');
  if v_new = v_old then raise exception 'family_space is not as 998100 left it'; end if;
  execute v_new;

  f := 'private.quiet_days(uuid, uuid)'::regprocedure;
  v_old := pg_get_functiondef(f);
  v_new := replace(v_old, E'      or private.paused_whole_day(p_space, p_user, private.member_date(p_space, p_user) - 1)   -- PAUSED-BY-ACTIONS\n      or private.paused_whole_day(p_space, p_user, private.member_date(p_space, p_user))', E'      or exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = p_user and pz.cancelled_at is null\n                   and private.member_date(p_space, p_user) - 1 <= pz.end_day and pz.start_day <= private.member_date(p_space, p_user))');
  if v_new = v_old then raise exception 'quiet_days is not as 998100 left it'; end if;
  execute v_new;
end;
$$;
drop function private.paused_whole_day(uuid, uuid, date);
