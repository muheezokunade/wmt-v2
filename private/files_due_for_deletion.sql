-- private.files_due_for_deletion(p_limit integer)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261203090000_file_retention.sql

CREATE OR REPLACE FUNCTION private.files_due_for_deletion(p_limit integer DEFAULT 500)
 RETURNS TABLE(id uuid, space_id uuid, r2_key text, kind text, retention_until timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select f.id, f.space_id, f.r2_key, f.kind, f.retention_until
    from public.files f
   where f.retention_until is not null
     and f.retention_until <= now()
     and not (f.starred and f.kind <> 'donation_proof')   -- starred voice notes are kept
   order by f.retention_until
   limit greatest(1, least(p_limit, 5000))
$function$;
