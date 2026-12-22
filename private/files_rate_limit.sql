-- private.files_rate_limit()
-- Can run it: only other database functions
-- Trigger: files_rate_limit on files
-- Migrations that create or patch it:
--   20270221112000_f11_rate_limits.sql

CREATE OR REPLACE FUNCTION private.files_rate_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.rate_limit_rows('file_upload_member',
    (select count(*) from public.files f
      where f.owner_id = new.owner_id and f.created_at > now() - private.rate_limit_period('file_upload_member')));
  return new;
end $function$;
