-- G-02 slice 2: a member hides their own name on individual leaderboards; season_standings then
-- shows them as "A member" to others (they still take part). Not someone else's. Own rows; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(4);

insert into auth.users (id, email) values
  ('f7900000-0000-4000-8000-0000000000e1', 'p79-me@example.test'),
  ('f7900000-0000-4000-8000-0000000000e2', 'p79-other@example.test');
insert into public.spaces (id, slug, name) values ('f7900000-0000-4000-8000-0000000000a1', 'p79-seasons', 'Seasons test');
insert into public.memberships (space_id, user_id)
select 'f7900000-0000-4000-8000-0000000000a1', u from unnest(array['f7900000-0000-4000-8000-0000000000e1', 'f7900000-0000-4000-8000-0000000000e2']::uuid[]) u;
update public.profiles set first_name = 'Hidden' where id = 'f7900000-0000-4000-8000-0000000000e1';
insert into public.seasons (id, space_id, title, starts_on, ends_on)
values ('f7900000-0000-4000-8000-0000000000c1', 'f7900000-0000-4000-8000-0000000000a1', 'Test season', current_date - 10, current_date + 10);
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
values ('f7900000-0000-4000-8000-0000000000a1', 'f7900000-0000-4000-8000-0000000000e1', current_date - 2, 'met', 5, 4, 80);

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('f7900000-0000-4000-8000-0000000000e1');
select lives_ok($$ update public.profiles set leaderboard_hidden = true where id = 'f7900000-0000-4000-8000-0000000000e1' $$,
  'a member hides their own name');
update public.profiles set leaderboard_hidden = true where id = 'f7900000-0000-4000-8000-0000000000e2';  -- RLS: not theirs
reset role;
select results_eq($$ select id::text, leaderboard_hidden from public.profiles where id in ('f7900000-0000-4000-8000-0000000000e1', 'f7900000-0000-4000-8000-0000000000e2') order by id $$,
  $$ values ('f7900000-0000-4000-8000-0000000000e1', true), ('f7900000-0000-4000-8000-0000000000e2', false) $$,
  'only their own row changed');

select pg_temp.act_as('f7900000-0000-4000-8000-0000000000e2');
select is((select public.season_standings('f7900000-0000-4000-8000-0000000000c1') -> 'top_members' -> 0 ->> 'name'), 'A member',
  'others see "A member"');
reset role;
select pg_temp.act_as('f7900000-0000-4000-8000-0000000000e1');
select is((select public.season_standings('f7900000-0000-4000-8000-0000000000c1') -> 'top_members' -> 0 ->> 'name'), 'Hidden',
  'and they still see their own name, and take part');
reset role;

select * from finish();
rollback;
