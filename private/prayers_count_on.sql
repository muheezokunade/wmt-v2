-- private.prayers_count_on(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222898000_first_prayers.sql

CREATE OR REPLACE FUNCTION private.prayers_count_on(p_space uuid, p_user uuid, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
     and exists (select 1 from public.tasks t
                  where t.space_id = p_space and t.owner_id = p_user and t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')
                    and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to))
     and not exists (select 1 from public.free_days f where f.space_id = p_space and f.day = p_day)
     and not exists (select 1 from public.leave_days l
                      where l.space_id = p_space and l.user_id = p_user and l.day = p_day and l.status = 'booked')
     and not exists (select 1 from public.pauses pa
                      where pa.space_id = p_space and pa.user_id = p_user and pa.cancelled_at is null
                        and p_day between pa.start_day and pa.end_day)
     and private.counts_on(p_space, p_user, p_day)
     and not private.is_excused(p_user, p_day)
     -- PAUSE-PRAYERS: asked through action_paused, so this still works if that update is undone by itself.
     and not exists (select 1 from public.tasks t
                      where t.space_id = p_space and t.owner_id = p_user and t.builtin = 'fajr'
                        and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
                        and private.action_paused(p_space, p_user, t.series_id, p_day))
$function$;
