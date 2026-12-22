-- private.platform_space(p_space uuid, p_reason text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION private.platform_space(p_space uuid, p_reason text)
 RETURNS spaces
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.spaces;
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not public.feature_enabled('platform_console') then perform private.feature_refuse('platform_console'); end if;
  if char_length(btrim(coalesce(p_reason, ''))) not between 3 and 300 then raise exception 'reason_needed' using errcode = '22023'; end if;
  select * into s from public.spaces where id = p_space for update;
  if s.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if s.slug = 'wmt' then raise exception 'not_wmt' using errcode = '22023'; end if;
  return s;
end;
$function$;
