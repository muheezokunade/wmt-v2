-- private.goals_come_back(p_space uuid, p_user uuid, p_start date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222420000_goals_carry_on.sql

CREATE OR REPLACE FUNCTION private.goals_come_back(p_space uuid, p_user uuid, p_start date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_month date := date_trunc('month', p_start)::date;
  v_from date := (select max(month) from public.goals where space_id = p_space and owner_id = p_user and month < v_month and dropped_from is null);
begin
  if v_from is null or exists (select 1 from public.goals where space_id = p_space and owner_id = p_user and month = v_month) then return; end if;
  perform private.carry_goals(p_space, p_user, v_from, v_month, p_start);
end $function$;
