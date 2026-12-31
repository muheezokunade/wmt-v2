-- public.admin_event_feedback(p_event text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222997565_event_feedback.sql

CREATE OR REPLACE FUNCTION public.admin_event_feedback(p_event text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid := (select e.space_id from public.events e where e.key = p_event);
begin
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'event', p_event,
      'count', count(*),
      'not_there', count(*) filter (where not f.was_there),
      'ratings', jsonb_build_object('1', count(*) filter (where f.rating = 1), '2', count(*) filter (where f.rating = 2),
                                    '3', count(*) filter (where f.rating = 3), '4', count(*) filter (where f.rating = 4)),
      'wmt', jsonb_build_object('in', count(*) filter (where f.wmt = 'in'), 'want', count(*) filter (where f.wmt = 'want'),
                                'not_now', count(*) filter (where f.wmt = 'not_now')),
      'feedback', coalesce(jsonb_agg(jsonb_build_object(
          'first_name', f.first_name, 'email', f.email, 'was_there', f.was_there, 'rating', f.rating, 'takeaway', f.takeaway,
          'better', f.better, 'wmt', f.wmt, 'created_at', f.created_at, 'updated_at', f.updated_at)
        order by f.updated_at desc, f.email) filter (where private.is_owner(v_space)), '[]'::jsonb))
      from public.event_feedback f where f.event_key = p_event);
end
$function$;
