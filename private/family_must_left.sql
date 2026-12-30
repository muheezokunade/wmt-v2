-- private.family_must_left(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222170000_family_must_left.sql
--   20270222891000_free_days_from_first_day.sql
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.family_must_left(p_space uuid, p_user uuid)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  v_day date := (v_now at time zone private.member_time_zone(p_space, p_user))::date;
  v_total integer;
  v_done integer;
  v_open integer;
  s public.space_settings;
begin
  -- The member's own day, as my_day finds it: just after midnight it is still yesterday until yesterday locks.
  if v_now < private.lock_at(p_space, p_user, v_day - 1) then
    v_day := v_day - 1;
  end if;
  if v_now >= private.lock_at(p_space, p_user, v_day) then
    return null;
  end if;
  if not private.counts_on(p_space, p_user, v_day) then   -- NEWCOMERS: a practice day
    return null;
  end if;
  select * into s from public.space_settings where space_id = p_space;
  if not coalesce(s.non_negotiable_miss_is_missed_day, true) then
    return null;
  end if;
  if exists (select 1 from public.free_days where space_id = p_space and day = v_day)
     or exists (select 1 from public.pauses where space_id = p_space and user_id = p_user and cancelled_at is null
                   and v_day between start_day and end_day)
     or exists (select 1 from public.leave_days where space_id = p_space and user_id = p_user and day = v_day
                   and status = 'booked') then
    return null;
  end if;
  select count(*), count(*) filter (where d.done), count(*) filter (where t.must and not coalesce(d.done, false))
    into v_total, v_done, v_open
    from private.tasks_on(p_space, p_user, v_day) t
    left join public.task_days d on d.task_id = t.id and d.day = v_day
   where t.builtin is null or not private.prayers_apart_on(p_space, v_day);   -- PRAYERS-APART
  if v_total = 0 or v_open = 0 or floor(v_done * 100.0 / v_total) < greatest(80, coalesce(s.daily_standard_pct, 80)) then
    return null;
  end if;
  return v_open;
end;
$function$;
