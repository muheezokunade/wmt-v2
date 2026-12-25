-- private.note_check_ended()
-- Can run it: only other database functions
-- Trigger: miss_items_note_check_ended on miss_items
-- Migrations that create or patch it:
--   20270222600000_ticks_while_checked.sql

CREATE OR REPLACE FUNCTION private.note_check_ended()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into private.note_checks (item_id, sent_at, until_at)
  values (old.id, old.submitted_at, greatest(old.submitted_at, private.rules_now()))
  on conflict (item_id, sent_at) do nothing;
  return null;
end $function$;
