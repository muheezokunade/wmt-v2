-- private.bonus_on(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270128094000_jumuah_taraweeh.sql
--   20270222167000_rules_first.sql
--   20270222890000_first_day.sql

CREATE OR REPLACE FUNCTION private.bonus_on(p_space uuid, p_user uuid, p_day date)
 RETURNS SETOF tasks
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.*
    from public.tasks t
   where t.space_id = p_space and t.owner_id = p_user and t.builtin = 'taraweeh'
     and coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
     and private.taraweeh_night(p_day)
     and (select private.shows_on(p_space, p_user, p_day))   -- RULES-FIRST
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
$function$;
