-- private.ledger_append_only()
-- Can run it: only other database functions
-- Trigger: coin_ledger_append_only on coin_ledger, xp_ledger_append_only on xp_ledger
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql

CREATE OR REPLACE FUNCTION private.ledger_append_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end;
$function$;
