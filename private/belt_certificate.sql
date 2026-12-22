-- private.belt_certificate()
-- Can run it: only other database functions
-- Trigger: member_belts_certificate on member_belts
-- Migrations that create or patch it:
--   20270118090000_certificates.sql
--   20270220090000_carried_belt_certificates.sql

CREATE OR REPLACE FUNCTION private.belt_certificate()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.rank > 0 then
    perform private.issue_certificate(new.space_id, new.user_id, 'belt', new.belt, initcap(new.belt) || ' belt',
      case when new.xp_at = 0 then 'Reached in WMT before the new app'
           else format('Reached with %s XP', to_char(new.xp_at, 'FM999,999,990')) end,
      new.reached_at);
  end if;
  return null;
end;
$function$;
