-- EXCUSED-2 (Muheez's decisions, #27, 20 Dec): excused days per account, with an end date, and the
-- actions a sister marks set aside on those days. Aisha (s) is a sister in Lagos with five daily
-- actions from 10 March; a1 is a MUST, and she marks a1 and a2 "Excused-days action". Bilal (b) is a
-- brother. Hafsa (h) is in Aisha's family and has consented to nothing. Omar (o) owns the Space.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(23);

insert into auth.users (id, email)
select ('e2c00000-0000-4000-8000-0000000000e' || n)::uuid, 'exc-' || n || '@example.test' from generate_series(1, 4) n;
-- e1 Aisha, e2 Bilal, e3 Hafsa, e4 Omar
update public.profiles set first_name = 'Aisha', gender = 'sister', family_visibility_at = now() where id = 'e2c00000-0000-4000-8000-0000000000e1';
update public.profiles set first_name = 'Bilal', gender = 'brother' where id = 'e2c00000-0000-4000-8000-0000000000e2';
update public.profiles set first_name = 'Hafsa', gender = 'sister' where id = 'e2c00000-0000-4000-8000-0000000000e3';
update public.profiles set first_name = 'Omar', gender = 'brother' where id = 'e2c00000-0000-4000-8000-0000000000e4';
insert into public.spaces (id, slug, name) values ('e2c00000-0000-4000-8000-0000000000a1', 'exc-2', 'Excused');
-- Scoring alone: no missed-day items and no blocking (D-05 has its own test).
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('e2c00000-0000-4000-8000-0000000000a1', false, false, false);
insert into public.memberships (space_id, user_id, created_at, role)
select 'e2c00000-0000-4000-8000-0000000000a1', ('e2c00000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-09 12:00+00',
       (case when n = 4 then 'owner' else 'member' end)::public.space_role
  from generate_series(1, 4) n;
update public.memberships set family_visibility_at = now() where user_id = 'e2c00000-0000-4000-8000-0000000000e1';
insert into public.buddy_families (id, space_id, name) values ('e2c00000-0000-4000-8000-0000000000f1', 'e2c00000-0000-4000-8000-0000000000a1', 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('e2c00000-0000-4000-8000-0000000000a1', 'e2c00000-0000-4000-8000-0000000000f1', 'e2c00000-0000-4000-8000-0000000000e1', '2027-03-01'),
  ('e2c00000-0000-4000-8000-0000000000a1', 'e2c00000-0000-4000-8000-0000000000f1', 'e2c00000-0000-4000-8000-0000000000e3', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('e2c00000-0000-4000-8000-0000000000b1', 'e2c00000-0000-4000-8000-0000000000a1', 'e2c00000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'faith', 'Closer to the Quran', 30, 'days'),
  ('e2c00000-0000-4000-8000-0000000000b2', 'e2c00000-0000-4000-8000-0000000000a1', 'e2c00000-0000-4000-8000-0000000000e2',
   '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('e2c00000-0000-4000-8000-0000000000c' || n)::uuid, 'e2c00000-0000-4000-8000-0000000000a1',
       'e2c00000-0000-4000-8000-0000000000e1', 'e2c00000-0000-4000-8000-0000000000b1', 'Action ' || n, n = 1, '2027-03-10'
  from generate_series(1, 5) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('e2c00000-0000-4000-8000-0000000000d1', 'e2c00000-0000-4000-8000-0000000000a1', 'e2c00000-0000-4000-8000-0000000000e2',
   'e2c00000-0000-4000-8000-0000000000b2', 'Walk', '2027-03-10');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.tick(p_n int, p_day text) returns jsonb language sql as $$
  select public.set_task_done(('e2c00000-0000-4000-8000-0000000000c' || p_n)::uuid, p_day::date, true, gen_random_uuid(), null)
$$;
create function pg_temp.drain() returns integer language plpgsql as $$
declare v_report jsonb; v_closed integer := 0;
begin
  for v_pass in 1..20 loop
    perform private.enqueue_day_closes(private.rules_now(), 60, 500, 'e2c00000-0000-4000-8000-0000000000a1');
    v_report := private.process_day_close_batch(private.rules_now(), 500, 'e2c00000-0000-4000-8000-0000000000a1');
    exit when (v_report->>'closed')::int = 0;
    v_closed := v_closed + (v_report->>'closed')::int;
  end loop;
  return v_closed;
end $$;

-- Marking actions ---------------------------------------------------------------------------------
select lives_ok($$ update public.tasks set excused = true where id in ('e2c00000-0000-4000-8000-0000000000c1', 'e2c00000-0000-4000-8000-0000000000c2') $$,
  'EXCUSED-2-1: a sister''s actions can be marked "Excused-days action"');
select throws_ok($$ update public.tasks set excused = true where id = 'e2c00000-0000-4000-8000-0000000000d1' $$,
  '42501', 'excused_sisters_only', 'EXCUSED-2-2: a brother''s action can''t');

-- Starting and ending -----------------------------------------------------------------------------
select pg_temp.at('2027-03-10 09:00+00');   -- 10am in Lagos
select pg_temp.act_as('e2c00000-0000-4000-8000-0000000000e2');
select throws_ok($$ select public.start_excused('2027-03-17') $$, '42501', 'sisters_only', 'EXCUSED-2-3: brothers can''t start excused days');
select pg_temp.act_as('e2c00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.start_excused('2027-03-26') $$, '22023', 'bad_back_date', 'EXCUSED-2-4: at most 15 days ahead');
select throws_ok($$ select public.start_excused('2027-03-10') $$, '22023', 'bad_back_date', 'EXCUSED-2-5: and back no earlier than tomorrow');
select is(public.start_excused('2027-03-13') ->> 'ends_on', '2027-03-13', 'EXCUSED-2-6: Aisha starts excused days, back on the 13th');
select throws_ok($$ select public.start_excused('2027-03-15') $$, 'P0001', 'already_excused', 'EXCUSED-2-7: one period at a time');
select is((select count(*)::int from public.excused_periods), 1, 'EXCUSED-2-8: she sees her own period');

-- Today, inside the period --------------------------------------------------------------------------
select is(jsonb_array_length(public.my_day('e2c00000-0000-4000-8000-0000000000a1') -> 'tasks'), 3,
  'EXCUSED-2-9: her marked actions leave the day (3 of 5 count)');
select is((select string_agg(x ->> 'title', ',' order by x ->> 'title') from jsonb_array_elements(public.my_day('e2c00000-0000-4000-8000-0000000000a1') -> 'set_aside') x),
  'Action 1,Action 2', 'EXCUSED-2-10: and show as set aside, on her Today only');
select is(public.my_day('e2c00000-0000-4000-8000-0000000000a1') -> 'excused' ->> 'ends_on', '2027-03-13', 'EXCUSED-2-11: with the day she''s back');
select throws_ok($$ select pg_temp.tick(1, '2027-03-10') $$, 'P0001', 'task_not_on_day', 'EXCUSED-2-12: a set-aside action can''t be ticked');
select pg_temp.tick(n, '2027-03-10') from generate_series(3, 5) n;

-- Others see only her % --------------------------------------------------------------------------------
select pg_temp.act_as('e2c00000-0000-4000-8000-0000000000e3');
select is((select m ->> 'pct' from jsonb_array_elements(public.family_space('e2c00000-0000-4000-8000-0000000000a1') -> 'members') m
            where m ->> 'user_id' = 'e2c00000-0000-4000-8000-0000000000e1'), '100',
  'EXCUSED-2-13: her family sees 100% (3 of the 3 that count)');
select is((select count(*)::int from public.excused_periods), 0, 'EXCUSED-2-14: her family can''t see her period');
select ok(public.family_space('e2c00000-0000-4000-8000-0000000000a1')::text !~ 'excused|set_aside',
  'EXCUSED-2-15: nothing in Family space says she''s excused');
select pg_temp.act_as('e2c00000-0000-4000-8000-0000000000e4');
select is((select count(*)::int from public.excused_periods), 0, 'EXCUSED-2-16: nor can the Space''s owner');
reset role;

-- The day closes on the actions that count: the set-aside MUST doesn't fail it -----------------------
select pg_temp.at('2027-03-10 22:05+00');
select ok(pg_temp.drain() >= 1, 'the 10th closes');
select results_eq($$ select status::text, pct::int from public.day_results where user_id = 'e2c00000-0000-4000-8000-0000000000e1' and day = '2027-03-10' $$,
  $$ values ('perfect', 100) $$, 'EXCUSED-2-17: 3 of 3: a perfect day, and the unticked set-aside MUST is no missed MUST');

-- It ends by itself on the 13th --------------------------------------------------------------------------
select pg_temp.at('2027-03-13 09:00+00');
select pg_temp.act_as('e2c00000-0000-4000-8000-0000000000e1');
select is(jsonb_array_length(public.my_day('e2c00000-0000-4000-8000-0000000000a1') -> 'tasks'), 5, 'EXCUSED-2-18: on the 13th all five count again');
select is(public.my_day('e2c00000-0000-4000-8000-0000000000a1') -> 'excused', 'null'::jsonb, 'EXCUSED-2-19: and the period is over');

-- Ending early -----------------------------------------------------------------------------------------
select public.start_excused('2027-03-20');
select pg_temp.at('2027-03-15 09:00+00');
select public.end_excused();
select is(jsonb_array_length(public.my_day('e2c00000-0000-4000-8000-0000000000a1') -> 'tasks'), 5, 'EXCUSED-2-20: "End now": her actions count again from today');
select is((select ended_early_on::text from public.excused_periods where starts_on = '2027-03-13'), '2027-03-15',
  'EXCUSED-2-21: the period keeps the day it ended');
reset role;
select is(private.is_excused('e2c00000-0000-4000-8000-0000000000e1', '2027-03-14'), true, 'EXCUSED-2-22: the days before it ended stay excused');

select * from finish();
rollback;
