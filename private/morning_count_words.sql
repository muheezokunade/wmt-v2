-- private.morning_count_words(p_space uuid, p_user uuid, p_day date, p_total integer)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.morning_count_words(p_space uuid, p_user uuid, p_day date, p_total integer)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prayers integer;
  v_own integer;
begin
  if not private.prayers_apart_on(p_space, p_day) or private.is_excused(p_user, p_day) then
    return format('%s action%s', p_total, case when p_total = 1 then '' else 's' end);
  end if;
  select count(*) filter (where t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')),
         count(*) filter (where t.builtin is null or t.builtin not in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'))
    into v_prayers, v_own
    from private.tasks_on(p_space, p_user, p_day) t;
  if v_prayers = 0 then
    return format('%s action%s', p_total, case when p_total = 1 then '' else 's' end);
  end if;
  return format('%s prayer%s', v_prayers, case when v_prayers = 1 then '' else 's' end)
      || case when v_own > 0 then format(' and %s action%s', v_own, case when v_own = 1 then '' else 's' end) else '' end;
end;
$function$;
