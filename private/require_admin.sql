-- private.require_admin(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql

CREATE OR REPLACE FUNCTION private.require_admin(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$function$;
