-- public.my_leave(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION public.my_leave(p_space uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'this_month', private.leave_left(p_space, private.current_user_id(), date_trunc('month', private.member_date(p_space, private.current_user_id()))::date),
    'next_month', private.leave_left(p_space, private.current_user_id(), (date_trunc('month', private.member_date(p_space, private.current_user_id())) + interval '1 month')::date))
  where private.is_member(p_space)
$function$;
