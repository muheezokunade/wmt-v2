-- public.my_focus_night(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222997596_focus_night.sql

CREATE OR REPLACE FUNCTION public.my_focus_night(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_day date;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if not private.focus_night_open(u) then return null; end if;
  v_day := private.member_date(p_space, u);
  return jsonb_build_object(
    'day', v_day,
    'friday', extract(isodow from v_day) = 5,
    'night', coalesce((select jsonb_agg(private.focus_reading(r, u, v_day) order by r.position)
                         from public.quran_readings r
                        where r.space_id = p_space and r.owner_id = u and r.kind = 'night' and r.ended_at is null), '[]'::jsonb),
    'kahf', (select private.focus_reading(r, u, v_day) from public.quran_readings r
              where r.space_id = p_space and r.owner_id = u and r.kind = 'kahf' and r.ended_at is null limit 1),
    'night_action', (select r.action_series from public.quran_readings r
                      where r.space_id = p_space and r.owner_id = u and r.kind = 'night' and r.ended_at is null limit 1),
    'kahf_action', (select r.action_series from public.quran_readings r
                     where r.space_id = p_space and r.owner_id = u and r.kind = 'kahf' and r.ended_at is null limit 1),
    -- Each linked action by its name ("Ticked on Today: Night recitation"), and her own actions to choose from.
    'night_action_title', (select t.title from public.quran_readings r join public.tasks t on t.series_id = r.action_series and t.owner_id = u
                            where r.space_id = p_space and r.owner_id = u and r.kind = 'night' and r.ended_at is null
                            order by t.effective_from desc limit 1),
    'kahf_action_title', (select t.title from public.quran_readings r join public.tasks t on t.series_id = r.action_series and t.owner_id = u
                           where r.space_id = p_space and r.owner_id = u and r.kind = 'kahf' and r.ended_at is null
                           order by t.effective_from desc limit 1),
    -- Whether each linked action is ticked today, so the finish page says "Ticked on Today" only when it is.
    'night_ticked', exists (select 1 from public.quran_readings r join private.tasks_on(p_space, u, v_day) t on t.series_id = r.action_series
                             join public.task_days d on d.task_id = t.id and d.day = v_day and d.done
                            where r.space_id = p_space and r.owner_id = u and r.kind = 'night' and r.ended_at is null),
    'kahf_ticked', exists (select 1 from public.quran_readings r join private.tasks_on(p_space, u, v_day) t on t.series_id = r.action_series
                            join public.task_days d on d.task_id = t.id and d.day = v_day and d.done
                           where r.space_id = p_space and r.owner_id = u and r.kind = 'kahf' and r.ended_at is null),
    -- c538 1: every action of hers that hasn't ended, whatever today's weekday (a Friday-only one on a Thursday, one that
    -- starts tomorrow, one set aside today), and always the ones already linked, so Save never drops a link unasked.
    'actions', coalesce((select jsonb_agg(jsonb_build_object('series', x.series_id, 'title', x.title) order by x.title)
                           from (select distinct on (t.series_id) t.series_id, t.title, t.effective_to from public.tasks t
                                  where t.space_id = p_space and t.owner_id = u and t.builtin is null and t.series_id is not null
                                  order by t.series_id, t.effective_from desc) x
                          where coalesce(x.effective_to, 'infinity') >= v_day
                             or x.series_id in (select r.action_series from public.quran_readings r
                                                 where r.space_id = p_space and r.owner_id = u and r.ended_at is null)), '[]'::jsonb),
    -- c538 2: when today closes (the group's own lock, on her clock), whether it has, and whether something overdue waits,
    -- so the setup and the finish page can say why an action wasn't ticked.
    'closes_at', to_char(private.lock_at(p_space, u, v_day) at time zone private.member_time_zone(p_space, u), 'HH24:MI'),
    'closed', private.rules_now() >= private.lock_at(p_space, u, v_day),
    'overdue', exists (select 1 from private.overdue_items(p_space, u, private.rules_now())));
end $function$;
