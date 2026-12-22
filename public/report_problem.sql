-- public.report_problem(p_space uuid, p_message text, p_screen text, p_version text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221096000_problem_reports.sql

CREATE OR REPLACE FUNCTION public.report_problem(p_space uuid, p_message text, p_screen text DEFAULT NULL::text, p_version text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_id uuid;
begin
  if v_user is null or not private.is_member(p_space) then
    raise exception 'not a member of this space' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_message, ''))) < 3 then
    raise exception 'write a few words about the problem' using errcode = '22023';
  end if;
  -- A slip of the thumb can send twice; 10 a day is plenty for real problems.
  if (select count(*) from public.problem_reports
       where user_id = v_user and space_id = p_space and created_at > private.rules_now() - interval '1 day') >= 10 then
    raise exception 'too many reports today' using errcode = 'P0001';
  end if;
  insert into public.problem_reports (space_id, user_id, message, screen, app_version, created_at)
  values (p_space, v_user, left(btrim(p_message), 1000), nullif(left(btrim(coalesce(p_screen, '')), 200), ''),
          nullif(left(btrim(coalesce(p_version, '')), 64), ''), private.rules_now())
  returning id into v_id;
  return v_id;
end;
$function$;
