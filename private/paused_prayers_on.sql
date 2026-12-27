-- private.paused_prayers_on(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222897000_pause_prayers.sql

CREATE OR REPLACE FUNCTION private.paused_prayers_on(p_space uuid, p_user uuid, p_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id,
           'title', case when t.builtin = 'dhuhr' and extract(isodow from p_day) = 5 then 'Jumu''ah or Dhuhr' else t.title end,
           'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'), 'must', t.must, 'goal_id', null,
           'pillar', 'faith', 'builtin', t.builtin, 'why', 'paused')
           order by array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin)), '[]'::jsonb)
    from public.tasks t
   where private.prayers_paused(p_space, p_user, p_day)
     and t.space_id = p_space and t.owner_id = p_user and t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')
     and coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and (select private.shows_on(p_space, p_user, p_day))
$function$;
