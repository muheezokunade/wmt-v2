-- private.journal_xp()
-- Can run it: only other database functions
-- Trigger: journal_entries_xp on journal_entries
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.journal_xp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.award_xp(new.space_id, new.user_id, 'close_day', 'close:' || new.day, new.day);
  return null;
end;
$function$;
