-- public.set_action_time(p_task uuid, p_anchor time_anchor, p_at_time time without time zone)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221790000_place_actions_set_time.sql

CREATE OR REPLACE FUNCTION public.set_action_time(p_task uuid, p_anchor time_anchor, p_at_time time without time zone DEFAULT NULL::time without time zone)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_today date;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user and builtin is null;
  v_today := private.member_today(v_user);
  if v_task.id is null or coalesce(v_task.effective_to, v_today) < v_today then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if p_anchor = 'at_time' and p_at_time is null then
    raise exception 'time needed' using errcode = '22023';
  end if;

  update public.tasks
     set anchor = p_anchor,
         at_time = case when p_anchor = 'at_time' then p_at_time end
   where owner_id = v_user
     and series_id = v_task.series_id
     and builtin is null
     and coalesce(effective_to, v_today) >= v_today;
  return p_anchor::text;
end;
$function$;
