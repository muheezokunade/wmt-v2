-- public.discard_uploaded_file(p_id uuid)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221455000_aud02_files_by_worker.sql

CREATE OR REPLACE FUNCTION public.discard_uploaded_file(p_id uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  delete from public.files where id = p_id and stored_at is null
$function$;
