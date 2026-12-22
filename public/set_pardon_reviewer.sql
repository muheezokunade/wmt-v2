-- public.set_pardon_reviewer(p_space uuid, p_user uuid, p_active boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261216090000_grace.sql

CREATE OR REPLACE FUNCTION public.set_pardon_reviewer(p_space uuid, p_user uuid, p_active boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  insert into public.pardon_reviewers as r (space_id, user_id, active, added_by)
  values (p_space, p_user, p_active, private.current_user_id())
  on conflict (space_id, user_id) do update set active = excluded.active;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), case when p_active then 'pardon_panel.added' else 'pardon_panel.removed' end,
          'pardon_reviewers', p_user, '{}'::jsonb);
end;
$function$;
