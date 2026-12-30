-- private.prayers_apart_counts(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.prayers_apart_counts(p_space uuid, p_user uuid, p_day date)
 RETURNS TABLE(own_total integer, own_done integer, own_must_missed boolean, due integer, prayers_done integer, prayers_left text[], excused boolean, first_day boolean, compulsory boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_excused boolean := private.is_excused(p_user, p_day);
  v_first boolean := private.is_first_prayer_day(p_space, p_user, p_day);
  v_setting boolean := coalesce((select s.prayers_compulsory from public.space_settings s where s.space_id = p_space), true);
begin
  return query
  select count(*) filter (where not x.prayer)::integer,
         count(*) filter (where not x.prayer and x.done)::integer,
         coalesce(bool_or(x.must and not x.done and not x.prayer), false),
         case when v_excused then 0 else count(*) filter (where x.prayer)::integer end,
         case when v_excused then 0 else count(*) filter (where x.prayer and x.done)::integer end,
         case when v_excused then '{}'::text[]
              else coalesce(array_agg(x.builtin order by x.ord) filter (where x.prayer and not x.done), '{}'::text[]) end,
         v_excused, v_first, v_setting and not v_first
    from (select t.builtin, t.must, coalesce(d.done, false) as done,
                 coalesce(t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'), false) as prayer,
                 array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin) as ord
            from private.tasks_on(p_space, p_user, p_day) t
            left join public.task_days d on d.task_id = t.id and d.day = p_day) x;
end;
$function$;
