-- private.salah_for_member()
-- Can run it: only other database functions
-- Trigger: memberships_built_in_salah on memberships
-- Migrations that create or patch it:
--   20261221090000_built_in_salah.sql

CREATE OR REPLACE FUNCTION private.salah_for_member()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'active' then perform private.ensure_built_in_salah(new.space_id, new.user_id); end if;
  return new;
end;
$function$;
