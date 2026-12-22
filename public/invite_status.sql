-- public.invite_status(p_code text)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270222092000_invite_status.sql

CREATE OR REPLACE FUNCTION public.invite_status(p_code text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    (select case
              when i.revoked_at is not null then jsonb_build_object('status', 'invite_not_found')
              when i.expires_at is not null and i.expires_at <= now() then jsonb_build_object('status', 'invite_expired')
              when s.status <> 'active' then jsonb_build_object('status', 'space_closed')
              when i.max_uses is not null and i.use_count >= i.max_uses then jsonb_build_object('status', 'invite_used_up')
              else jsonb_build_object('status', 'ok', 'name', s.name)
            end
       from public.invites i
       join public.spaces s on s.id = i.space_id
      where i.code = p_code),
    jsonb_build_object('status', 'invite_not_found'));
$function$;
