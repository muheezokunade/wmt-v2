-- public.coach_report_handled(p_id uuid, p_handled boolean)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION public.coach_report_handled(p_id uuid, p_handled boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_space uuid;
begin
  select space_id into v_space from public.coach_reports where id = p_id;
  if v_space is null or not private.coach_report_owner(v_space) then raise exception 'only the owner can do this' using errcode = '42501'; end if;
  update public.coach_reports set handled_at = case when p_handled then coalesce(handled_at, now()) end where id = p_id;
end;
$function$;
