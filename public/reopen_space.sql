-- public.reopen_space(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222270000_close_group.sql

CREATE OR REPLACE FUNCTION public.reopen_space(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces := private.own_space(p_space);
  v_open jsonb;
  v_log uuid;
begin
  if s.status <> 'suspended' then raise exception 'not_closed' using errcode = 'P0001'; end if;
  if not s.closed_by_owner then raise exception 'paused_by_wmt' using errcode = 'P0001'; end if;
  v_open := private.unpark_space(p_space);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'space.reopened', 'spaces', p_space, v_open) returning id into v_log;
  perform private.tell_group(p_space, 'Your group is open again',
    s.name || ' is open again. The days it was closed don’t count, and any deadline has moved on by the same time.', 'space-reopened:' || v_log);
end;
$function$;
