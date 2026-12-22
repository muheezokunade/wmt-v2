-- public.finish_quran_focus(p_space uuid, p_session uuid, p_started timestamp with time zone, p_mode text, p_goal integer, p_verses integer, p_pages integer, p_full_pages integer, p_start_page integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221090000_quran_focus.sql

CREATE OR REPLACE FUNCTION public.finish_quran_focus(p_space uuid, p_session uuid, p_started timestamp with time zone, p_mode text, p_goal integer, p_verses integer, p_pages integer, p_full_pages integer, p_start_page integer)
 RETURNS quran_focus_sessions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_progress jsonb;
  v_reached boolean;
  v_seconds integer;
  v_result public.quran_focus_sessions;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  select * into v_result from public.quran_focus_sessions
    where space_id = p_space and user_id = u and id = p_session;
  if found then return v_result; end if;

  if p_session is null or p_started is null or not isfinite(p_started) or p_started > v_now + interval '1 minute'
     or p_mode is null or p_mode not in ('verses', 'pages', 'minutes')
     or p_goal is null or p_goal not between 1 and (case p_mode when 'minutes' then 180 when 'pages' then 604 else 6236 end)
     or p_verses is null or p_verses not between 0 and 6236
     or p_pages is null or p_pages not between 0 and 604
     or ((p_verses = 0) <> (p_pages = 0))
     or p_full_pages is null or p_full_pages not between 0 and p_pages
     or p_start_page is null or p_start_page not between 1 and 604
  then raise exception 'invalid_focus_session' using errcode = '22023'; end if;

  v_seconds := least(2147483647, greatest(0, floor(extract(epoch from v_now - p_started))))::integer;
  v_reached := p_verses > 0 and case p_mode
    when 'verses' then p_verses >= p_goal
    when 'pages' then p_full_pages >= p_goal
    else v_seconds >= p_goal * 60 end;

  v_progress := public.my_quran_progress(p_space);
  if p_pages > 0 then
    perform public.complete_quran_reading(p_space, p_session, (v_progress->>'today')::date,
      p_start_page, (v_progress->>'today_pages')::integer, p_pages);
    v_progress := public.my_quran_progress(p_space);
  end if;

  insert into public.quran_focus_sessions (id, space_id, user_id, started_at, ended_at, mode, goal,
    verses, pages, seconds, reached, khatm_page)
  values (p_session, p_space, u, least(p_started, v_now), v_now, p_mode, p_goal,
    p_verses, p_pages, v_seconds, v_reached, (v_progress->>'page')::integer)
  returning * into v_result;

  -- Dec-51: Focus sessions do not award XP.
  return v_result;
end $function$;
