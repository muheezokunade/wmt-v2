-- public.coach_report_save(p_user uuid, p_space uuid, p_turn uuid, p_reason text, p_line text, p_answer text, p_version text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222997000_coach_reports.sql

CREATE OR REPLACE FUNCTION public.coach_report_save(p_user uuid, p_space uuid, p_turn uuid, p_reason text, p_line text, p_answer text, p_version text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.coach_report_reply(p_user, p_space, p_turn) is null then return '{"error":"gone"}'::jsonb; end if;
  begin
    perform private.rate_limit_hit('coach_report', p_user::text);
  exception when sqlstate 'PT429' then
    return '{"error":"today"}'::jsonb;
  end;
  insert into public.coach_reports as r (space_id, user_id, turn_id, reason, line, answer, app_version)
  values (p_space, p_user, p_turn, p_reason, nullif(btrim(p_line), ''), nullif(btrim(p_answer), ''), nullif(left(btrim(p_version), 64), ''))
  on conflict (turn_id) do update set reason = excluded.reason, line = excluded.line, answer = excluded.answer, app_version = excluded.app_version,
    created_at = now(), handled_at = null;
  return '{"sent":true}'::jsonb;
end;
$function$;
