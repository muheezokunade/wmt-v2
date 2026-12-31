-- Undo MOVED-NOT-LATE (supabase/migrations/20270222997580_moved_not_late.sql): the Missed days page lists the move's copies as
-- late again, and works out member_date per missed day again. Its two changes are taken back in place, newest first, and its index on migration.old_checkins dropped; each
-- text checked to appear exactly once; run a second time it stops ("has changed (found 0 times)") and changes nothing.
-- Afterwards the function is byte for byte as LATE-FAST (20270222997570) left it. If both are taken back, run this one
-- first, then scripts/oneoff/2027-01-late-fast-undo.sql. Run as postgres:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-moved-not-late-undo.sql

create function pg_temp.mn_unpatch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'MOVED-NOT-LATE undo: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

select pg_temp.mn_unpatch('public.missed_days_for_admin(uuid)',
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
$n$,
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
$o$);
select pg_temp.mn_unpatch('public.missed_days_for_admin(uuid)',
$n$               from public.day_results r join public.profiles p on p.id = r.user_id
               -- MOVED-NOT-LATE: each member's own date once, not for every missed day the space has had.
               left join (select m.user_id, private.member_date(p_space, m.user_id) as today
                            from public.memberships m where m.space_id = p_space) md on md.user_id = r.user_id
              where r.space_id = p_space and r.status = 'missed'
                and r.day >= coalesce(md.today, private.member_date(r.space_id, r.user_id)) - 31),
$n$,
$o$               from public.day_results r join public.profiles p on p.id = r.user_id
              where r.space_id = p_space and r.status = 'missed' and r.day >= private.member_date(r.space_id, r.user_id) - 31),
$o$);

drop index if exists migration.old_checkins_move_id;

drop function pg_temp.mn_unpatch(regprocedure, text, text);
