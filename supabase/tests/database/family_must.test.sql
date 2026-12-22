-- FAMILY-MUST (Reviewer, #27 22 Dec): beside a family member's %, "1 non-negotiable left", only when they are at 80% or
-- more with one still open. Never a total and nothing below 80%, so an excused day can't be told apart (#657).
-- Viewer Vee (e1). In her family: Ada (e2), at 80% with one open; Bisi (e3), 79% with one open; Chi (e4), 80% with
-- her non-negotiable done; Dayo (e5), excused today, so her only non-negotiable is set aside; Efe (e6), paused, at
-- 80% with one open. Femi (e7) is in another family.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(17);

select set_config('wmt.test_now', '2027-03-10 12:00+00', true);  -- 1pm in Lagos; the day locks at 11pm
insert into auth.users (id, email)
select ('fa110000-0000-4000-8000-0000000000e' || n)::uuid, 'fmust-' || n || '@example.test' from generate_series(1, 7) n;
update public.profiles p set first_name = x.name, gender = 'sister'
  from (values (1, 'Vee'), (2, 'Ada'), (3, 'Bisi'), (4, 'Chi'), (5, 'Dayo'), (6, 'Efe'), (7, 'Femi')) x(n, name)
 where p.id = ('fa110000-0000-4000-8000-0000000000e' || x.n)::uuid;
insert into public.spaces (id, slug, name) values ('fa110000-0000-4000-8000-0000000000a1', 'fmust', 'Family must');
insert into public.space_settings (space_id) values ('fa110000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'fa110000-0000-4000-8000-0000000000a1', ('fa110000-0000-4000-8000-0000000000e' || n)::uuid from generate_series(1, 7) n;
insert into public.buddy_families (id, space_id, name) values
  ('fa110000-0000-4000-8000-0000000000f1', 'fa110000-0000-4000-8000-0000000000a1', 'Ihsan'),
  ('fa110000-0000-4000-8000-0000000000f2', 'fa110000-0000-4000-8000-0000000000a1', 'Falah');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'fa110000-0000-4000-8000-0000000000a1', case when n = 7 then 'fa110000-0000-4000-8000-0000000000f2' else 'fa110000-0000-4000-8000-0000000000f1' end::uuid,
       ('fa110000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-01'
  from generate_series(1, 7) n;

-- Each member's actions today: p_total actions, of which the first is a non-negotiable; p_done ticked (the
-- non-negotiable last, so "4 of 5" leaves it open). p_excused marks the non-negotiable as set aside on excused days.
create function pg_temp.actions(p_user int, p_total int, p_done int, p_must_done boolean, p_excused boolean default false)
returns void language plpgsql as $$
declare
  v_user uuid := ('fa110000-0000-4000-8000-0000000000e' || p_user)::uuid;
  v_goal uuid := gen_random_uuid();
  v_task uuid;
  i int;
begin
  insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  values (v_goal, 'fa110000-0000-4000-8000-0000000000a1', v_user, '2027-03-01', 'health', 'Goal', 30, 'days');
  for i in 1 .. p_total loop
    insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, must, excused)
    values ('fa110000-0000-4000-8000-0000000000a1', v_user, v_goal, 'Action ' || i, '2027-03-01', i = 1, i = 1 and p_excused)
    returning id into v_task;
    if (i = 1 and p_must_done) or (i > 1 and i <= p_done + case when p_must_done then 0 else 1 end) then
      insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
      values ('fa110000-0000-4000-8000-0000000000a1', v_task, v_user, '2027-03-10', true, '2027-03-10 08:00+00', gen_random_uuid());
    end if;
  end loop;
end $$;
select pg_temp.actions(2, 5, 4, false);    -- Ada: 80%, the non-negotiable open
select pg_temp.actions(3, 24, 19, false);  -- Bisi: 79%, the non-negotiable open
select pg_temp.actions(4, 5, 4, true);     -- Chi: 80%, the non-negotiable done
select pg_temp.actions(5, 5, 4, false, true);  -- Dayo: her non-negotiable is a prayer, set aside on excused days
insert into public.excused_periods (user_id, starts_on, ends_on) values ('fa110000-0000-4000-8000-0000000000e5', '2027-03-08', '2027-03-14');
select pg_temp.actions(6, 5, 4, false);    -- Efe: like Ada, but paused
insert into public.pauses (space_id, user_id, start_day, end_day) values
  ('fa110000-0000-4000-8000-0000000000a1', 'fa110000-0000-4000-8000-0000000000e6', '2027-03-08', '2027-03-14');
select pg_temp.actions(7, 5, 4, false);    -- Femi: like Ada, in another family

create function pg_temp.act_as(p_user int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'fa110000-0000-4000-8000-0000000000e' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.seen(p_doc jsonb, p_user int, p_key text) returns text language sql as $$
  select m ->> p_key from jsonb_array_elements(p_doc -> 'members') m where m ->> 'user_id' = 'fa110000-0000-4000-8000-0000000000e' || p_user
$$;

select pg_temp.act_as(1);
create temp table fam as select public.family_space('fa110000-0000-4000-8000-0000000000a1') as doc;
create temp table today as select public.my_day('fa110000-0000-4000-8000-0000000000a1') -> 'family' as doc;
select is(pg_temp.seen((table fam), 2, 'pct') || ' · ' || pg_temp.seen((table fam), 2, 'must_left'), '80 · 1',
  'FAMILY-MUST-1: at 80% with a non-negotiable open, the Family page shows 1 left beside the %');
select is(pg_temp.seen((table today), 2, 'must_left'), '1', 'FAMILY-MUST-2: and so does the family strip on Today');
select is(pg_temp.seen((table fam), 3, 'pct') || ' · ' || coalesce(pg_temp.seen((table fam), 3, 'must_left'), 'nothing'), '79 · nothing',
  'FAMILY-MUST-3: at 79%, nothing, though one is open');
select is(pg_temp.seen((table fam), 4, 'must_left'), null, 'FAMILY-MUST-4: at 80% with the non-negotiable done, nothing');
select is(pg_temp.seen((table fam), 5, 'pct') || ' · ' || coalesce(pg_temp.seen((table fam), 5, 'must_left'), 'nothing'), '100 · nothing',
  'FAMILY-MUST-5: a member on excused days looks exactly like one with nothing left');
select is(pg_temp.seen((table fam), 6, 'must_left'), null, 'FAMILY-MUST-6: nothing while someone is paused');
select is(pg_temp.seen((table fam), 1, 'must_left'), null, 'FAMILY-MUST-7: not for yourself');
select is(pg_temp.seen((table fam), 7, 'must_left'), null, 'FAMILY-MUST-8: another family''s member isn''t listed');
select throws_ok($$ select private.family_must_left('fa110000-0000-4000-8000-0000000000a1', 'fa110000-0000-4000-8000-0000000000e2') $$,
  '42501', null, 'FAMILY-MUST-9: the count can''t be asked for directly');

-- The nudge says what is left, in general words.
select is(public.nudge_family_member('fa110000-0000-4000-8000-0000000000a1', 'fa110000-0000-4000-8000-0000000000e2'), 'sent', 'FAMILY-MUST-10: Ada can be nudged');
select is(public.nudge_family_member('fa110000-0000-4000-8000-0000000000a1', 'fa110000-0000-4000-8000-0000000000e4'), 'sent', 'FAMILY-MUST-11: and Chi');
reset role;
select is((select body from public.notifications where user_id = 'fa110000-0000-4000-8000-0000000000e2' and topic = 'buddy'),
  'Vee is checking on you. You have a non-negotiable left today.', 'FAMILY-MUST-12: Ada''s nudge says she has a non-negotiable left');
select is((select body from public.notifications where user_id = 'fa110000-0000-4000-8000-0000000000e4' and topic = 'buddy'),
  'Vee is checking on you. Open your day and tick one thing.', 'FAMILY-MUST-13: Chi''s nudge is the usual one');

-- Femi's own family sees it.
select pg_temp.act_as(7);
select is(pg_temp.seen(public.family_space('fa110000-0000-4000-8000-0000000000a1'), 7, 'must_left'), null, 'FAMILY-MUST-14: Femi doesn''t see his own');
reset role;

-- Once Ada ticks it, it goes.
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select space_id, id, owner_id, '2027-03-10', true, '2027-03-10 13:00+00', gen_random_uuid()
  from public.tasks where owner_id = 'fa110000-0000-4000-8000-0000000000e2' and must;
select pg_temp.act_as(1);
select is(pg_temp.seen(public.family_space('fa110000-0000-4000-8000-0000000000a1'), 2, 'pct') || ' · '
          || coalesce(pg_temp.seen(public.family_space('fa110000-0000-4000-8000-0000000000a1'), 2, 'must_left'), 'nothing'),
  '100 · nothing', 'FAMILY-MUST-15: ticked, it goes at once');
reset role;

-- Once the day locks (11pm in Lagos), nothing: the day is decided.
delete from public.task_days where task_id in (select id from public.tasks where owner_id = 'fa110000-0000-4000-8000-0000000000e2' and must);
select pg_temp.act_as(1);
select is(pg_temp.seen(public.family_space('fa110000-0000-4000-8000-0000000000a1'), 2, 'must_left'), '1', 'FAMILY-MUST-16: open again before the lock');
select set_config('wmt.test_now', '2027-03-10 22:05+00', true);
select is(pg_temp.seen(public.family_space('fa110000-0000-4000-8000-0000000000a1'), 2, 'must_left'), null, 'FAMILY-MUST-17: nothing once the lock has passed');
reset role;

select * from finish();
rollback;
