-- public.platform_pause_space(p_space uuid, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql
--   20270222270000_close_group.sql

CREATE OR REPLACE FUNCTION public.platform_pause_space(p_space uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces := private.platform_space(p_space, p_reason);
begin
  if s.status <> 'active' then raise exception 'not_open' using errcode = 'P0001'; end if;
  perform private.platform_did(p_space, 'platform.paused', p_reason, 'Your group is paused',
    s.name || ' is paused by WMT: ' || btrim(p_reason) || '. Nothing is missed or charged while it’s paused.');
  perform private.park_space(p_space);
  return public.platform_spaces();
end;
$function$;
