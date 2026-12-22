-- private.issue_certificate(p_space uuid, p_user uuid, p_kind text, p_subject text, p_title text, p_detail text, p_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270118090000_certificates.sql

CREATE OR REPLACE FUNCTION private.issue_certificate(p_space uuid, p_user uuid, p_kind text, p_subject text, p_title text, p_detail text DEFAULT NULL::text, p_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id uuid;
begin
  insert into public.certificates (space_id, user_id, kind, subject, title, detail, code, issued_at)
  values (p_space, p_user, p_kind, p_subject, p_title, p_detail, private.certificate_code(), coalesce(p_at, private.rules_now()))
  on conflict (space_id, user_id, kind, subject) do nothing
  returning id into v_id;
  return v_id;
end;
$function$;
