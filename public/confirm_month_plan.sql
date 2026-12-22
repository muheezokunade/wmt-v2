-- public.confirm_month_plan(p_space uuid, p_month date, p_decisions jsonb)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261206090000_goals.sql
--   20270221810000_goal_ref_action_target.sql
--   20270221920000_keep_excused.sql
--   20270222040000_goal_names.sql

CREATE OR REPLACE FUNCTION public.confirm_month_plan(p_space uuid, p_month date, p_decisions jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_item jsonb;
  v_old public.goals%rowtype;
  v_new uuid;
  v_map jsonb := '{}'::jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'bad_month'; end if;
  if not private.goal_window_open(p_month, v_user) then raise exception 'edit_window_closed'; end if;
  for v_item in select * from jsonb_array_elements(p_decisions) loop
    continue when v_item ->> 'decision' not in ('keep', 'change');
    select * into v_old from public.goals
     where id = (v_item ->> 'goal_id')::uuid and owner_id = v_user and space_id = p_space and month < p_month;
    continue when not found;
    select id into v_new from public.goals where kept_from = v_old.id and month = p_month and owner_id = v_user;
    if v_new is null then
      insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position, kept_from)
      values (p_space, v_user, p_month, v_old.pillar, regexp_replace(v_old.title, '^(Faith|Health|Learning|Work) \(moved from old app\)$', '\1'), v_old.why, v_old.target_value, v_old.target_unit, v_old.position, v_old.id)
      returning id into v_new;
      -- KEEP-EXCUSED: next month's copy is the whole action (private.task_copy).
      insert into public.tasks
      select c.*
        from public.tasks t
        cross join lateral private.task_copy(t, v_new, p_month) c
       where t.goal_id = v_old.id and (t.effective_to is null or t.effective_to >= p_month - 1)
         and t.effective_from < p_month;
    end if;
    v_map := v_map || jsonb_build_object(v_old.id::text, v_new);
    v_new := null;
  end loop;
  return v_map;
end;
$function$;
