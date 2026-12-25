-- public.admin_waiting(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222790000_admin_waiting.sql

CREATE OR REPLACE FUNCTION public.admin_waiting(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return private.admin_waiting(p_space, private.current_user_id());
end;
$function$;
