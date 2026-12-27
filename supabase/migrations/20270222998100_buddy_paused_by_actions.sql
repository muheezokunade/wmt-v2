-- PAUSED-BY-ACTIONS (Reviewer, #830 27 Dec 23:16). DEC-24 asks no buddy note of a buddy who is paused the morning it's due,
-- but it only looked in public.pauses (an admin's full pause). Someone whose every action is paused one by one (as the moved
-- members were) has no row there: they were asked, the note went overdue at 9am, the paused days closed as missed (a blocked
-- day with nothing to tick is missed), and on the day they came back they couldn't tick.
--
-- * private.paused_whole_day: paused all day, by an admin's full pause or because every action of theirs is paused, decided as
--   897000 decides it for the close (private.prayers_paused: then the prayers are paused too and there is nothing to tick).
-- * sync_miss_items: such a buddy isn't asked for a buddy note.
-- * overdue_items: a buddy note due on a day its owner was paused all day never blocks, so a note asked before this fix doesn't
--   block them when they return, and doesn't make their paused days missed. Days already closed don't change.
-- * family_space shows them as paused, and quiet_days doesn't count them as quiet (so no quiet-check XP for a nudge), as for an
--   admin's full pause (Reviewer 23:56). Only pauses: nothing to tick for any other reason, or one thing still to tick, reads
--   exactly as before. No new words: the family page already says "Paused".
-- Undo: scripts/oneoff/2027-01-paused-buddy-undo.sql.

create function private.paused_whole_day(p_space uuid, p_user uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.pauses z
                  where z.space_id = p_space and z.user_id = p_user and z.cancelled_at is null
                    and p_day between z.start_day and z.end_day)
      or private.prayers_paused(p_space, p_user, p_day)
$$;
revoke all on function private.paused_whole_day(uuid, uuid, date) from public, anon, authenticated;

do $$
declare
  f regprocedure;
  v_old text;
  v_new text;
begin
  -- 1. Not asked.
  f := 'private.sync_miss_items(uuid, uuid, date, boolean, uuid)'::regprocedure;
  v_old := pg_get_functiondef(f);
  v_new := replace(v_old,
    E'     and not exists (select 1 from public.pauses where space_id = p_space and user_id = p_buddy   -- DEC-24\n' ||
    E'                      and cancelled_at is null and p_day + 1 between start_day and end_day) then',
    E'     -- DEC-24 and PAUSED-BY-ACTIONS (998100): paused the morning it''s due, by an admin''s pause or every action of theirs.\n' ||
    E'     and not private.paused_whole_day(p_space, p_buddy, p_day + 1) then');
  if v_new = v_old then
    raise exception 'PAUSED-BY-ACTIONS: private.sync_miss_items has changed; update this migration';
  end if;
  execute v_new;

  -- 2. Never blocks.
  f := 'private.overdue_items(uuid, uuid, timestamp with time zone)'::regprocedure;
  v_old := pg_get_functiondef(f);
  v_new := replace(v_old,
    E'  union all\n  select (jsonb_populate_record(null::public.miss_items',
    E'     -- PAUSED-BY-ACTIONS (998100): a buddy note due on a day its owner was paused all day never blocks.\n' ||
    E'     and not (i.kind = ''buddy_note'' and private.paused_whole_day(i.space_id, i.owner_id, i.day + 1))\n' ||
    E'  union all\n  select (jsonb_populate_record(null::public.miss_items');
  if v_new = v_old then
    raise exception 'PAUSED-BY-ACTIONS: private.overdue_items has changed; update this migration';
  end if;
  execute v_new;

  -- 3. The family sees them as paused (family_space's paused flag), not as quiet (quiet_days: no quiet-check XP).
  f := 'public.family_space(uuid)'::regprocedure;
  v_old := pg_get_functiondef(f);
  v_new := replace(v_old, E'                 \'paused\', exists (select 1 from public.pauses pz\n                                where pz.space_id = p_space and pz.user_id = fm.user_id and pz.cancelled_at is null\n                                  and private.member_date(p_space, fm.user_id) between pz.start_day and pz.end_day),', E'                 \'paused\', private.paused_whole_day(p_space, fm.user_id, private.member_date(p_space, fm.user_id)),   -- PAUSED-BY-ACTIONS');
  if v_new = v_old then
    raise exception 'PAUSED-BY-ACTIONS: public.family_space has changed; update this migration';
  end if;
  execute v_new;

  f := 'private.quiet_days(uuid, uuid)'::regprocedure;
  v_old := pg_get_functiondef(f);
  v_new := replace(v_old, E'      or exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = p_user and pz.cancelled_at is null\n                   and private.member_date(p_space, p_user) - 1 <= pz.end_day and pz.start_day <= private.member_date(p_space, p_user))', E'      or private.paused_whole_day(p_space, p_user, private.member_date(p_space, p_user) - 1)   -- PAUSED-BY-ACTIONS\n      or private.paused_whole_day(p_space, p_user, private.member_date(p_space, p_user))');
  if v_new = v_old then
    raise exception 'PAUSED-BY-ACTIONS: private.quiet_days has changed; update this migration';
  end if;
  execute v_new;
end;
$$;
