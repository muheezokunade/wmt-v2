-- public.my_belt(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270110090000_belts.sql

CREATE OR REPLACE FUNCTION public.my_belt(p_space uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when private.is_member(p_space) then jsonb_build_object(
    'belt', coalesce((select belt from public.member_belts
                       where space_id = p_space and user_id = private.current_user_id() order by rank desc limit 1), 'white'),
    'unseen', (select jsonb_build_object('belt', belt, 'reached_at', reached_at) from public.member_belts
                where space_id = p_space and user_id = private.current_user_id() and seen_at is null and rank > 0
                order by rank desc limit 1)) end
$function$;
