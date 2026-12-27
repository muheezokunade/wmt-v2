-- public.missed_days_for_admin(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222060000_undo_missed_day.sql
--   20270222555007_reads_through_functions_undo_counts.sql
--   20270222660000_why_missed.sql
--   20270222918000_sync_later_b.sql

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
                 'day', r.day, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed, 'reason', private.missed_reason(r),
                 'pardon_open', exists (select 1 from public.pardon_requests q where q.space_id = r.space_id and q.member_id = r.user_id and q.day = r.day and q.status = 'open'),
                 'own', r.user_id = private.current_user_id(),
                 'member', jsonb_build_object('id', r.user_id, 'first_name', p.first_name)) order by r.day desc, p.first_name, r.user_id), '[]'::jsonb)
               from public.day_results r join public.profiles p on p.id = r.user_id
              where r.space_id = p_space and r.status = 'missed' and r.day >= private.member_date(r.space_id, r.user_id) - 31),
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
                       from public.task_days t
                      where t.space_id = p_space and t.synced_at > private.rules_now() - interval '90 days'
                        -- A tick (not an untick), made before its day closed, that reached us after (c614).
                        and t.done and t.ticked_at < private.lock_at(t.space_id, t.owner_id, t.day)
                        and t.synced_at > private.lock_at(t.space_id, t.owner_id, t.day)
                      group by t.owner_id, t.day) l
               join public.profiles p on p.id = l.owner_id
               left join public.day_results r on r.space_id = p_space and r.user_id = l.owner_id and r.day = l.day));
end;
$function$;
