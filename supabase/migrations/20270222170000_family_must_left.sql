-- FAMILY-MUST (Reviewer, #27 22 Dec, asked for by members through Muheez): a family sees each member's %, but not
-- whether a non-negotiable is still open. Someone at 80% looks safe, though one open non-negotiable makes the whole
-- day missed, so nobody reaches out. Now, beside the %, the family sees "1 MUST left" (MUST: Muheez's word, 23 Dec).
--
-- Never a total, and nothing below 80%: on excused days a member's prayers are set aside, so a total that drops, or
-- an early "none left", would show that they're excused (EXCUSED-PRIVATE, #657). So the number comes only from what
-- counts that day (private.tasks_on, exactly as the % does), and only when the rule below is met. Otherwise it is
-- null, and the raw count never reaches the phone. Never the action's name.

-- 1. How many non-negotiables a member still has open today, or null. Not null only when all of these hold:
--    the day is still open (its lock hasn't passed); it is an ordinary day (no free day, pause or booked leave); the
--    group's rule makes an open non-negotiable a missed day; the member is at 80% or more (or the group's standard,
--    if that is higher); and at least one non-negotiable is open. The caller checks who may see it.
create function private.family_must_left(p_space uuid, p_user uuid)
returns integer
language plpgsql
stable security definer
set search_path = ''
as $$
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
    left join public.task_days d on d.task_id = t.id and d.day = v_day;
  if v_total = 0 or v_open = 0 or floor(v_done * 100.0 / v_total) < greatest(80, coalesce(s.daily_standard_pct, 80)) then
    return null;
  end if;
  return v_open;
end;
$$;
revoke all on function private.family_must_left(uuid, uuid) from public, anon, authenticated;

-- 2. family_space (the Family page) and my_day (the family strip on Today) add "must_left" beside each member's
--    "pct", for the same people who see the % (family_sees_day), and never for the member herself. Their bodies are
--    kept as they are; each must contain the % expression exactly once.
do $$
declare
  f regprocedure;
  def text;
  anchor constant text := $a$'pct', case when fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space) then ($a$;
  added constant text := $a$'must_left', case when fm.user_id <> v_user and private.family_sees_day(fm.user_id, p_space) then private.family_must_left(p_space, fm.user_id) end,
                      $a$;
begin
  foreach f in array array['public.family_space(uuid)'::regprocedure, 'public.my_day(uuid)'::regprocedure]
  loop
    def := pg_get_functiondef(f);
    if (length(def) - length(replace(def, anchor, ''))) / length(anchor) <> 1 then
      raise exception 'FAMILY-MUST: % should show the family %% exactly once', f;
    end if;
    execute replace(def, anchor, added || anchor);
  end loop;
end $$;

-- 3. The nudge: to a member with a non-negotiable left, its message says so. Same limits as before (every 2 hours,
--    3 a day); only the words change.
do $$
declare
  def text := pg_get_functiondef('public.nudge_family_member(uuid,uuid)'::regprocedure);
  old_words constant text := $a$left(format('%s is checking on you. Open your day and tick one thing.', coalesce(v_name, 'Someone')), 200),$a$;
  new_words constant text := $a$left(format(case when private.family_sees_day(p_member, p_space) and private.family_must_left(p_space, p_member) > 0
                       then '%s is checking on you. You have a non-negotiable left today.'
                       else '%s is checking on you. Open your day and tick one thing.' end, coalesce(v_name, 'Someone')), 200),$a$;
begin
  if position(old_words in def) = 0 then
    raise exception 'FAMILY-MUST: the nudge message has changed; look again';
  end if;
  execute replace(def, old_words, new_words);
end $$;
