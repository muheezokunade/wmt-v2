-- public.mark_focus_reading(p_space uuid, p_reading uuid, p_upto integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222997596_focus_night.sql

CREATE OR REPLACE FUNCTION public.mark_focus_reading(p_space uuid, p_reading uuid, p_upto integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  r public.quran_readings;
  v_day date;
  v_now timestamptz := private.rules_now();
  v_before integer;
  v_pages integer;
  v_task uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if not private.focus_night_open(u) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  select * into r from public.quran_readings
   where id = p_reading and space_id = p_space and owner_id = u and ended_at is null and kind in ('night', 'kahf');
  if not found then raise exception 'not_your_reading' using errcode = '42501'; end if;
  v_day := private.member_date(p_space, u);
  if r.days is not null and not (extract(isodow from v_day)::smallint = any (r.days)) then
    raise exception 'not_today' using errcode = '22023';
  end if;
  if p_upto is null or p_upto < r.from_ayah or p_upto > r.to_ayah then raise exception 'invalid_ayah' using errcode = '22023'; end if;
  select m.upto_ayah into v_before from public.quran_reading_marks m where m.reading_id = r.id and m.user_id = u and m.day = v_day;
  v_before := coalesce(v_before, r.from_ayah - 1);
  if p_upto <= v_before then return public.my_focus_night(p_space); end if;

  insert into public.quran_reading_marks as m (reading_id, user_id, day, upto_ayah, read_at, via, updated_at)
  values (r.id, u, v_day, p_upto, case when p_upto = r.to_ayah then v_now end, 'reader', v_now)
  on conflict (reading_id, user_id, day) do update
    set upto_ayah = greatest(m.upto_ayah, excluded.upto_ayah), read_at = coalesce(m.read_at, excluded.read_at), updated_at = excluded.updated_at;

  -- Her new pages, apart from the khatm's.
  select count(distinct a.page) into v_pages from private.quran_ayahs a
   where a.n between v_before + 1 and p_upto
     and not exists (select 1 from private.quran_ayahs b where b.n between r.from_ayah and v_before and b.page = a.page);
  if v_pages > 0 then
    insert into public.quran_reading_days as d (space_id, user_id, day, pages, other_pages)
    values (p_space, u, v_day, 0, v_pages)
    on conflict (space_id, user_id, day) do update set other_pages = d.other_pages + excluded.other_pages;
  end if;

  -- The list (or Al-Kahf) finished today: tick its action, once.
  if p_upto = r.to_ayah and r.action_series is not null
     and (r.kind = 'kahf' or not exists (
       select 1 from public.quran_readings o
         left join public.quran_reading_marks m on m.reading_id = o.id and m.user_id = u and m.day = v_day
        where o.space_id = p_space and o.owner_id = u and o.kind = 'night' and o.ended_at is null and m.read_at is null)) then
    select t.id into v_task from private.tasks_on(p_space, u, v_day) t
     where t.series_id = r.action_series
       and not exists (select 1 from public.task_days d where d.task_id = t.id and d.day = v_day and d.done)
     limit 1;
    if v_task is not null and v_now < private.lock_at(p_space, u, v_day)
       and not exists (select 1 from private.overdue_items(p_space, u, v_now)) then
      -- A refused tick must never lose the member's reading: it's caught here, inside the save (Reviewer, 26 Dec 19:43 7).
      begin
        perform public.set_task_done(v_task, v_day, true, gen_random_uuid());
      exception when others then
        raise warning 'focus_night_tick_failed %', sqlstate;
      end;
    end if;
  end if;
  return public.my_focus_night(p_space);
end $function$;
