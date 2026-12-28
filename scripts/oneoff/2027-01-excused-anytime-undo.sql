-- Undo EXCUSED-ANYTIME (#878) by itself, after its app code is reverted. Run as a one-off: psql -v ON_ERROR_STOP=1 -1 -f.
-- Afterwards remove its row from supabase_migrations.schema_migrations. Every piece it put in is taken back, and each
-- text patch must be found exactly once, so nothing a later update added is touched. The switches she set go with the
-- table (her excused-days marks on the actions themselves stay as they are).
create function pg_temp.unpatch(p_fn regprocedure, p_new text, p_old text) returns void language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then raise exception 'EXCUSED-ANYTIME undo: % is not as #878 left it (found % times)', p_fn, v_n; end if;
  execute replace(v_def, p_new, p_old);
end $$;

drop trigger tasks_excused_switch_yields on public.tasks;
select pg_temp.unpatch('public.missed_day_page(uuid, date, uuid)',
  'where (v_own or v_rows = r.tasks_total or not private.excused_mark(k.series_id, k.excused, p_day))',
  'where (v_own or v_rows = r.tasks_total or not k.excused)');
select pg_temp.unpatch('private.task_copy(public.tasks, uuid, date, jsonb)',
  '''excused'', private.excused_mark(p_task.series_id, p_task.excused, p_from) and exists (',
  '''excused'', p_task.excused and exists (');
select pg_temp.unpatch('public.save_goal(jsonb)',
  'if v_action ? ''excused'' and private.excused_mark(v_old.series_id, v_old.excused, private.member_today(v_user)) is distinct from coalesce',
  'if v_action ? ''excused'' and v_old.excused is distinct from coalesce');
select pg_temp.unpatch('public.export_my_data()',
  chr(10) || '  v_out := v_out || jsonb_build_object(''excused_switches'', (   -- EXCUSED-ANYTIME' || chr(10) ||
    '    select coalesce(jsonb_agg(jsonb_build_object(''series_id'', w.series_id, ''on'', w.is_on, ''from_day'', w.from_day, ''to_day'', w.to_day) order by w.from_day), ''[]''::jsonb)' || chr(10) ||
    '      from private.excused_switches w where w.user_id = v_user));',
  '');
drop function pg_temp.unpatch(regprocedure, text, text);

-- The two it rewrote whole, as they were before it.
CREATE OR REPLACE FUNCTION private.set_aside_reason(p_space uuid, p_user uuid, p_series uuid, p_excused boolean, p_day date)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
           when p_excused and private.is_excused(p_user, p_day) then 'excused'
           when private.action_paused(p_space, p_user, p_series, p_day) then 'paused'
         end
$function$

;
CREATE OR REPLACE FUNCTION public.my_excused_actions()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.id from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.owner_id = private.current_user_id() and t.excused
     and (t.effective_to is null
          or (g.id is not null and t.effective_to >= (g.month + interval '1 month - 1 day')::date))
$function$

;

drop function public.set_action_excused(uuid, boolean);
drop function private.excused_switch_yields();
drop function private.excused_mark(uuid, boolean, date);
drop table private.excused_switches;
