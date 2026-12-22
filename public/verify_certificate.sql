-- public.verify_certificate(p_code text)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270118090000_certificates.sql
--   20270221108000_f19_anon_execute.sql
--   20270221112000_f11_rate_limits.sql

CREATE OR REPLACE FUNCTION public.verify_certificate(p_code text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.rate_limit_hit('certificate_check_all', 'all');
  perform private.rate_limit_hit('certificate_check_ip', coalesce(private.current_user_id()::text, private.client_address()));
  return (
    select jsonb_build_object('code', c.code, 'first_name', coalesce(p.first_name, 'A member'), 'title', c.title,
                              'detail', c.detail, 'space', s.name, 'issued_at', c.issued_at, 'valid', c.revoked_at is null)
      from public.certificates c
      join public.profiles p on p.id = c.user_id
      join public.spaces s on s.id = c.space_id
     where c.code = upper(btrim(p_code)));
end;
$function$;
