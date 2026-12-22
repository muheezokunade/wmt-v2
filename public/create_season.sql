-- public.create_season(p_space uuid, p_title text, p_rule text, p_starts date, p_ends date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270203091000_seasons.sql

CREATE OR REPLACE FUNCTION public.create_season(p_space uuid, p_title text, p_rule text, p_starts date, p_ends date)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.seasons (space_id, title, rule, starts_on, ends_on, created_by)
  values (p_space, btrim(p_title), nullif(btrim(p_rule), ''), p_starts, p_ends, private.current_user_id())
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'season.created', 'seasons', v_id, jsonb_build_object('title', p_title, 'starts_on', p_starts, 'ends_on', p_ends));
  return v_id;
end;
$function$;
