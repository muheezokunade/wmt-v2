\set ON_ERROR_STOP on
begin;
\ir pick-member.sql

-- A one-day test season with a past end date. Use UTC yesterday and the member's
-- yesterday, whichever is earlier, so both the points and local display are final.
select least((now() at time zone 'UTC')::date, private.member_date(space_id, user_id)) - 1 as season_day,
       user_id, space_id
from check_member \gset
select not exists (
  select 1 from public.buddy_family_members
  where space_id = :'space_id' and user_id = :'user_id'
    and joined_on <= :'season_day'::date and (left_on is null or left_on > :'season_day'::date)
) as unpaired \gset
\if :unpaired
\else
do $$begin raise exception 'Use a fixture without a family on the season date.'; end$$;
\endif

insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
values (:'space_id', :'user_id', :'season_day', 'perfect', 1, 1, 100)
on conflict (space_id, user_id, day) do nothing;

select 'Staging check season ' || :'season_day' || ' · ' || left(:'user_id', 8) as title \gset
-- Stable ID makes concurrent retries and repeat dispatches reuse the same test season.
select md5('staging-check-season:' || :'space_id' || ':' || :'user_id' || ':' || :'season_day')::uuid as season_id \gset
insert into public.seasons (id, space_id, title, starts_on, ends_on, created_by)
values (:'season_id', :'space_id', :'title', :'season_day', :'season_day', :'user_id')
on conflict (id) do nothing;

select set_config('request.jwt.claims', json_build_object('sub', :'user_id', 'role', 'authenticated')::text, true) is not null as claims_set \gset
set local role authenticated;
-- Report just the selected fixture's points. Never print the Space's leaderboard.
select public.season_standings(:'season_id') as standings \gset
select coalesce((:'standings'::jsonb#>>'{me,finished}')::boolean, false)
       and (:'standings'::jsonb->>'days_left')::integer = 0 as finished \gset
\if :finished
select 'Ended season: ' || :'title' || ' (' || :'season_id' || ')';
select 'Fixture final points: ' || (:'standings'::jsonb#>>'{me,points}');
commit;
\else
do $$begin raise exception 'The fixture did not finish on track. Choose a fixture with no prior result or an on-track result on the season date.'; end$$;
\endif
