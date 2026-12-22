-- public.save_quran_reader_preferences(p_space uuid, p_mode text, p_script text, p_arabic_size integer, p_translation_size integer, p_show_translation boolean, p_reciter integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270202110000_quran_reader.sql
--   20270221092000_reader_translation_view.sql

CREATE OR REPLACE FUNCTION public.save_quran_reader_preferences(p_space uuid, p_mode text, p_script text, p_arabic_size integer, p_translation_size integer, p_show_translation boolean, p_reciter integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_mode is null or p_mode not in ('mushaf', 'verse', 'translation') or p_script is null or p_script not in ('qpc', 'uthmani', 'indopak')
     or p_arabic_size is null or p_arabic_size not between 1 and 5
     or p_translation_size is null or p_translation_size not between 1 and 5
     or p_show_translation is null or (p_reciter is not null and p_reciter not between 1 and 999)
  then raise exception 'invalid_reader_preferences' using errcode = '22023'; end if;

  insert into public.quran_profiles (space_id, user_id, reader_preferences)
  values (p_space, u, jsonb_build_object('mode', p_mode, 'script', p_script, 'arabic_size', p_arabic_size,
    'translation_size', p_translation_size, 'show_translation', p_show_translation, 'reciter', p_reciter))
  on conflict (space_id, user_id) do update set reader_preferences = excluded.reader_preferences;
end $function$;
