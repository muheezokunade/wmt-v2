-- G-02 (slice 1, data): seasons and leaderboards (07 C12). Seasons replace the old side quests:
-- everyone in the Space takes part. Points (C12's proposal, in each season's row so an admin can
-- change them): 10 for each day on track during the season, and a finishing bonus (200) for
-- members on track on 80% or more of the season's days that counted. Families rank by average
-- points per member. Nobody is shown at the bottom or at zero: standings list only members and
-- families with points, plus the member's own place. A member can hide their name on individual
-- leaderboards (they still take part). The Seasons tab and season page come in slice 2.

create table public.seasons (
  id                uuid primary key default gen_random_uuid(),
  space_id          uuid not null references public.spaces (id) on delete cascade,
  title             text not null check (char_length(btrim(title)) between 3 and 80),
  rule              text check (char_length(rule) <= 500),
  starts_on         date not null,
  ends_on           date not null,
  points_on_track   integer not null default 10 check (points_on_track between 0 and 1000),
  points_finish     integer not null default 200 check (points_finish between 0 and 10000),
  created_by        uuid references public.profiles (id) on delete set null,
  created_at        timestamptz not null default now(),
  constraint seasons_dates check (ends_on >= starts_on)
);
create index seasons_space_idx on public.seasons (space_id, starts_on desc);
alter table public.seasons enable row level security;
revoke all on public.seasons from public, anon, authenticated;
grant select on public.seasons to authenticated;
create policy seasons_select on public.seasons for select to authenticated using (private.is_member(space_id));

-- C12 proposal: hide my name on individual leaderboards.
alter table public.profiles add column leaderboard_hidden boolean not null default false;

-- Owners and admins add a season.
create function public.create_season(p_space uuid, p_title text, p_rule text, p_starts date, p_ends date)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.seasons (space_id, title, rule, starts_on, ends_on, created_by)
  values (p_space, btrim(p_title), nullif(btrim(p_rule), ''), p_starts, p_ends, private.current_user_id())
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'season.created', 'seasons', v_id, jsonb_build_object('title', p_title, 'starts_on', p_starts, 'ends_on', p_ends));
  return v_id;
end;
$$;

-- Each member's points in a season, so far (days up to yesterday's close, within the season).
create function private.season_points(p_season uuid)
returns table (user_id uuid, family_id uuid, on_track integer, counted integer, points integer, finished boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select * from public.seasons where id = p_season),
       r as (
         select d.user_id,
                count(*) filter (where d.status in ('met', 'perfect'))::integer as on_track,
                count(*) filter (where d.status in ('met', 'perfect', 'missed'))::integer as counted
           from public.day_results d, s
          where d.space_id = s.space_id and d.day between s.starts_on and s.ends_on
          group by d.user_id)
  select m.user_id,
         (select fm.family_id from public.buddy_family_members fm
           where fm.space_id = s.space_id and fm.user_id = m.user_id and fm.left_on is null limit 1),
         coalesce(r.on_track, 0), coalesce(r.counted, 0),
         coalesce(r.on_track, 0) * s.points_on_track
           + case when private.rules_now()::date > s.ends_on and coalesce(r.counted, 0) > 0
                       and coalesce(r.on_track, 0) * 100 >= 80 * r.counted then s.points_finish else 0 end,
         private.rules_now()::date > s.ends_on and coalesce(r.counted, 0) > 0 and coalesce(r.on_track, 0) * 100 >= 80 * r.counted
    from s
    join public.memberships m on m.space_id = s.space_id and m.status = 'active'
    left join r on r.user_id = m.user_id
$$;

-- The season's standings for the signed-in member: days left, the families (average points per
-- member, only those with points), the top members (names hidden on request), and their own place.
create function public.season_standings(p_season uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  s public.seasons;
begin
  select * into s from public.seasons where id = p_season;
  if s.id is null or v_user is null or not private.is_member(s.space_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return (
    with p as (select * from private.season_points(p_season)),
         fam as (
           select f.id, f.name, round(avg(p.points))::integer as avg_points, count(*)::integer as members
             from p join public.buddy_families f on f.id = p.family_id
            group by f.id, f.name),
         ranked_fam as (select fam.*, rank() over (order by avg_points desc) as place from fam),
         ranked_me as (select p.*, rank() over (order by p.points desc) as place from p)
    select jsonb_build_object(
      'season', jsonb_build_object('id', s.id, 'title', s.title, 'rule', s.rule, 'starts_on', s.starts_on, 'ends_on', s.ends_on,
                                   'points_on_track', s.points_on_track, 'points_finish', s.points_finish),
      'days_left', greatest(0, s.ends_on - (private.rules_now() at time zone private.member_time_zone(s.space_id, v_user))::date),
      'families', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'avg_points', avg_points, 'place', place, 'members', members)
                                             order by place, name)
                              from ranked_fam where avg_points > 0), '[]'::jsonb),
      'top_members', coalesce((select jsonb_agg(jsonb_build_object(
                                         'name', case when pr.leaderboard_hidden and rm.user_id <> v_user then 'A member' else coalesce(pr.first_name, 'A member') end,
                                         'points', rm.points, 'place', rm.place, 'me', rm.user_id = v_user)
                                       order by rm.place, pr.first_name)
                                 from (select * from ranked_me where points > 0 order by place limit 10) rm
                                 join public.profiles pr on pr.id = rm.user_id), '[]'::jsonb),
      'me', (select jsonb_build_object('points', rm.points, 'on_track', rm.on_track, 'finished', rm.finished,
                                       'place', case when rm.points > 0 then rm.place end,
                                       'family_place', (select rf.place from ranked_fam rf where rf.id = rm.family_id and rf.avg_points > 0),
                                       'family_avg', (select rf.avg_points from ranked_fam rf where rf.id = rm.family_id))
               from ranked_me rm where rm.user_id = v_user)
    )
  );
end;
$$;

revoke execute on function private.season_points(uuid) from public, anon, authenticated;
revoke execute on function public.create_season(uuid, text, text, date, date), public.season_standings(uuid) from public, anon;
grant execute on function public.create_season(uuid, text, text, date, date), public.season_standings(uuid) to authenticated;
