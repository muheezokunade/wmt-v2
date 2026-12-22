-- public.link_quran_reader_action(p_space uuid, p_series uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270202110000_quran_reader.sql

CREATE OR REPLACE FUNCTION public.link_quran_reader_action(p_space uuid, p_series uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_series is not null and not exists (
    select from private.tasks_on(p_space, u, (public.my_day(p_space)->>'day')::date) t
    join public.goals g on g.id = t.goal_id where g.pillar = 'faith' and t.series_id = p_series
  ) then raise exception 'quran_action_unavailable' using errcode = '22023'; end if;

  insert into public.quran_profiles (space_id, user_id, reader_action_series) values (p_space, u, p_series)
  on conflict (space_id, user_id) do update set reader_action_series = excluded.reader_action_series;
end $function$;
