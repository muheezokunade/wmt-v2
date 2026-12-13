-- F-19 (#272) finding: start_support_plan let an owner or admin of one Space put another Space's
-- member on a plan, or make them its mentor. The member and the mentor must now be active members of
-- the same Space. Same signature and grants; only the checks are added.
create or replace function public.start_support_plan(p_space uuid, p_user uuid, p_mentor uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user and m.status = 'active')
     or (p_mentor is not null and not exists (
           select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_mentor and m.status = 'active')) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  insert into public.support_plans (space_id, user_id, mentor_id, created_by) values (p_space, p_user, p_mentor, private.current_user_id())
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'support_plan.started', 'support_plans', v_id, jsonb_build_object('member', p_user, 'mentor', p_mentor));
  return v_id;
end;
$$;
