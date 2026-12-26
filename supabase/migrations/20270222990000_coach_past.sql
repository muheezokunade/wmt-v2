-- COACH-PAST: "Use how my past goals went" (docs/engineering/coach-plan.md). A member may let the coach know, in a few words,
-- how their own goals went this month and in the two before it. Off for everyone until the platform flag `coach_past` is on, and
-- then off for each member until they turn it on and agree to its own words.
--   * This answers with words ("went well", "was hard"), never a number, a date, or that anything was left out.
--   * Only days that are closed and counted, and only actions that were due. Excused days, leave, free days, pauses and pardons
--     are gone before anything is counted, so the answer is the same as if those actions had simply not been there.
--   * We keep the switch, its version and two dates. The lines are never stored.
select private.allow_feature_flag('coach_past', 'COACH-PAST: off until Muheez lets the coach use how past goals went');

alter table private.coach_settings add column past_version text not null default '2026-12-28' check (past_version ~ '^\d{4}-\d{2}-\d{2}$');
-- On the agreement itself: stopping the coach, or agreeing to a newer version of it, turns this off too.
alter table public.coach_consents
  add column past_version text,
  add column past_on_at timestamptz,
  add column past_off_at timestamptz,
  add constraint coach_consents_past check ((past_version is null) = (past_on_at is null) and (past_off_at is null or past_off_at >= past_on_at));

create function private.coach_past_on(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.coach_consents c, private.coach_settings s
                  where c.user_id = p_user and c.stopped_at is null and c.version = s.consent_version
                    and c.past_version = s.past_version and c.past_off_at is null)
$$;

create function private.coach_past_open(p_user uuid, p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.coach_open_for(p_user) and not private.coach_shut(p_user)
     and exists (select 1 from public.memberships m where m.user_id = p_user and m.space_id = p_space and m.status = 'active')
     and public.feature_enabled('coach', p_space) and public.feature_enabled('coach_past', p_space)
$$;

create function public.coach_past_set(p_space uuid, p_on boolean, p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_on is not true then   -- off always works
    update public.coach_consents set past_off_at = now() where user_id = v_user and past_on_at is not null and past_off_at is null;
    return;
  end if;
  if not private.coach_past_open(v_user, p_space) then raise exception 'closed' using errcode = '22023'; end if;
  if p_version is distinct from (select past_version from private.coach_settings) then raise exception 'old_version' using errcode = '22023'; end if;
  if private.coach_past_on(v_user) then return; end if;
  update public.coach_consents set past_version = p_version, past_on_at = now(), past_off_at = null
   where user_id = v_user and stopped_at is null and version = (select consent_version from private.coach_settings);
  if not found then raise exception 'not_agreed' using errcode = '22023'; end if;
end;
$$;

-- Up to p_today, and not counting it.
--   {"what":"goal","title":…,"month":"November" or null for this month,"word":"well"|"mostly"|"half"|"hard"}
--   {"what":"part","better":"morning"|"evening"}    {"what":"weekday","day":0-6}
create function private.coach_past_rows(p_space uuid, p_user uuid, p_today date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with due as materialized (
    select r.day, t.goal_id, g.title, g.month, g.position, g.created_at,
           case when t.anchor in ('morning', 'after_fajr') or t.at_time < '12:00' then 'morning'
                when t.anchor in ('evening', 'after_maghrib', 'after_isha') or t.at_time >= '18:00' then 'evening' end as part,
           exists (select 1 from public.task_days d where d.task_id = t.id and d.day = r.day and d.done) as done
      from public.day_results r
     cross join lateral private.tasks_on(p_space, p_user, r.day) t
      join public.goals g on g.id = t.goal_id and g.dropped_from is null
     where r.space_id = p_space and r.user_id = p_user and r.day < p_today
       and r.day >= (date_trunc('month', p_today) - interval '2 months')::date
       and r.status in ('perfect', 'met', 'missed')
  ), goal as (
    -- Fewer than 8 days is a bad week, not a month.
    select title, month, position, created_at, goal_id, avg(done::int) as share
      from due group by goal_id, title, month, position, created_at having count(distinct day) >= 8
     order by month desc, position, created_at, goal_id limit 6
  ), part as (
    -- 8 actions in each part, and a clear difference.
    select avg(done::int) filter (where part = 'morning') as morning, avg(done::int) filter (where part = 'evening') as evening
      from due having count(*) filter (where part = 'morning') >= 8 and count(*) filter (where part = 'evening') >= 8
  ), weekday as (
    -- 6 of that weekday takes about six weeks, so two bad Mondays are never enough.
    select w.dow from (select extract(dow from day)::int as dow, count(distinct day) as days, avg(done::int) as share from due group by 1) w
     where w.days >= 6 and w.share <= (select avg(o.done::int) from due o where extract(dow from o.day)::int <> w.dow) - 0.25
     order by w.share, w.dow limit 1
  )
  select coalesce(jsonb_agg(x.line order by x.place, x.month desc, x.position, x.created_at, x.goal_id), '[]'::jsonb)
    from (
      select 1 as place, month, position, created_at, goal_id,
             jsonb_build_object('what', 'goal', 'title', title, 'month', case when month < date_trunc('month', p_today)::date then to_char(month, 'FMMonth') end,
               'word', case when share >= 0.8 then 'well' when share >= 0.6 then 'mostly' when share >= 0.4 then 'half' else 'hard' end) as line
        from goal
      union all
      select 2, null, null, null, null, jsonb_build_object('what', 'part', 'better', case when morning > evening then 'morning' else 'evening' end)
        from part where abs(morning - evening) >= 0.25
      union all
      select 3, null, null, null, null, jsonb_build_object('what', 'weekday', 'day', dow) from weekday
    ) x
$$;

-- For the signed-in member, and for the Worker with that member's own sign-in. Nothing when it's off.
create function public.my_coach_past(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.coach_past_open(v_user, p_space) or not private.coach_past_on(v_user) then return '[]'::jsonb; end if;
  return private.coach_past_rows(p_space, v_user, private.member_today(v_user));
end;
$$;

-- my_coach() says whether it can be offered, and whether it's on. The key isn't there at all while the flag is off.
do $$
declare
  def text := pg_get_functiondef('public.my_coach()'::regprocedure);
  old text := '''full'', v_agreed is null and private.coach_full(), ''session'', v_session);';
begin
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then raise exception 'COACH-PAST: my_coach has changed; update this migration'; end if;
  execute replace(def, old, left(old, -1) || chr(10) ||
    '         || case when v_agreed is not null and exists (select 1 from public.memberships m where m.user_id = v_user and private.coach_past_open(v_user, m.space_id))' || chr(10) ||
    '                 then jsonb_build_object(''past'', private.coach_past_on(v_user)) else ''{}''::jsonb end;');
end $$;

revoke execute on function private.coach_past_on(uuid), private.coach_past_open(uuid, uuid), private.coach_past_rows(uuid, uuid, date) from public, anon, authenticated, service_role;
revoke execute on function public.coach_past_set(uuid, boolean, text), public.my_coach_past(uuid) from public, anon, service_role;
grant execute on function public.coach_past_set(uuid, boolean, text), public.my_coach_past(uuid) to authenticated;
