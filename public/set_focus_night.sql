-- public.set_focus_night(p_space uuid, p_night boolean, p_kahf boolean, p_night_action uuid, p_kahf_action uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222997596_focus_night.sql

CREATE OR REPLACE FUNCTION public.set_focus_night(p_space uuid, p_night boolean, p_kahf boolean, p_night_action uuid DEFAULT NULL::uuid, p_kahf_action uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_day date;
  v_now timestamptz := private.rules_now();
  a uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if not private.focus_night_open(u) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  foreach a in array array_remove(array[p_night_action, p_kahf_action], null) loop
    if not exists (select 1 from public.tasks t where t.series_id = a and t.space_id = p_space and t.owner_id = u) then
      raise exception 'not_your_action' using errcode = '42501';
    end if;
  end loop;
  -- One at a time per member, so two phones can't both make tonight's list.
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  v_day := private.member_date(p_space, u);
  update public.quran_readings set ended_at = v_now
   where space_id = p_space and owner_id = u and ended_at is null
     and ((kind = 'night' and not p_night) or (kind = 'kahf' and not p_kahf));
  update public.quran_readings set action_series = case kind when 'night' then p_night_action else p_kahf_action end
   where space_id = p_space and owner_id = u and ended_at is null and kind in ('night', 'kahf');
  if p_night and not exists (select 1 from public.quran_readings where space_id = p_space and owner_id = u and kind = 'night' and ended_at is null) then
    insert into public.quran_readings (space_id, owner_id, kind, from_ayah, to_ayah, starts_on, position, action_series)
    select p_space, u, 'night', f.n, t.n, v_day, x.pos, p_night_action
      from (values (1, 67, 1, 30), (2, 32, 1, 30), (3, 2, 285, 286)) x (pos, surah, first, last)
      join private.quran_ayahs f on f.surah = x.surah and f.ayah = x.first
      join private.quran_ayahs t on t.surah = x.surah and t.ayah = x.last;
  end if;
  if p_kahf and not exists (select 1 from public.quran_readings where space_id = p_space and owner_id = u and kind = 'kahf' and ended_at is null) then
    insert into public.quran_readings (space_id, owner_id, kind, from_ayah, to_ayah, starts_on, days, action_series)
    select p_space, u, 'kahf', f.n, t.n, v_day, array[5]::smallint[], p_kahf_action
      from private.quran_ayahs f, private.quran_ayahs t where f.surah = 18 and f.ayah = 1 and t.surah = 18 and t.ayah = 110;
  end if;
  return public.my_focus_night(p_space);
end $function$;
