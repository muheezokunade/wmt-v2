-- private.focus_reading(r quran_readings, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997596_focus_night.sql

CREATE OR REPLACE FUNCTION private.focus_reading(r quran_readings, p_user uuid, p_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', r.id, 'kind', r.kind, 'from', r.from_ayah, 'to', r.to_ayah,
    'upto', m.upto_ayah, 'read_at', m.read_at, 'marked_at', m.updated_at,
    'pages', (select count(distinct a.page) from private.quran_ayahs a where a.n between r.from_ayah and r.to_ayah))
    from (select 1) one
    left join public.quran_reading_marks m on m.reading_id = r.id and m.user_id = p_user and m.day = p_day
$function$;
