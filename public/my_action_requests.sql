-- public.my_action_requests(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql

CREATE OR REPLACE FUNCTION public.my_action_requests(p_space uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'kind', r.kind, 'task_id', r.task_id, 'series_id', r.series_id, 'goal_id', r.goal_id,
           'before', r.before, 'after', r.after, 'status', r.status, 'reason', r.reason, 'note', r.note,
           'has_photo', r.photo_file_id is not null, 'effective_from', r.effective_from,
           'created_at', r.created_at, 'decided_at', r.decided_at)
           order by r.created_at desc), '[]'::jsonb)
    from public.action_requests r
   where r.space_id = p_space and r.user_id = private.current_user_id() and private.is_member(p_space)
     and (r.status = 'waiting' or r.created_at > now() - interval '90 days')
$function$;
