-- public.missed_days_for_admin(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222060000_undo_missed_day.sql
--   20270222555007_reads_through_functions_undo_counts.sql
--   20270222660000_why_missed.sql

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
              where u.space_id = p_space and u.undone_at > private.rules_now() - interval '31 days'));
end;
$function$;
