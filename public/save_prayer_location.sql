-- public.save_prayer_location(p_lat numeric, p_lng numeric, p_tz text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221710000_salah_loc_prayer_location.sql

CREATE OR REPLACE FUNCTION public.save_prayer_location(p_lat numeric, p_lng numeric, p_tz text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  insert into public.prayer_locations as l (user_id, lat, lng, label, tz)
  values (v_user, round(p_lat, 2), round(p_lng, 2), 'Near you', nullif(btrim(p_tz), ''))
  on conflict (user_id) do update set lat = excluded.lat, lng = excluded.lng, label = excluded.label, tz = excluded.tz;
end;
$function$;
