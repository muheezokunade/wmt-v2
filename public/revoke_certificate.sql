-- public.revoke_certificate(p_id uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270118090000_certificates.sql

CREATE OR REPLACE FUNCTION public.revoke_certificate(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c public.certificates;
begin
  select * into c from public.certificates where id = p_id;
  if c.id is null or not private.has_role(c.space_id, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.certificates set revoked_at = coalesce(revoked_at, now()) where id = p_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (c.space_id, private.current_user_id(), 'certificate.revoked', 'certificates', c.id, jsonb_build_object('code', c.code));
end;
$function$;
