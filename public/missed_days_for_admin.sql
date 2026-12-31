-- public.missed_days_for_admin(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222060000_undo_missed_day.sql
--   20270222555007_reads_through_functions_undo_counts.sql
--   20270222660000_why_missed.sql
--   20270222918000_sync_later_b.sql
--   20270222997570_late_fast.sql
--   20270222997580_moved_not_late.sql
--   20270222997590_admin_form.sql

CREATE OR REPLACE FUNCTION public.missed_days_for_admin(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return jsonb_build_object(
    'missed', (select coalesce(jsonb_agg(jsonb_build_object(
                 'day', r.day,
                 'pct', case when private.compulsory_left(r) then null else r.pct end,   -- PRAYERS-APART
                 'blocked', r.blocked,
                 'must_missed', case when private.compulsory_left(r) then null else r.must_missed end,
                 'reason', case when private.compulsory_left(r) then 'compulsory' else private.missed_reason(r) end,
                 'pardon_open', exists (select 1 from public.pardon_requests q where q.space_id = r.space_id and q.member_id = r.user_id and q.day = r.day and q.status = 'open'),
                 'own', r.user_id = private.current_user_id(),
                 'member', jsonb_build_object('id', r.user_id, 'first_name', p.first_name)) order by r.day desc, p.first_name, r.user_id), '[]'::jsonb)
               from public.day_results r join public.profiles p on p.id = r.user_id
               -- MOVED-NOT-LATE: each member's own date once, not for every missed day the space has had.
               left join (select m.user_id, private.member_date(p_space, m.user_id) as today
                            from public.memberships m where m.space_id = p_space) md on md.user_id = r.user_id
              where r.space_id = p_space and r.status = 'missed'
                and r.day >= coalesce(md.today, private.member_date(r.space_id, r.user_id)) - 31),
    'undone', (with why as (select a.details ->> 'batch' as batch, a.details ->> 'reason' as reason, a.actor_id from public.audit_log a
                             where a.space_id = p_space and a.action = 'missed_day.undone' and a.details ? 'reason' and a.created_at > now() - interval '32 days')
              select coalesce(jsonb_agg(jsonb_build_object('day', u.day, 'reason', w.reason, 'followed', u.followed, 'undone_at', u.undone_at,
                 'by', a.first_name, 'member', jsonb_build_object('id', u.user_id, 'first_name', p.first_name)) order by u.undone_at desc, u.followed, u.day), '[]'::jsonb)
               from public.missed_day_undos u join public.profiles p on p.id = u.user_id left join why w on w.batch = u.batch::text left join public.profiles a on a.id = w.actor_id
              where u.space_id = p_space and u.undone_at > private.rules_now() - interval '31 days'),
    -- SYNC-LATER part B: ticks that reached us after their day's lock, by member and day, for 90 days.
    'late', (select coalesce(jsonb_agg(jsonb_build_object('day', l.day, 'ticks', l.n, 'made_from', l.made_from, 'made_to', l.made_to,
                 'arrived', l.arrived,
                 -- Only what the page shows (Reviewer, c614): the day counts, it's still missed, or nothing.
                 'status', case when r.status in ('met', 'perfect') then 'counts' when r.status = 'missed' then 'missed' end, 'member', jsonb_build_object('id', l.owner_id, 'first_name', p.first_name))
                 order by l.arrived desc, p.first_name), '[]'::jsonb)
               from (select t.owner_id, t.day, count(*)::int as n, min(t.ticked_at) as made_from, max(t.ticked_at) as made_to, max(t.synced_at) as arrived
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
               join public.profiles p on p.id = l.owner_id
               left join public.day_results r on r.space_id = p_space and r.user_id = l.owner_id and r.day = l.day));
end;
$function$;
