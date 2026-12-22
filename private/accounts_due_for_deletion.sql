-- private.accounts_due_for_deletion(p_limit integer)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261208090000_you_account.sql

CREATE OR REPLACE FUNCTION private.accounts_due_for_deletion(p_limit integer DEFAULT 50)
 RETURNS TABLE(user_id uuid, requested_at timestamp with time zone)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select id, deletion_requested_at from public.profiles
   where deletion_requested_at is not null
   order by deletion_requested_at
   limit greatest(1, least(p_limit, 500))
$function$;
