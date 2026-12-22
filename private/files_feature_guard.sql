-- private.files_feature_guard()
-- Can run it: only other database functions
-- Trigger: files_feature_guard on files
-- Migrations that create or patch it:
--   20270221128000_f13_feature_flags.sql

CREATE OR REPLACE FUNCTION private.files_feature_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.feature_enabled('file_uploads', new.space_id) then
    perform private.feature_refuse('file_uploads');
  end if;
  return new;
end $function$;
