-- public.feature_enabled(p_key text, p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221128000_f13_feature_flags.sql
--   20270221197000_f19_r5_platform_pause.sql
--   20270221610000_aud2_08_missing_switch_off.sql

CREATE OR REPLACE FUNCTION public.feature_enabled(p_key text, p_space uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case
    when not exists (select 1 from public.platform_flags p where p.key = p_key and p.enabled) then false
    else coalesce(
      (select f.enabled from public.feature_flags f where f.key = p_key and f.space_id = p_space),
      true)
  end
$function$;
