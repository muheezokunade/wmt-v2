-- private.sign_in_codes_24h()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222400000_sign_in_emails.sql

CREATE OR REPLACE FUNCTION private.sign_in_codes_24h()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- Supabase Auth writes confirmation_sent_at for a new person's code and recovery_sent_at for a returning one's.
  return (select count(*) from auth.users u
           where greatest(u.confirmation_sent_at, u.recovery_sent_at) > now() - interval '24 hours')::integer;
end $function$;
