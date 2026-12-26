-- public.my_first_day(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222890000_first_day.sql

CREATE OR REPLACE FUNCTION public.my_first_day(p_space uuid)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return private.first_counted_day(p_space, v_user);
end;
$function$;
