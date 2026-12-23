-- private.deactivation_only_by_function()
-- Can run it: only other database functions
-- Trigger: a_deactivation_only_by_function on memberships
-- Migrations that create or patch it:
--   20270222166000_deactivate_member.sql

CREATE OR REPLACE FUNCTION private.deactivation_only_by_function()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.status is distinct from new.status and 'deactivated' in (old.status, new.status) and current_user in ('authenticated', 'anon') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return new;
end;
$function$;
