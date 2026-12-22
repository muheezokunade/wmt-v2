-- public.start_comeback(p_space uuid, p_task_ids uuid[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION public.start_comeback(p_space uuid, p_task_ids uuid[])
 RETURNS date
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if coalesce(cardinality(p_task_ids), 0) not between 1 and 3 then raise exception 'one_to_three' using errcode = 'P0001'; end if;
  if exists (select 1 from unnest(p_task_ids) t(id) where not exists (
               select 1 from public.tasks where id = t.id and owner_id = v_user and space_id = p_space)) then
    raise exception 'not_your_action' using errcode = 'P0001';
  end if;
  v_today := private.member_date(p_space, v_user);
  if exists (select 1 from public.comeback_plans where space_id = p_space and user_id = v_user and v_today <= end_day) then
    raise exception 'already_in_comeback' using errcode = 'P0001';
  end if;
  insert into public.comeback_plans (space_id, user_id, start_day, end_day, task_ids)
  values (p_space, v_user, v_today, v_today + 2, p_task_ids);
  return v_today + 2;
end;
$function$;
