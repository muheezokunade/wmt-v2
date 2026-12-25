-- private.require_owner(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION private.require_owner(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space, '{owner}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$function$;
