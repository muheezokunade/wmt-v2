-- public.complete_quran_reading(p_space uuid, p_session uuid, p_day date, p_start integer, p_before integer, p_pages integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270202110000_quran_reader.sql

CREATE OR REPLACE FUNCTION public.complete_quran_reading(p_space uuid, p_session uuid, p_day date, p_start integer, p_before integer, p_pages integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_progress jsonb;
  v_today date;
  v_action uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_session is null or p_day is null or p_start is null or p_before is null or p_pages is null
     or p_pages not between 1 and 604 then raise exception 'invalid_reader_session' using errcode = '22023'; end if;
  -- Serialize finishing a session with other reader sessions and with the manual daily total.
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  if exists (select from public.quran_reading_days
    where space_id = p_space and user_id = u and day = p_day and p_session = any(reader_sessions)) then return; end if;
  v_progress := public.my_quran_progress(p_space);
  if p_day <> (v_progress->>'today')::date or p_start <> (v_progress->>'page')::integer
     or p_before <> (v_progress->>'today_pages')::integer then
    raise exception 'quran_progress_changed' using errcode = '22023';
  end if;
  if p_before + p_pages > 604 then raise exception 'quran_daily_limit' using errcode = '22023'; end if;

  insert into public.quran_reading_days as d (space_id, user_id, day, pages, reader_sessions)
  values (p_space, u, p_day, p_before + p_pages, array[p_session])
  on conflict (space_id, user_id, day) do update
    set pages = excluded.pages, reader_sessions = d.reader_sessions || p_session;

  v_today := (public.my_day(p_space)->>'day')::date;
  select t.id into v_action from public.quran_profiles p
    join private.tasks_on(p_space, u, v_today) t on t.series_id = p.reader_action_series
    join public.goals g on g.id = t.goal_id and g.pillar = 'faith'
    where p.space_id = p_space and p.user_id = u
      and not exists (select from public.task_days d where d.task_id = t.id and d.day = v_today and d.done);
  if v_action is not null
     and private.rules_now() < private.lock_at(p_space, u, v_today)
     and not exists (select from private.overdue_items(p_space, u, private.rules_now())) then
    perform public.set_task_done(v_action, v_today, true, p_session);
  end if;
end $function$;
