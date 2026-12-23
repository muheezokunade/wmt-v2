-- WHY-MISSED (#27, 23 Dec): the morning after, my_day's yesterday says why the day was missed, and the admins' list of
-- missed days says the same word. Never which action. Five actions, the first a MUST. Own rows only (8d5*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('8d500000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.sp(n int) returns uuid language sql as $$ select ('8d500000-0000-4000-8000-0000000000a' || n)::uuid $$;
create function pg_temp.act(n int, aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', aal)::text, true);
  execute 'set local role authenticated';
end $$;
-- 1 owns both groups; 2 is a member of the first (the MUST rule on), 3 of the second (off).
insert into auth.users (id, email) select pg_temp.u(n), 'why-missed-' || n || '@example.test' from generate_series(1, 3) n;
update public.profiles set time_zone = 'UTC', first_name = 'Synth' || right(id::text, 1) where id::text like '8d500000-%';
insert into public.spaces (id, slug, name) values (pg_temp.sp(1), 'why-missed-1', 'MUST rule on'), (pg_temp.sp(2), 'why-missed-2', 'MUST rule off');
insert into public.space_settings (space_id, non_negotiable_miss_is_missed_day, miss_reflection_note, miss_buddy_note)
values (pg_temp.sp(1), true, false, false), (pg_temp.sp(2), false, false, false);
insert into public.memberships (space_id, user_id, role, created_at) values
  (pg_temp.sp(1), pg_temp.u(1), 'owner', '2027-03-09 12:00+00'), (pg_temp.sp(2), pg_temp.u(1), 'owner', '2027-03-09 12:00+00'),
  (pg_temp.sp(1), pg_temp.u(2), 'member', '2027-03-09 12:00+00'), (pg_temp.sp(2), pg_temp.u(3), 'member', '2027-03-09 12:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('8d500000-0000-4000-8000-0000000000b' || n)::uuid, pg_temp.sp(n), pg_temp.u(n + 1), '2027-03-01', 'faith', 'Goal', 30, 'days' from generate_series(1, 2) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('8d500000-0000-4000-8000-000000000c' || s || n)::uuid, pg_temp.sp(s), pg_temp.u(s + 1), ('8d500000-0000-4000-8000-0000000000b' || s)::uuid,
       'Secret action ' || n, n = 1, '2027-03-10' from generate_series(1, 2) s, generate_series(1, 5) n;

-- The member of group n ticks these during a day, which then closes; what my_day says the morning after.
create function pg_temp.next_morning(n int, p_day date, p_ticks int[]) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform set_config('wmt.test_now', p_day || ' 12:00+00', true);
  perform pg_temp.act(n + 1);
  perform public.set_task_done(('8d500000-0000-4000-8000-000000000c' || n || t)::uuid, p_day, true, gen_random_uuid(), null) from unnest(p_ticks) t;
  execute 'reset role';
  perform set_config('wmt.test_now', p_day || ' 23:05+00', true);
  perform private.close_member_day(pg_temp.sp(n), pg_temp.u(n + 1), p_day);
  perform set_config('wmt.test_now', (p_day + 1) || ' 08:00+00', true);
  perform pg_temp.act(n + 1);
  v := public.my_day(pg_temp.sp(n)) -> 'yesterday';
  execute 'reset role';
  return v;
end $$;
create function pg_temp.admin_reads(n int) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(1);
  select string_agg(concat_ws(' ', d ->> 'day', d ->> 'pct', d ->> 'reason'), ', ' order by d ->> 'day') into v
    from jsonb_array_elements(public.missed_days_for_admin(pg_temp.sp(n)) -> 'missed') d;
  execute 'reset role';
  return v;
end $$;

select is(pg_temp.next_morning(1, '2027-03-10', '{2,3,4,5}'), '{"status":"missed","pct":80,"reason":"must"}'::jsonb, 'exactly 80% with the MUST left open: the next morning says it was the MUST');
select is(pg_temp.next_morning(1, '2027-03-11', '{1,2,3}'), '{"status":"missed","pct":60,"reason":"under"}'::jsonb, 'under 80% with the MUST done: it was the %');
select is(pg_temp.next_morning(1, '2027-03-12', '{1,2,3,4}'), '{"status":"met","pct":80,"reason":null}'::jsonb, 'a day that counted has no reason');
insert into public.miss_items (space_id, owner_id, member_id, day, kind, status, min_seconds, due_at)
values (pg_temp.sp(1), pg_temp.u(2), pg_temp.u(2), '2027-03-10', 'reflection_note', 'open', 300, '2027-03-13 20:00+00');
select is(pg_temp.next_morning(1, '2027-03-13', '{1,2,3,4,5}'), '{"status":"missed","pct":100,"reason":"overdue"}'::jsonb, 'everything done but something overdue at the lock: it was that');
select is(pg_temp.next_morning(2, '2027-03-10', '{2,3,4}'), '{"status":"missed","pct":60,"reason":"under"}'::jsonb, 'where the MUST rule is off, it is only ever the %');

select is(pg_temp.admin_reads(1), '2027-03-10 80 must, 2027-03-11 60 under, 2027-03-13 100 overdue', 'an admin reads the same words');
select is(pg_temp.admin_reads(2), '2027-03-10 60 under', 'and under, not the MUST, where the rule is off');
select pg_temp.act(1);
select unalike(public.missed_days_for_admin(pg_temp.sp(1))::text, '%Secret action%', 'and never which action');
reset role;
select pg_temp.act(1, 'aal1');
select throws_ok($$ select public.missed_days_for_admin(pg_temp.sp(1)) $$, '42501', 'not_allowed', 'an owner without the second step reads nothing');
reset role;
select pg_temp.act(2);
select throws_ok($$ select public.missed_days_for_admin(pg_temp.sp(1)) $$, '42501', 'not_allowed', 'nor does a member');
reset role;
select ok(not has_function_privilege('authenticated', 'private.missed_reason(public.day_results)', 'execute'), 'the helper stays closed to signed-in people');
select ok(not has_function_privilege('anon', 'public.missed_days_for_admin(uuid)', 'execute') and not has_function_privilege('anon', 'public.my_day(uuid)', 'execute'), 'and both reads to anyone signed out');

select * from finish();
rollback;
