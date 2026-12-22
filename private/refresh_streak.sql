-- private.refresh_streak(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql
--   20270221140000_mg02_compare_totals.sql

CREATE OR REPLACE FUNCTION private.refresh_streak(p_space uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_streak integer;
  v_last date;
  v_missed date;
  v_carry integer;
  v_carry_at date;
begin
  select carried_streak, carried_at into v_carry, v_carry_at
    from public.member_stats where space_id = p_space and user_id = p_user;
  select coalesce(max(day), '-infinity') into v_missed
    from public.day_results where space_id = p_space and user_id = p_user and status = 'missed';
  if v_carry_at is not null and v_missed <= v_carry_at then
    select v_carry + count(*) filter (where status in ('met', 'perfect') and day > v_carry_at), max(day)
      into v_streak, v_last
      from public.day_results where space_id = p_space and user_id = p_user;
  else
    select count(*) filter (where status in ('met', 'perfect') and day > v_missed), max(day)
      into v_streak, v_last
      from public.day_results where space_id = p_space and user_id = p_user;
  end if;
  insert into public.member_stats as m (space_id, user_id, streak, best_streak, last_closed_day)
  values (p_space, p_user, v_streak, v_streak, v_last)
  on conflict (space_id, user_id) do update
    set streak = excluded.streak, best_streak = greatest(m.best_streak, excluded.streak),
        last_closed_day = excluded.last_closed_day, updated_at = now();
end;
$function$;
