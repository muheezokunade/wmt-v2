-- public.make_space_invite(p_space uuid, p_uses integer, p_days integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221530000_mt02_owner_settings.sql

CREATE OR REPLACE FUNCTION public.make_space_invite(p_space uuid, p_uses integer, p_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v public.invites;
begin
  perform private.assert_owner_settings(p_space);
  if p_uses is null or p_uses not between 1 and 500 or p_days not between 1 and 365 then raise exception 'bad_invite' using errcode = '22023'; end if;
  insert into public.invites (space_id, created_by, role, max_uses, expires_at)
  values (p_space, private.current_user_id(), 'member', p_uses, now() + make_interval(days => p_days)) returning * into v;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'invite.made', 'invites', v.id, jsonb_build_object('max_uses', p_uses, 'days', p_days));
  return public.owner_settings(p_space);
end;
$function$;
