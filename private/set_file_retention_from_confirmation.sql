-- private.set_file_retention_from_confirmation(p_file_id uuid, p_confirmed_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261203090000_file_retention.sql

CREATE OR REPLACE FUNCTION private.set_file_retention_from_confirmation(p_file_id uuid, p_confirmed_at timestamp with time zone DEFAULT now())
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  update public.files
     set retention_until = p_confirmed_at + interval '90 days'
   where id = p_file_id and kind = 'donation_proof'
$function$;
