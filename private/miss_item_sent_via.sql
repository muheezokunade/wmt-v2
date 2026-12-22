-- private.miss_item_sent_via()
-- Can run it: only other database functions
-- Trigger: miss_items_sent_via on miss_items
-- Migrations that create or patch it:
--   20270221450000_d05c_whatsapp.sql

CREATE OR REPLACE FUNCTION private.miss_item_sent_via()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  new.submitted_via := case when new.submitted_at is null then null else coalesce(new.submitted_via, 'app') end;
  return new;
end;
$function$;
