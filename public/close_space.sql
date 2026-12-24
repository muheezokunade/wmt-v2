-- public.close_space(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222270000_close_group.sql

CREATE OR REPLACE FUNCTION public.close_space(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces := private.own_space(p_space);
  v_log uuid;
begin
  if s.status <> 'active' then raise exception 'not_open' using errcode = 'P0001'; end if;
  -- The second sign-in step, as for every owner action. Opening again doesn't ask: a closed group's page is outside the
  -- admin pages, so its owner may not have been asked for it.
  if not private.has_role(p_space, '{owner}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.space_payouts where space_id = p_space and status in ('prepared', 'approved', 'sending')) then
    raise exception 'payout_in_progress' using errcode = 'P0001';
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'space.closed', 'spaces', p_space, '{}') returning id into v_log;
  perform private.tell_group(p_space, 'Your group has closed',
    s.name || ' is closed for now. Your record is kept, and nothing is missed or charged while it’s closed.', 'space-closed:' || v_log);
  perform private.park_space(p_space);
  update public.spaces set closed_by_owner = true where id = p_space;
end;
$function$;
