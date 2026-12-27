-- private.is_first_prayer_day(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222898000_first_prayers.sql

CREATE OR REPLACE FUNCTION private.is_first_prayer_day(p_space uuid, p_user uuid, p_day date)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_from date;
  v_start date;
  d date;
begin
  select min(t.effective_from) into v_from from public.tasks t
   where t.space_id = p_space and t.owner_id = p_user and t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha');
  if v_from is null or p_day < v_from or p_day - v_from > 366 then return false; end if;
  if exists (select 1 from public.day_results r
              where r.space_id = p_space and r.user_id = p_user and r.day >= v_from and r.day < p_day
                and r.status in ('met', 'perfect', 'missed', 'pardoned')
                and not exists (select 1 from public.excused_periods e
                                 where e.user_id = p_user and e.starts_on <= r.day and r.day < coalesce(e.ended_early_on, e.ends_on))) then
    return false;
  end if;
  if not private.prayers_count_on(p_space, p_user, p_day) then return false; end if;
  if p_day - 1 >= v_from and private.prayers_count_on(p_space, p_user, p_day - 1) then return false; end if;
  -- Days before their first counted day never count (private.counts_on), so the search starts there.
  select greatest(v_from, coalesce(r.counts_from, v_from), case when r.since <= v_from then coalesce(r.first_day, v_from) else v_from end)
    into v_start
    from private.rules_first r
   where r.space_id = p_space and r.user_id = p_user
     and not exists (select 1 from public.onboarding o where o.space_id = p_space and o.user_id = p_user and o.from_old_app);
  d := coalesce(v_start, v_from);
  while d < p_day - 1 loop
    if private.prayers_count_on(p_space, p_user, d) then return false; end if;
    d := d + 1;
  end loop;
  return true;
end;
$function$;
