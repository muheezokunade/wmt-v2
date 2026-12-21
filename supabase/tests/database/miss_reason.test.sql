-- MISS-REASON (second audit, #27, 22 Dec): once the day has closed, Today says why it was missed, as the close
-- decided it: something overdue at the lock, else a MUST left undone, else under the Space's standard. Five actions
-- each, the first a MUST. Space a1 has the MUST rule on (the default); a2 has it off.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email) values
  ('8d400000-0000-4000-8000-0000000000e1', 'miss-reason-1@example.test'), ('8d400000-0000-4000-8000-0000000000e2', 'miss-reason-2@example.test');
update public.profiles set time_zone = 'UTC' where id::text like '8d400000-%';
insert into public.spaces (id, slug, name) values
  ('8d400000-0000-4000-8000-0000000000a1', 'miss-reason-1', 'MUST rule on'), ('8d400000-0000-4000-8000-0000000000a2', 'miss-reason-2', 'MUST rule off');
insert into public.space_settings (space_id, non_negotiable_miss_is_missed_day, miss_reflection_note, miss_buddy_note) values
  ('8d400000-0000-4000-8000-0000000000a1', true, false, false), ('8d400000-0000-4000-8000-0000000000a2', false, false, false);
insert into public.memberships (space_id, user_id, created_at)
select ('8d400000-0000-4000-8000-0000000000a' || n)::uuid, ('8d400000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-09 12:00+00' from generate_series(1, 2) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('8d400000-0000-4000-8000-0000000000b' || n)::uuid, ('8d400000-0000-4000-8000-0000000000a' || n)::uuid,
       ('8d400000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-01', 'faith', 'Goal', 30, 'days' from generate_series(1, 2) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('8d400000-0000-4000-8000-000000000c' || s || n)::uuid, ('8d400000-0000-4000-8000-0000000000a' || s)::uuid,
       ('8d400000-0000-4000-8000-0000000000e' || s)::uuid, ('8d400000-0000-4000-8000-0000000000b' || s)::uuid, 'Action ' || n, n = 1, '2027-03-10'
  from generate_series(1, 2) s, generate_series(1, 5) n;

create function pg_temp.act_as(p_n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '8d400000-0000-4000-8000-0000000000e' || p_n, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- Member n ticks these actions during a day; the day closes at its lock; what my_day then says.
create function pg_temp.result(p_n int, p_day date, p_ticks int[]) returns jsonb language plpgsql as $$
declare
  v_space uuid := ('8d400000-0000-4000-8000-0000000000a' || p_n)::uuid;
  v_result jsonb;
begin
  perform set_config('wmt.test_now', p_day || ' 12:00+00', true);
  perform pg_temp.act_as(p_n);
  perform public.set_task_done(('8d400000-0000-4000-8000-000000000c' || p_n || t)::uuid, p_day, true, gen_random_uuid(), null) from unnest(p_ticks) t;
  execute 'reset role';
  perform set_config('wmt.test_now', p_day || ' 23:05+00', true);
  perform private.close_member_day(v_space, ('8d400000-0000-4000-8000-0000000000e' || p_n)::uuid, p_day);
  perform pg_temp.act_as(p_n);
  v_result := public.my_day(v_space) -> 'result';
  execute 'reset role';
  return v_result;
end $$;

select is(pg_temp.result(1, '2027-03-10', '{2,3,4,5}'), '{"status":"missed","pct":80,"reason":"must"}'::jsonb,
  'MISS-REASON-1: exactly 80% with the MUST left undone: missed because of the MUST');
select is(pg_temp.result(1, '2027-03-11', '{1,2,3}'), '{"status":"missed","pct":60,"reason":"under"}'::jsonb,
  'MISS-REASON-2: 60% with the MUST done: missed because it''s under the standard');
select is(pg_temp.result(1, '2027-03-12', '{2,3}') ->> 'reason', 'must', 'MISS-REASON-3: under and the MUST undone: the MUST, which the close checks first');
select is(pg_temp.result(1, '2027-03-13', '{1,2,3,4}'), '{"status":"met","pct":80,"reason":null}'::jsonb, 'MISS-REASON-4: a day that counts has no reason');
select is(pg_temp.result(2, '2027-03-10', '{2,3}') ->> 'reason', 'under', 'MISS-REASON-5: with the MUST rule off, it''s only ever the %');
-- Overdue at the lock (DEC-21): a missed-day item from the 10th, still open and past due when the 14th locks.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, status, min_seconds, due_at)
values ('8d400000-0000-4000-8000-0000000000a1', '8d400000-0000-4000-8000-0000000000e1', '8d400000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note', 'open', 300, '2027-03-14 20:00+00');
select is(pg_temp.result(1, '2027-03-14', '{1,2,3,4,5}'), '{"status":"missed","pct":100,"reason":"overdue"}'::jsonb,
  'MISS-REASON-6: all five done but something overdue at the lock: missed because of that');
select ok(not has_function_privilege('authenticated', 'private.missed_reason(public.day_results)', 'execute'), 'MISS-REASON-7: members can''t call the helper');

select * from finish();
rollback;
