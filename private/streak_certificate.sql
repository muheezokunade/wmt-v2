-- private.streak_certificate()
-- Can run it: only other database functions
-- Trigger: xp_ledger_streak_certificate on xp_ledger
-- Migrations that create or patch it:
--   20270118090000_certificates.sql

CREATE OR REPLACE FUNCTION private.streak_certificate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_days text := substring(new.reason from '^streak_(30|100|365)$');
begin
  if v_days is not null and new.amount > 0 then
    perform private.issue_certificate(new.space_id, new.user_id, 'streak', v_days, v_days || ' days in a row',
      'Every day on track, ' || v_days || ' days running');
  end if;
  return null;
end;
$function$;
