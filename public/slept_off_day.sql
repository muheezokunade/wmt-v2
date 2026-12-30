-- public.slept_off_day(p_space uuid, p_day date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221440000_d21_slept_off.sql
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION public.slept_off_day(p_space uuid, p_day date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_use public.slept_off_uses;
  v_tasks jsonb;
  v_result public.day_results;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into v_use from public.slept_off_uses where space_id = p_space and user_id = v_user and day = p_day;
  if v_use.id is null then raise exception 'not_reopened' using errcode = 'P0001'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'must', t.must, 'builtin', t.builtin, 'done', coalesce(d.done, false))
           order by t.must desc, t.title), '[]'::jsonb)
    into v_tasks
    from private.tasks_on(p_space, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  select * into v_result from public.day_results where space_id = p_space and user_id = v_user and day = p_day;

  return jsonb_build_object(
    'day', p_day, 'open_until', v_use.open_until, 'open', private.rules_now() < v_use.open_until,
    'status', v_result.status, 'pct', coalesce(v_result.pct, 0),
    'standard_pct', coalesce((select daily_standard_pct from public.space_settings where space_id = p_space), 80),
    'tasks', v_tasks,
    'prayers', private.prayers_apart_block(p_space, v_user, p_day));   -- PRAYERS-APART
end;
$function$;
