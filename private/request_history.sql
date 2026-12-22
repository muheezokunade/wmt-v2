-- private.request_history(p_space uuid, p_user uuid, p_except uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql

CREATE OR REPLACE FUNCTION private.request_history(p_space uuid, p_user uuid, p_except uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'pause_requests', (select count(*) from public.pause_requests o
                        where o.space_id = p_space and o.user_id = p_user and o.created_at > now() - interval '90 days'),
    'change_requests', (select count(*) from public.action_requests o
                         where o.space_id = p_space and o.user_id = p_user and o.id <> p_except
                           and o.created_at > now() - interval '90 days'),
    'pauses', (select coalesce(jsonb_agg(jsonb_build_object('start_day', p.start_day, 'end_day', p.end_day)
                                         order by p.start_day desc), '[]'::jsonb)
                 from public.pauses p
                where p.space_id = p_space and p.user_id = p_user and p.cancelled_at is null and p.end_day >= current_date - 90),
    'leave_days', (select count(*) from public.leave_days l
                    where l.space_id = p_space and l.user_id = p_user and l.status = 'booked' and l.day >= current_date - 90),
    'pardons', (select count(*) from public.pardon_requests pq
                 where pq.space_id = p_space and pq.member_id = p_user and pq.status = 'granted' and pq.day >= current_date - 90),
    'missed_days', (select count(*) from public.day_results d
                     where d.space_id = p_space and d.user_id = p_user and d.status = 'missed' and d.day >= current_date - 90))
$function$;
