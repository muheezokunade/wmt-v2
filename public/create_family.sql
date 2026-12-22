-- public.create_family(p_space uuid, p_name text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql

CREATE OR REPLACE FUNCTION public.create_family(p_space uuid, p_name text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
begin
  perform private.require_admin(p_space);
  insert into public.buddy_families (space_id, name) values (p_space, btrim(p_name)) returning id into v_id;
  perform private.family_audit(p_space, 'family.create', v_id, jsonb_build_object('name', btrim(p_name)));
  return v_id;
end;
$function$;
