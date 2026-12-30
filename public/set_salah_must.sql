-- public.set_salah_must(p_space uuid, p_prayer text, p_must boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261221090000_built_in_salah.sql
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION public.set_salah_must(p_space uuid, p_prayer text, p_must boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select s.prayers_apart_from from public.space_settings s where s.space_id = p_space) is not null then
    raise exception 'prayers_apart' using errcode = 'P0001';   -- PRAYERS-APART: every prayer is compulsory
  end if;
  select * into v_task from public.tasks
   where space_id = p_space and owner_id = v_user and builtin = p_prayer and effective_to is null;
  if v_task.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if v_task.must = p_must then return; end if;
  v_today := private.member_date(p_space, v_user);
  if v_task.effective_from > v_today then
    update public.tasks set must = p_must where id = v_task.id;
  else
    update public.tasks set effective_to = v_today where id = v_task.id;
    insert into public.tasks (space_id, owner_id, goal_id, series_id, builtin, title, schedule, anchor, must, effective_from)
    values (p_space, v_user, null, v_task.series_id, v_task.builtin, v_task.title, 'daily', v_task.anchor, p_must, v_today + 1);
  end if;
end;
$function$;
