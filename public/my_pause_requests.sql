-- public.my_pause_requests(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION public.my_pause_requests(p_space uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', r.id, 'start_day', r.start_day, 'end_day', r.end_day, 'effective_from', r.effective_from,
           'all_actions', r.all_actions, 'status', r.status, 'reason', r.reason, 'note', r.note,
           'has_photo', r.photo_file_id is not null, 'created_at', r.created_at, 'decided_at', r.decided_at,
           'by_admin', r.created_by is distinct from r.user_id,
           'actions', (select coalesce(jsonb_agg(t.title order by t.title), '[]'::jsonb)
                         from public.tasks t where t.id = any (r.task_ids)))
           order by r.created_at desc), '[]'::jsonb)
    from public.pause_requests r
   where r.space_id = p_space and r.user_id = private.current_user_id() and private.is_member(p_space)
     and (r.status in ('waiting', 'approved') and r.end_day >= private.member_date(p_space, r.user_id)
          or r.created_at > now() - interval '90 days')
$function$;
