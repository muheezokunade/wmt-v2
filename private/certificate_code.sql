-- private.certificate_code()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270118090000_certificates.sql

CREATE OR REPLACE FUNCTION private.certificate_code()
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_code text;
begin
  loop
    v_code := 'WMT-' || (select string_agg(substr(v_alphabet, 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 4))
           || '-' || (select string_agg(substr(v_alphabet, 1 + floor(random() * 32)::int, 1), '') from generate_series(1, 2));
    exit when not exists (select 1 from public.certificates where code = v_code);
  end loop;
  return v_code;
end;
$function$;
