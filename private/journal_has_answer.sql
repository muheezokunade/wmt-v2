-- private.journal_has_answer(e journal_entries)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222050000_close_day_xp.sql

CREATE OR REPLACE FUNCTION private.journal_has_answer(e journal_entries)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select e.mood is not null
      or nullif(btrim(e.gratitude), '') is not null
      or nullif(btrim(e.reflection), '') is not null
      or e.voice_file_id is not null
      or coalesce(cardinality(e.image_file_ids), 0) > 0
$function$;
