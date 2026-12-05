-- Dec-44: the reader can tick one explicitly linked daily action. The manual log stays separate.
alter table public.quran_profiles
  add column reader_action_series uuid,
  add column reader_preferences jsonb not null default
    '{"mode":"mushaf","script":"qpc","arabic_size":2,"translation_size":2,"show_translation":false,"reciter":null}';
alter table public.quran_reading_days add column reader_sessions uuid[] not null default '{}';

create function public.my_quran_reader(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_progress jsonb := public.my_quran_progress(p_space);
  v_day date := (public.my_day(p_space)->>'day')::date;
begin
  return jsonb_build_object(
    'preferences', (select p.reader_preferences from public.quran_profiles p where p.space_id = p_space and p.user_id = u),
    'progress', v_progress,
    'action', (select p.reader_action_series from public.quran_profiles p where p.space_id = p_space and p.user_id = u),
    'actions', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.series_id, 'title', t.title) order by t.title)
      from private.tasks_on(p_space, u, v_day) t join public.goals g on g.id = t.goal_id
      where g.pillar = 'faith'
    ), '[]'::jsonb)
  );
end $$;

create function public.save_quran_reader_preferences(p_space uuid, p_mode text, p_script text,
  p_arabic_size integer, p_translation_size integer, p_show_translation boolean, p_reciter integer)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_mode is null or p_mode not in ('mushaf', 'verse') or p_script is null or p_script not in ('qpc', 'uthmani', 'indopak')
     or p_arabic_size is null or p_arabic_size not between 1 and 5
     or p_translation_size is null or p_translation_size not between 1 and 5
     or p_show_translation is null or (p_reciter is not null and p_reciter not between 1 and 999)
  then raise exception 'invalid_reader_preferences' using errcode = '22023'; end if;

  insert into public.quran_profiles (space_id, user_id, reader_preferences)
  values (p_space, u, jsonb_build_object('mode', p_mode, 'script', p_script, 'arabic_size', p_arabic_size,
    'translation_size', p_translation_size, 'show_translation', p_show_translation, 'reciter', p_reciter))
  on conflict (space_id, user_id) do update set reader_preferences = excluded.reader_preferences;
end $$;

create function public.link_quran_reader_action(p_space uuid, p_series uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_series is not null and not exists (
    select from private.tasks_on(p_space, u, (public.my_day(p_space)->>'day')::date) t
    join public.goals g on g.id = t.goal_id where g.pillar = 'faith' and t.series_id = p_series
  ) then raise exception 'quran_action_unavailable' using errcode = '22023'; end if;

  insert into public.quran_profiles (space_id, user_id, reader_action_series) values (p_space, u, p_series)
  on conflict (space_id, user_id) do update set reader_action_series = excluded.reader_action_series;
end $$;

create function public.complete_quran_reading(p_space uuid, p_session uuid, p_day date, p_start integer,
  p_before integer, p_pages integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_progress jsonb;
  v_today date;
  v_action uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_session is null or p_day is null or p_start is null or p_before is null or p_pages is null
     or p_pages not between 1 and 604 then raise exception 'invalid_reader_session' using errcode = '22023'; end if;
  -- Serialize finishing a session with other reader sessions and with the manual daily total.
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  if exists (select from public.quran_reading_days
    where space_id = p_space and user_id = u and day = p_day and p_session = any(reader_sessions)) then return; end if;
  v_progress := public.my_quran_progress(p_space);
  if p_day <> (v_progress->>'today')::date or p_start <> (v_progress->>'page')::integer
     or p_before <> (v_progress->>'today_pages')::integer then
    raise exception 'quran_progress_changed' using errcode = '22023';
  end if;
  if p_before + p_pages > 604 then raise exception 'quran_daily_limit' using errcode = '22023'; end if;

  insert into public.quran_reading_days as d (space_id, user_id, day, pages, reader_sessions)
  values (p_space, u, p_day, p_before + p_pages, array[p_session])
  on conflict (space_id, user_id, day) do update
    set pages = excluded.pages, reader_sessions = d.reader_sessions || p_session;

  v_today := (public.my_day(p_space)->>'day')::date;
  select t.id into v_action from public.quran_profiles p
    join private.tasks_on(p_space, u, v_today) t on t.series_id = p.reader_action_series
    join public.goals g on g.id = t.goal_id and g.pillar = 'faith'
    where p.space_id = p_space and p.user_id = u
      and not exists (select from public.task_days d where d.task_id = t.id and d.day = v_today and d.done);
  if v_action is not null
     and private.rules_now() < private.lock_at(p_space, u, v_today)
     and not exists (select from private.overdue_items(p_space, u, private.rules_now())) then
    perform public.set_task_done(v_action, v_today, true, p_session);
  end if;
end $$;

create or replace function public.log_quran_pages(p_space uuid, p_pages integer)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  insert into public.quran_reading_days (space_id, user_id, day, pages)
  values (p_space, u, private.quran_day(p_space, u), p_pages)
  on conflict (space_id, user_id, day) do update set pages = excluded.pages;
end $$;

revoke execute on function public.my_quran_reader(uuid), public.link_quran_reader_action(uuid, uuid),
  public.complete_quran_reading(uuid, uuid, date, integer, integer, integer),
  public.save_quran_reader_preferences(uuid, text, text, integer, integer, boolean, integer) from public, anon;
grant execute on function public.my_quran_reader(uuid), public.link_quran_reader_action(uuid, uuid),
  public.complete_quran_reading(uuid, uuid, date, integer, integer, integer),
  public.save_quran_reader_preferences(uuid, text, text, integer, integer, boolean, integer) to authenticated;
