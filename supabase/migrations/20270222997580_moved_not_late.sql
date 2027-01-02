-- MOVED-NOT-LATE (Reviewer, #830 29 Dec 16:38), to go live with LATE-FAST (20270222997570): the Missed days page's "Ticks
-- that arrived late" listed every day a moved member had before their move. The move copied their old check-ins as ticks
-- and left synced_at at its default, the moment of the move, so each copied tick looked as if it was made before its day's
-- lock and arrived after it: thousands of untrue lines, for 90 days after the move.
--
-- 1. A tick that came over with the move isn't late. The rule: it is one of the move's copies, which have the move's own
--    mutation id for one of the member's old check-ins, migration.stable_uuid('checkin:' || id) (migration.run_steps
--    writes it, and move_owner_existing_account tells copies apart the same way). Found in two steps, both exact:
--    a. migration.run_steps writes the member's 'users' row in migration.id_map and their copies in one transaction, and
--       writes nothing else to task_days there, so a copy from their first run reached us at exactly moved_at;
--    b. a copy from a later run (moved_at stays the first run's) is found by its mutation id, through an index, and only
--       for moved members' ticks that are still late after (a).
--    A tick made in the app has a mutation id the phone makes up and its own arrival time, so it matches neither: a moved
--    member who ticks offline after the move and syncs the next morning still shows. A copy the member later changed in
--    the app is theirs from then on (set_task_done gives it a new mutation id and synced_at), and shows if that change was
--    late. Joined accounts: every 'users' row of the member counts. A member who used the app before the move: their own
--    ticks from then are theirs, and show. A member never moved has no 'users' row, so nothing of theirs is left out. A
--    tick added by hand in a one-off later, with its own mutation id, shows: it did arrive late.
-- 2. The "missed" part works out each member's date once (private.member_date), not for every missed day the space has
--    ever had. Anyone without a membership row keeps it per row, as before. The answer is the same.
--
-- No row changes: task_days.synced_at stays as it is (sync_later reads it). One index is added, on migration.old_checkins. Changed in place, each text checked to appear
-- exactly once. Undo: scripts/oneoff/2027-01-moved-not-late-undo.sql, run before LATE-FAST's undo if both are taken back.

create function pg_temp.mn_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'MOVED-NOT-LATE: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- The move's own ids of the old check-ins, by index: only the ticks still late after the first-run test are looked up.
create index if not exists old_checkins_move_id on migration.old_checkins ((migration.stable_uuid('checkin:' || id)));

-- 2. The missed days: each member's date once.
select pg_temp.mn_patch('public.missed_days_for_admin(uuid)',
$o$               from public.day_results r join public.profiles p on p.id = r.user_id
              where r.space_id = p_space and r.status = 'missed' and r.day >= private.member_date(r.space_id, r.user_id) - 31),
$o$,
$n$               from public.day_results r join public.profiles p on p.id = r.user_id
               -- MOVED-NOT-LATE: each member's own date once, not for every missed day the space has had.
               left join (select m.user_id, private.member_date(p_space, m.user_id) as today
                            from public.memberships m where m.space_id = p_space) md on md.user_id = r.user_id
              where r.space_id = p_space and r.status = 'missed'
                and r.day >= coalesce(md.today, private.member_date(r.space_id, r.user_id)) - 31),
$n$);

-- 1. The late ticks: not the ones that came over with the move.
select pg_temp.mn_patch('public.missed_days_for_admin(uuid)',
$o$               from (select t.owner_id, t.day, count(*)::int as n, min(t.ticked_at) as made_from, max(t.ticked_at) as made_to, max(t.synced_at) as arrived
                       from public.task_days t
                       -- LATE-FAST: private.lock_at's own arithmetic (the 02:00 rule, 23:00 without a settings row), with the
                       -- space's lock time once and each member's time zone once, instead of twice for every tick.
                       cross join (select coalesce((select s.lock_time from public.space_settings s where s.space_id = p_space),
                                                   time '23:00') as lock_time) lt
                       left join (select m.user_id, private.member_time_zone(p_space, m.user_id) as tz
                                    from public.memberships m where m.space_id = p_space) z on z.user_id = t.owner_id
                       cross join lateral (
                         select ((t.day + case when lt.lock_time <= time '02:00' then 1 else 0 end) + lt.lock_time)
                                  at time zone coalesce(z.tz, private.member_time_zone(p_space, t.owner_id)) as lock_at) k
                      -- The 90 days' start once (a one-off subquery), not private.rules_now() for every tick.
                      where t.space_id = p_space and t.synced_at > (select private.rules_now() - interval '90 days')
                        -- A tick (not an untick), made before its day closed, that reached us after (c614).
                        and t.done and t.ticked_at < k.lock_at
                        and t.synced_at > k.lock_at
                      group by t.owner_id, t.day) l
$o$,
$n$               from (select t.owner_id, t.day, count(*)::int as n, min(t.ticked_at) as made_from, max(t.ticked_at) as made_to, max(t.synced_at) as arrived
                       from (select t.owner_id, t.day, t.ticked_at, t.synced_at, t.mutation_id
                               from public.task_days t
                               -- LATE-FAST: private.lock_at's own arithmetic (the 02:00 rule, 23:00 without a settings row), with the
                               -- space's lock time once and each member's time zone once, instead of twice for every tick.
                               cross join (select coalesce((select s.lock_time from public.space_settings s where s.space_id = p_space),
                                                           time '23:00') as lock_time) lt
                               left join (select m.user_id, private.member_time_zone(p_space, m.user_id) as tz
                                            from public.memberships m where m.space_id = p_space) z on z.user_id = t.owner_id
                               cross join lateral (
                                 select ((t.day + case when lt.lock_time <= time '02:00' then 1 else 0 end) + lt.lock_time)
                                          at time zone coalesce(z.tz, private.member_time_zone(p_space, t.owner_id)) as lock_at) k
                              -- The 90 days' start once (a one-off subquery), not private.rules_now() for every tick.
                              where t.space_id = p_space and t.synced_at > (select private.rules_now() - interval '90 days')
                                -- A tick (not an untick), made before its day closed, that reached us after (c614).
                                and t.done and t.ticked_at < k.lock_at
                                and t.synced_at > k.lock_at
                                -- MOVED-NOT-LATE: not a tick that came over with the move. The move writes a member's 'users' row
                                -- in migration.id_map and their copied ticks in one transaction, so a copy from their first run
                                -- reached us at exactly moved_at (nothing else writes task_days in that transaction).
                                and not exists (select 1 from migration.id_map im
                                                 where im.old_table = 'users' and im.new_id = t.owner_id and im.moved_at = t.synced_at)
                              offset 0) t  -- only the late ones go on to the next test
                      -- MOVED-NOT-LATE: a copy from a later run of the move has the move's own mutation id for one of the old
                      -- check-ins (migration.stable_uuid('checkin:' || id)): looked up by index, only for moved members.
                      where t.owner_id <> all (array(select im.new_id from migration.id_map im where im.old_table = 'users'))
                         -- (a scalar lookup, so it is always the index, row by row, never a hash of every old check-in)
                         or (select 1 from migration.old_checkins o where migration.stable_uuid('checkin:' || o.id) = t.mutation_id
                              limit 1) is null
                      group by t.owner_id, t.day) l
$n$);

drop function pg_temp.mn_patch(regprocedure, text, text);
