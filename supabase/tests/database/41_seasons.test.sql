-- G-02 (data): seasons and leaderboards. Points 10 a day on track and 200 to finish (on track on
-- 80% of the counted days); families by average per member; nobody shown at zero; names hidden on
-- request; only owners and admins add seasons. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(11);

select set_config('wmt.test_now', '2027-03-06 09:00+00', true);
insert into auth.users (id, email) values
  ('a0200000-0000-4000-8000-0000000000e1', 'g2-u1@example.test'), ('a0200000-0000-4000-8000-0000000000e2', 'g2-u2@example.test'),
  ('a0200000-0000-4000-8000-0000000000e3', 'g2-u3@example.test'), ('a0200000-0000-4000-8000-0000000000ea', 'g2-owner@example.test'),
  ('a0200000-0000-4000-8000-0000000000ef', 'g2-out@example.test');
update public.profiles set first_name = 'Amina' where id = 'a0200000-0000-4000-8000-0000000000e1';
update public.profiles set first_name = 'Halimah', leaderboard_hidden = true where id = 'a0200000-0000-4000-8000-0000000000e2';
update public.profiles set first_name = 'Yusuf' where id = 'a0200000-0000-4000-8000-0000000000e3';
insert into public.spaces (id, slug, name) values ('a0200000-0000-4000-8000-0000000000a1', 'g2-seasons', 'Seasons');
insert into public.space_settings (space_id) values ('a0200000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role) values
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000e1', 'member'),
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000e2', 'member'),
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000e3', 'member'),
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000ea', 'owner');
insert into public.buddy_families (id, space_id, name) values
  ('a0200000-0000-4000-8000-0000000000f1', 'a0200000-0000-4000-8000-0000000000a1', 'Ihsan'),
  ('a0200000-0000-4000-8000-0000000000f2', 'a0200000-0000-4000-8000-0000000000a1', 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000f1', 'a0200000-0000-4000-8000-0000000000e1', '2027-02-01'),
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000f1', 'a0200000-0000-4000-8000-0000000000e2', '2027-02-01'),
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000f2', 'a0200000-0000-4000-8000-0000000000e3', '2027-02-01');
-- 1 to 10 March: Amina on track every day; Halimah on 5, missed 5; Yusuf missed every day.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select 'a0200000-0000-4000-8000-0000000000a1', u, '2027-03-01'::date + n,
       (case when u = 'a0200000-0000-4000-8000-0000000000e1'::uuid then 'met'
             when u = 'a0200000-0000-4000-8000-0000000000e2'::uuid and n < 5 then 'met' else 'missed' end)::public.day_status, 2, 2, 100
  from unnest(array['a0200000-0000-4000-8000-0000000000e1', 'a0200000-0000-4000-8000-0000000000e2', 'a0200000-0000-4000-8000-0000000000e3']::uuid[]) u,
       generate_series(0, 9) n;

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- Only owners and admins add a season.
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.create_season('a0200000-0000-4000-8000-0000000000a1', 'March steps', 'Walk daily', '2027-03-01', '2027-03-10') $$,
  '42501', 'not_allowed', 'a member can''t add a season');
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000ea');
select set_config('g2.season', public.create_season('a0200000-0000-4000-8000-0000000000a1', 'March steps', 'Walk daily', '2027-03-01', '2027-03-10')::text, true);
select isnt(current_setting('g2.season'), '', 'the owner adds one');

-- During the season.
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000e1');
select is((public.season_standings(current_setting('g2.season')::uuid) ->> 'days_left')::int, 4, 'days left');

-- After it ends: points, the finish bonus, families, names.
select set_config('wmt.test_now', '2027-03-12 09:00+00', true);
select results_eq($$ select (j -> 'me' ->> 'points')::int, (j -> 'me' ->> 'finished')::boolean, (j -> 'me' ->> 'place')::int
                      from (select public.season_standings(current_setting('g2.season')::uuid) j) x $$,
  $$ values (300, true, 1) $$, 'Amina: 10 a day on track (100) plus 200 for finishing; first');
select results_eq($$ select f ->> 'name', (f ->> 'avg_points')::int, (f ->> 'place')::int
                      from jsonb_array_elements(public.season_standings(current_setting('g2.season')::uuid) -> 'families') f $$,
  $$ values ('Ihsan', 175, 1) $$, 'families by average points per member; a family at zero isn''t listed');
select results_eq($$ select m ->> 'name', (m ->> 'points')::int from jsonb_array_elements(public.season_standings(current_setting('g2.season')::uuid) -> 'top_members') m $$,
  $$ values ('Amina', 300), ('A member', 50) $$, 'top members, with a hidden name shown as "A member", and nobody at zero');
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000e2');
select is((select m ->> 'name' from jsonb_array_elements(public.season_standings(current_setting('g2.season')::uuid) -> 'top_members') m where (m ->> 'me')::boolean),
  'Halimah', 'she still sees her own name');
select is((public.season_standings(current_setting('g2.season')::uuid) -> 'me' ->> 'finished')::boolean, false, 'on track on half the days: no finish bonus');
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000e3');
select results_eq($$ select (j -> 'me' ->> 'points')::int, j -> 'me' ->> 'place', j -> 'me' ->> 'family_place'
                      from (select public.season_standings(current_setting('g2.season')::uuid) j) x $$,
  $$ values (0, null::text, null::text) $$, 'at zero: no place shown, for him or his family');

-- Outsiders.
select pg_temp.act_as('a0200000-0000-4000-8000-0000000000ef');
select throws_ok($$ select public.season_standings(current_setting('g2.season')::uuid) $$, '42501', 'not_allowed', 'someone outside the Space can''t see it');
select is((select count(*)::int from public.seasons where id = current_setting('g2.season')::uuid), 0, 'nor read the season');

select * from finish();
rollback;
