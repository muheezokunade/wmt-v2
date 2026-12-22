-- public.my_quran_reader(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270202110000_quran_reader.sql

CREATE OR REPLACE FUNCTION public.my_quran_reader(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_progress jsonb := public.my_quran_progress(p_space);
  v_day date := (public.my_day(p_space)->>'day')::date;
begin
  return jsonb_build_object(
    'preferences', (select p.reader_preferences from public.quran_profiles p where p.space_id = p_space and p.user_id = u),
    'progress', v_progress,
    'action', (select p.reader_action_series from public.quran_profiles p where p.space_id = p_space and p.user_id = u),
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.series_id, 'title', t.title) order by t.title)
      from private.tasks_on(p_space, u, v_day) t join public.goals g on g.id = t.goal_id
      where g.pillar = 'faith'
    ), '[]'::jsonb)
  );
end $function$;
