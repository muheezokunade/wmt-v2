-- private.prayers_apart_date_guard()
-- Can run it: only other database functions
-- Trigger: space_settings_prayers_apart_date on space_settings
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.prayers_apart_date_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE' and new.prayers_apart_from is not distinct from old.prayers_apart_from then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.prayers_apart_from is not null
     and exists (select 1 from public.day_results r where r.space_id = old.space_id and r.day >= old.prayers_apart_from) then
    raise exception 'prayers_apart_started' using errcode = 'P0001';
  end if;
  if new.prayers_apart_from is not null
     and exists (select 1 from public.day_results r where r.space_id = new.space_id and r.day >= new.prayers_apart_from) then
    raise exception 'prayers_apart_past' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
