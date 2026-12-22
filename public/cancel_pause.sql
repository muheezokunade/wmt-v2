-- public.cancel_pause(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION public.cancel_pause(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  update public.pauses set cancelled_at = now()
   where space_id = p_space and user_id = v_user and cancelled_at is null and start_day > private.member_date(p_space, v_user);
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
end;
$function$;
