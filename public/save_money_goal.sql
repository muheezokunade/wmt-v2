-- public.save_money_goal(p_space uuid, p_id uuid, p_kind text, p_title text, p_target bigint, p_progress bigint, p_due date, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270102090000_money.sql

CREATE OR REPLACE FUNCTION public.save_money_goal(p_space uuid, p_id uuid, p_kind text, p_title text, p_target bigint, p_progress bigint, p_due date, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_money(p_space) then raise exception 'money_not_available' using errcode = '42501'; end if;
  if p_kind <> 'habit' and p_target is null then raise exception 'money_target_required' using errcode = '22023'; end if;
  insert into public.money_goals (id,space_id,user_id,kind,title,target_kobo,progress_kobo,due_on,note)
  values (p_id,p_space,u,p_kind,btrim(p_title),p_target,p_progress,p_due,btrim(coalesce(p_note,'')))
  on conflict (id) do update set kind = excluded.kind, title = excluded.title, target_kobo = excluded.target_kobo,
    progress_kobo = excluded.progress_kobo, due_on = excluded.due_on, note = excluded.note
    where money_goals.space_id = p_space and money_goals.user_id = u;
  if not found then raise exception 'money_goal_not_available' using errcode = '42501'; end if;
end $function$;
