-- public.clear_prayer_location()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221710000_salah_loc_prayer_location.sql

CREATE OR REPLACE FUNCTION public.clear_prayer_location()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  delete from public.prayer_locations where user_id = v_user;
end;
$function$;
