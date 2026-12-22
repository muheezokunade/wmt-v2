-- public.log_quran_pages(p_space uuid, p_pages integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql
--   20270202110000_quran_reader.sql

CREATE OR REPLACE FUNCTION public.log_quran_pages(p_space uuid, p_pages integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  insert into public.quran_reading_days (space_id, user_id, day, pages)
  values (p_space, u, private.quran_day(p_space, u), p_pages)
  on conflict (space_id, user_id, day) do update set pages = excluded.pages;
end $function$;
