-- GOAL-SIM 3, the coach: "Use what the simulator worked out". A member may let the coach know where their own goals are heading,
-- from the snapshots their own app kept (goal_snapshots, 20270223031000). It rests on COACH-PAST (20270222998000) and is off:
-- the platform flag `coach_sums`, then each member's own switch with its own words, and only while past goals is on as well.
--   * It answers with the simulator's own total and the day it was worked out. Never how often a goal is kept, a day, or that
--     anything was left out.
--   * We keep the switch, its version and two dates. The lines are never stored.
do $$
begin
  if to_regprocedure('private.coach_past_on(uuid)') is null or to_regprocedure('private.coach_past_open(uuid, uuid)') is null then
    raise exception 'COACH-SUMS: COACH-PAST (20270222998000) isn''t in this database yet. Put it in first';
  end if;
  if to_regclass('public.goal_snapshots') is null then
    raise exception 'COACH-SUMS: the goal history (20270223031000) isn''t in this database yet. Put it in first';
  end if;
end $$;

select private.allow_feature_flag('coach_sums', 'COACH-SUMS: off until Muheez lets the coach use what the simulator worked out');

alter table private.coach_settings add column sums_version text not null default '2026-12-30' check (sums_version ~ '^\d{4}-\d{2}-\d{2}$');
-- On the agreement itself, as past goals is: stopping the coach, or agreeing to a newer version of it, turns this off too.
alter table public.coach_consents
  add column sums_version text,
  add column sums_on_at timestamptz,
  add column sums_off_at timestamptz,
  add constraint coach_consents_sums check ((sums_version is null) = (sums_on_at is null) and (sums_off_at is null or sums_off_at >= sums_on_at));

-- Turned on after past goals was: turning past goals off turns this off, and turning it on again doesn't bring this back by itself.
create function private.coach_sums_on(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.coach_past_on(p_user)
     and exists (select 1 from public.coach_consents c, private.coach_settings s
                  where c.user_id = p_user and c.stopped_at is null and c.version = s.consent_version
                    and c.sums_version = s.sums_version and c.sums_off_at is null and c.sums_on_at >= c.past_on_at)
$$;

create function private.coach_sums_open(p_user uuid, p_space uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.coach_past_open(p_user, p_space) and public.feature_enabled('coach_sums', p_space)
$$;

create function public.coach_sums_set(p_space uuid, p_on boolean, p_version text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_on is not true then   -- off always works
    update public.coach_consents set sums_off_at = now() where user_id = v_user and sums_on_at is not null and sums_off_at is null;
    return;
  end if;
  if not private.coach_sums_open(v_user, p_space) then raise exception 'closed' using errcode = '22023'; end if;
  if p_version is distinct from (select sums_version from private.coach_settings) then raise exception 'old_version' using errcode = '22023'; end if;
  if not private.coach_past_on(v_user) then raise exception 'not_agreed' using errcode = '22023'; end if;
  if private.coach_sums_on(v_user) then return; end if;
  update public.coach_consents set sums_version = p_version, sums_on_at = now(), sums_off_at = null where user_id = v_user;
end;
$$;

-- This month's, for the signed-in member, and for the Worker with that member's own sign-in. Nothing when it's off.
--   {"today":…,"rows":[{"goal":…,"title":…,"day":…,"until":…,"recorded":…,"projected":…,"unit":…,"activity":…,"basis":…}]}
create function public.my_coach_sums(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_today := private.member_today(v_user);
  return jsonb_build_object('today', v_today, 'rows', case when private.coach_sums_open(v_user, p_space) and private.coach_sums_on(v_user) then (
    select coalesce(jsonb_agg(jsonb_build_object('goal', s.goal_id, 'title', g.title, 'day', s.taken_on, 'until', s.until, 'recorded', s.recorded,
             'projected', s.projected, 'unit', s.unit, 'activity', s.activity, 'basis', s.basis) order by g.position, g.created_at, g.id), '[]'::jsonb)
      from public.goal_snapshots s join public.goals g on g.id = s.goal_id
     where s.user_id = v_user and s.space_id = p_space and s.month = date_trunc('month', v_today)::date and s.until > v_today
       and (g.dropped_from is null or g.dropped_from > v_today)) else '[]'::jsonb end);
end;
$$;

-- my_coach() says whether it can be offered (only once past goals is on), and whether it's on. The key isn't there while the flag is off.
do $$
declare
  def text := pg_get_functiondef('public.my_coach()'::regprocedure);
  old text := 'then jsonb_build_object(''past'', private.coach_past_on(v_user)) else ''{}''::jsonb end;';
begin
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then raise exception 'COACH-SUMS: my_coach has changed; update this migration'; end if;
  execute replace(def, old, left(old, -1) || chr(10) ||
    '         || case when v_agreed is not null and private.coach_past_on(v_user) and exists (select 1 from public.memberships m where m.user_id = v_user and private.coach_sums_open(v_user, m.space_id))' || chr(10) ||
    '                 then jsonb_build_object(''sums'', private.coach_sums_on(v_user)) else ''{}''::jsonb end;');
end $$;

revoke execute on function private.coach_sums_on(uuid), private.coach_sums_open(uuid, uuid) from public, anon, authenticated, service_role;
revoke execute on function public.coach_sums_set(uuid, boolean, text), public.my_coach_sums(uuid) from public, anon, service_role;
grant execute on function public.coach_sums_set(uuid, boolean, text), public.my_coach_sums(uuid) to authenticated;
