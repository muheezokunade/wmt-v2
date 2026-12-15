-- F18-04: a pardon can still be granted after the buddy who asked for it deletes her account.
-- Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

insert into auth.users (id, email)
select ('f1804000-0000-4000-8000-0000000000' || s)::uuid, 'f18-04-' || s || '@example.test' from unnest(array['a1', 'b1', 'd1', 'd2', 'd3']) s;
update public.profiles set gender = 'sister', time_zone = 'UTC' where id::text like 'f1804000-%';
insert into public.spaces (id, slug, name) values ('f1804000-0000-4000-8000-000000000001', 'f18-04', 'F18-04, disposable');
insert into public.space_settings (space_id, standin_pardon, miss_reflection_note, miss_buddy_note)
values ('f1804000-0000-4000-8000-000000000001', true, false, false)
on conflict (space_id) do update set standin_pardon = true, miss_reflection_note = false, miss_buddy_note = false;
insert into public.memberships (space_id, user_id, created_at)
select 'f1804000-0000-4000-8000-000000000001', id, '2030-01-01' from auth.users where id::text like 'f1804000-%';
insert into public.buddy_families (id, space_id, name) values ('f1804000-0000-4000-8000-000000000002', 'f1804000-0000-4000-8000-000000000001', 'F18-04 fictional family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('f1804000-0000-4000-8000-000000000001', 'f1804000-0000-4000-8000-000000000002',
   'f1804000-0000-4000-8000-0000000000a1', 'f1804000-0000-4000-8000-0000000000b1', 'buddy', '2030-01-01');
insert into public.pardon_reviewers (space_id, user_id)
select 'f1804000-0000-4000-8000-000000000001', id from auth.users where id::text ~ '^f1804000-.*d[123]$';
-- A has one daily action she didn't tick on 10 Jan.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('f1804000-0000-4000-8000-000000000003', 'f1804000-0000-4000-8000-000000000001', 'f1804000-0000-4000-8000-0000000000a1', '2030-01-01', 'faith', 'F18-04 goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('f1804000-0000-4000-8000-000000000004', 'f1804000-0000-4000-8000-000000000001', 'f1804000-0000-4000-8000-0000000000a1',
   'f1804000-0000-4000-8000-000000000003', 'F18-04 action', '2030-01-01');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
values ('f1804000-0000-4000-8000-000000000001', 'f1804000-0000-4000-8000-0000000000a1', '2030-01-10', 'missed', 1, 0, 0);
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
values ('f1804000-0000-4000-8000-000000000001', 'f1804000-0000-4000-8000-0000000000b1', 10, 'F18-04 seed', 'seed');

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1804000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.req() returns uuid language sql as $$
  select id from public.pardon_requests where space_id = 'f1804000-0000-4000-8000-000000000001' $$;
grant execute on all functions in schema pg_temp to authenticated;

select set_config('wmt.test_now', '2030-01-11 09:00+00', true) is null;
select pg_temp.as_user('b1');
select public.request_pardon('f1804000-0000-4000-8000-000000000001', 'f1804000-0000-4000-8000-0000000000a1', '2030-01-10');
reset role;
-- B deletes her account (DEC-32) while the request is open.
delete from auth.users where id = 'f1804000-0000-4000-8000-0000000000b1';
select is((select requested_by from public.pardon_requests where id = pg_temp.req()), null::uuid,
  'F18-04: after B deletes her account the request has no requester');

select pg_temp.as_user('d1');
select is(public.vote_pardon(pg_temp.req(), true), 'open', 'F18-04: the first yes leaves it open');
reset role;
select pg_temp.as_user('d2');
select lives_ok(format('select public.vote_pardon(%L, true)', pg_temp.req()),
  'F18-04: the deciding yes vote goes through with no requester to pay');
reset role;
select is((select status from public.pardon_requests where id = pg_temp.req()), 'granted', 'F18-04: the pardon is granted');
select is((select status::text from public.day_results where user_id = 'f1804000-0000-4000-8000-0000000000a1' and day = '2030-01-10'),
  'pardoned', 'F18-04: A''s missed day is pardoned');
select is((select count(*)::int from public.coin_ledger where space_id = 'f1804000-0000-4000-8000-000000000001' and key like 'pardon:%:granted'), 0,
  'F18-04: no coins are paid to anyone in her place');

select * from finish();
rollback;
