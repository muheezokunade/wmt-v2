-- private.action_snapshot(t tasks)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql

CREATE OR REPLACE FUNCTION private.action_snapshot(t tasks)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'title', t.title, 'schedule', t.schedule, 'days', coalesce(to_jsonb(t.days), 'null'::jsonb),
    'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'), 'must', t.must, 'amount', t.amount, 'target', t.target)
$function$;
