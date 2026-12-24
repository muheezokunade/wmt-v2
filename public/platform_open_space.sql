-- public.platform_open_space(p_space uuid, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql
--   20270222255000_free_days.sql
--   20270222270000_close_group.sql

CREATE OR REPLACE FUNCTION public.platform_open_space(p_space uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces := private.platform_space(p_space, p_reason);
  v_open jsonb;
begin
  if s.status <> 'suspended' then raise exception 'not_paused' using errcode = 'P0001'; end if;
  v_open := private.unpark_space(p_space);
  perform private.platform_did(p_space, 'platform.opened', p_reason, 'Your group is open again',
    s.name || ' is open again. The days it was paused don’t count for anyone, and every open deadline has moved on by the same time.', v_open);
  return public.platform_spaces();
end;
$function$;
