-- public.coach_reports_for_owner(p_space uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION public.coach_reports_for_owner(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.coach_report_owner(p_space) then raise exception 'only the owner can read these' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'reason', x.reason, 'line', x.line, 'answer', x.answer, 'version', x.app_version,
                                                       'day', (x.created_at at time zone 'Africa/Lagos')::date, 'handled', x.handled_at is not null)
                                    order by x.handled_at is not null, x.created_at desc)
                     from (select * from public.coach_reports r where r.space_id = p_space
                            order by r.handled_at is not null, r.created_at desc limit 200) x), '[]'::jsonb);
end;
$function$;
