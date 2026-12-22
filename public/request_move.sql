-- public.request_move(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221240000_mg04_move_me.sql

CREATE OR REPLACE FUNCTION public.request_move(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  r public.move_requests;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- The old app was WMT's alone.
  if not exists (select 1 from public.spaces where id = p_space and slug = 'wmt') then
    raise exception 'not_available' using errcode = 'P0001';
  end if;
  if not public.feature_enabled('move_me', p_space) then
    raise exception 'not_open' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('wmt.move_request:' || v_user, 0));
  if exists (select 1 from public.old_app_accounts where user_id = v_user)
     or exists (select 1 from migration.id_map where old_table = 'users' and new_id = v_user) then
    return jsonb_build_object('status', 'moved');
  end if;
  select * into r from public.move_requests where space_id = p_space and user_id = v_user order by requested_at desc limit 1;
  if r.id is not null and (r.status in ('queued', 'moving')
                           or (r.status in ('kept_on_old_app', 'no_old_account') and r.finished_at > now() - interval '1 day')) then
    return jsonb_build_object('request_id', r.id, 'status', r.status);
  end if;
  insert into public.move_requests (space_id, user_id) values (p_space, v_user) returning * into r;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'migration.move_requested', 'move_requests', r.id, '{}'::jsonb);
  return jsonb_build_object('request_id', r.id, 'status', r.status);
end;
$function$;
