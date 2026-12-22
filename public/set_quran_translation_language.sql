-- public.set_quran_translation_language(p_space uuid, p_language text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270220091000_quran_ayahs.sql

CREATE OR REPLACE FUNCTION public.set_quran_translation_language(p_space uuid, p_language text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_language is null or p_language not in ('en', 'yo', 'ha', 'ar') then
    raise exception 'invalid_quran_language' using errcode = '22023';
  end if;
  insert into public.quran_profiles (space_id, user_id, translation_language) values (p_space, u, p_language)
  on conflict (space_id, user_id) do update set translation_language = excluded.translation_language;
end $function$;
