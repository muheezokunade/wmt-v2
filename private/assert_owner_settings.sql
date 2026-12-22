-- private.assert_owner_settings(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221530000_mt02_owner_settings.sql

CREATE OR REPLACE FUNCTION private.assert_owner_settings(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.feature_enabled('owner_settings', p_space) then perform private.feature_refuse('owner_settings'); end if;
end;
$function$;
