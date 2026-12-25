-- public.action_requests_for_admin(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.action_requests_for_admin(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', r.id, 'kind', r.kind, 'status', r.status, 'before', r.before, 'after', r.after,
             'reason', r.reason, 'note', r.note, 'photo_file_id', case when private.sees_request_photo(p_space) then r.photo_file_id end, /* OWNER-ONLY */ 'effective_from', r.effective_from,
             'created_at', r.created_at, 'decided_at', r.decided_at,
             'goal', (select g.title from public.goals g where g.id = r.goal_id),
             'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'gender', pr.gender, 'time_zone', pr.time_zone),
             'family', (select bf.name from public.buddy_family_members fm
                          join public.buddy_families bf on bf.id = fm.family_id
                         where fm.space_id = r.space_id and fm.user_id = r.user_id and fm.left_on is null
                         order by fm.joined_on desc limit 1),
             'history', private.request_history(r.space_id, r.user_id, r.id))
             order by (r.status = 'waiting') desc, r.created_at), '[]'::jsonb)
      from public.action_requests r
      join public.profiles pr on pr.id = r.user_id
     where r.space_id = p_space
       and (r.status = 'waiting' or coalesce(r.decided_at, r.created_at) > now() - interval '30 days')
  );
end;
$function$;
