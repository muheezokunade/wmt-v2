-- D-13 done when: members post and read in their family thread; a nudge reaches the member once;
-- a member quiet 2 days shows in the alert. Amina (a) and Bilqis (b) consented to the family
-- seeing their days; Chinedu (c) didn't. Xavier (x) is in another family; Olu (o) is in none.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(19);

select set_config('wmt.test_now', '2027-03-09 10:00+00', true);
insert into auth.users (id, email)
select ('d1300000-0000-4000-8000-0000000000e' || n)::uuid, 'd13-' || n || '@example.test' from generate_series(1, 5) n;
-- e1 a, e2 b, e3 c, e4 x, e5 o
update public.profiles set first_name = 'Amina', gender = 'sister', family_visibility_at = now() where id = 'd1300000-0000-4000-8000-0000000000e1';
update public.profiles set first_name = 'Bilqis', gender = 'sister', family_visibility_at = now() where id = 'd1300000-0000-4000-8000-0000000000e2';
update public.profiles set first_name = 'Chinedu', gender = 'brother' where id = 'd1300000-0000-4000-8000-0000000000e3';
insert into public.spaces (id, slug, name) values ('d1300000-0000-4000-8000-0000000000a1', 'd13-family', 'Family');
insert into public.space_settings (space_id) values ('d1300000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'd1300000-0000-4000-8000-0000000000a1', ('d1300000-0000-4000-8000-0000000000e' || n)::uuid from generate_series(1, 5) n;
update public.memberships set family_visibility_at = now()   -- A-02: Amina's and Bilqis's consent is per Space
 where user_id in ('d1300000-0000-4000-8000-0000000000e1', 'd1300000-0000-4000-8000-0000000000e2');
insert into public.buddy_families (id, space_id, name) values
  ('d1300000-0000-4000-8000-0000000000f1', 'd1300000-0000-4000-8000-0000000000a1', 'Ihsan'),
  ('d1300000-0000-4000-8000-0000000000f2', 'd1300000-0000-4000-8000-0000000000a1', 'Falah');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'd1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000f1', ('d1300000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-01'
  from generate_series(1, 3) n;
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000f2', 'd1300000-0000-4000-8000-0000000000e4', '2027-03-01');
-- Bilqis has one action and ticked it on the 9th at 10am UTC.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d1300000-0000-4000-8000-0000000000b2', 'd1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e2', '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('d1300000-0000-4000-8000-0000000000c2', 'd1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e2',
   'd1300000-0000-4000-8000-0000000000b2', 'Walk', '2027-03-01');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id) values
  ('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000c2', 'd1300000-0000-4000-8000-0000000000e2',
   '2027-03-09', true, '2027-03-09 10:00+00', gen_random_uuid());

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.member(p_user text) returns jsonb language sql as $$
  select m from jsonb_array_elements(public.family_space('d1300000-0000-4000-8000-0000000000a1') -> 'members') m where m ->> 'user_id' = p_user
$$;

-- The thread ---------------------------------------------------------------------------------------
select pg_temp.at('2027-03-10 08:00+00');
select pg_temp.act_as('d1300000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.post_family_message('d1300000-0000-4000-8000-0000000000a1', 'Alhamdulillah, 3 days on track!') $$,
  'Amina posts in her family thread');
select throws_ok($$ select public.post_family_message('d1300000-0000-4000-8000-0000000000a1', '   ') $$, 'P0001', 'empty', 'not an empty one');
select pg_temp.act_as('d1300000-0000-4000-8000-0000000000e2');
select results_eq($$ select body from public.family_posts $$, $$ values ('Alhamdulillah, 3 days on track!') $$, 'Bilqis reads it');
select pg_temp.act_as('d1300000-0000-4000-8000-0000000000e4');
select is((select count(*)::int from public.family_posts where family_id = 'd1300000-0000-4000-8000-0000000000f1'), 0,
  'another family can''t');
select pg_temp.act_as('d1300000-0000-4000-8000-0000000000e5');
select throws_ok($$ select public.post_family_message('d1300000-0000-4000-8000-0000000000a1', 'hello') $$, 'P0001', 'no_family',
  'someone in no family can''t post');
select is(public.family_space('d1300000-0000-4000-8000-0000000000a1'), null, 'and has no Family space');
reset role;

-- Check-in prompts, twice a week ----------------------------------------------------------------------
select is(private.post_family_prompts() >= 0, true, 'a Wednesday run is fine');
select is((select count(*)::int from public.family_posts where family_id = 'd1300000-0000-4000-8000-0000000000f1' and kind = 'prompt'), 0,
  'and posts nothing on a Wednesday');
select pg_temp.at('2027-03-11 07:00+00');   -- Thursday, 8am in Lagos
select private.post_family_prompts();
select private.post_family_prompts();
select results_eq($$ select count(*)::int, min(body) from public.family_posts where family_id = 'd1300000-0000-4000-8000-0000000000f1' and kind = 'prompt' $$,
  $$ values (1, 'Thursday check-in: how is your week going? Share a win, or say where you need a hand.') $$,
  'Thursday: one check-in prompt per family, however often the job runs');

-- The quiet-member alert ---------------------------------------------------------------------------------
select pg_temp.act_as('d1300000-0000-4000-8000-0000000000e1');
select is((pg_temp.member('d1300000-0000-4000-8000-0000000000e2') ->> 'quiet_days')::int, 1, 'Bilqis last ticked a day ago: not quiet yet');
select pg_temp.at('2027-03-11 12:00+00');
select is((pg_temp.member('d1300000-0000-4000-8000-0000000000e2') ->> 'quiet_days')::int, 2, 'two days with no tick: quiet');
select results_eq($$ select m ->> 'pct', (m ->> 'quiet_days') is not null from pg_temp.member('d1300000-0000-4000-8000-0000000000e3') m $$,
  $$ values (null::text, true) $$, 'FAMILY-PCT: Chinedu hasn''t consented, but his quiet days show (his % is empty only because he has no actions)');

-- Nudges -------------------------------------------------------------------------------------------
select is(public.nudge_family_member('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e2'), 'sent', 'Amina nudges Bilqis');
select is(public.nudge_family_member('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e2'), 'too_soon', 'a second tap is too soon');
reset role;
select results_eq(
  $$ select title from public.notifications where user_id = 'd1300000-0000-4000-8000-0000000000e2' and dedupe_key like 'nudge:%' $$,
  $$ values ('Your family nudged you') $$, 'the nudge reaches Bilqis once (NOTIF-2: "Your family nudged you")');
select is((select sum(amount)::int from public.xp_ledger where user_id = 'd1300000-0000-4000-8000-0000000000e1' and reason = 'quiet_check'), 10,
  'checking on a quiet member: 10 XP');
select pg_temp.act_as('d1300000-0000-4000-8000-0000000000e1');
select pg_temp.at('2027-03-11 14:01+00');
select public.nudge_family_member('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e2');
select pg_temp.at('2027-03-11 16:02+00');
select public.nudge_family_member('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e2');
select pg_temp.at('2027-03-11 18:03+00');
select is(public.nudge_family_member('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e2'), 'limit', 'three a day at most');
select throws_ok($$ select public.nudge_family_member('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e4') $$,
  'P0001', 'not_in_your_family', 'only your own family');
reset role;

-- Leave isn't quiet --------------------------------------------------------------------------------------
insert into public.leave_days (space_id, user_id, day) values ('d1300000-0000-4000-8000-0000000000a1', 'd1300000-0000-4000-8000-0000000000e2', '2027-03-11');
select pg_temp.act_as('d1300000-0000-4000-8000-0000000000e1');
select is((pg_temp.member('d1300000-0000-4000-8000-0000000000e2') ->> 'quiet_days')::int, 0, 'on leave today: not in the quiet alert');

select * from finish();
rollback;
