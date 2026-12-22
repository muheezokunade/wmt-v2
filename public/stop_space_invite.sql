-- public.stop_space_invite(p_space uuid, p_invite uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221530000_mt02_owner_settings.sql

CREATE OR REPLACE FUNCTION public.stop_space_invite(p_space uuid, p_invite uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.assert_owner_settings(p_space);
  update public.invites set revoked_at = now() where id = p_invite and space_id = p_space and revoked_at is null;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id) values (p_space, private.current_user_id(), 'invite.stopped', 'invites', p_invite);
  end if;
  return public.owner_settings(p_space);
end;
$function$;
