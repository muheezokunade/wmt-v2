-- CLEAR-OWED (Muheez, 22 Dec): an admin clears what a missed day asks for before anybody has sent anything, and it stays
-- cleared. A and B are buddies; O and P are admins; Z is in no group. Lagos, lock 11pm (22:00Z). Synthetic; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(25);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('clear-owed-' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(x), 'clear-' || x || '@example.test' from unnest(array['a','b','o','p','z']) x;
update public.profiles set time_zone = 'Africa/Lagos', first_name = 'Member' from auth.users au where au.id = profiles.id and au.email like 'clear-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('space'), 'clear-owed', 'CLEAR-OWED, disposable');
insert into public.space_settings (space_id, miss_pledge_kobo) values (pg_temp.u('space'), 500000);
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.u('space'), pg_temp.u(x), (case when x in ('o','p') then 'admin' else 'member' end)::public.space_role, '2027-03-01 06:00+00' from unnest(array['a','b','o','p']) x;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('family'), pg_temp.u('space'), 'Clear');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values (pg_temp.u('space'), pg_temp.u('family'), least(pg_temp.u('a'), pg_temp.u('b')), greatest(pg_temp.u('a'), pg_temp.u('b')), 'buddy', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.u('goal-' || x), pg_temp.u('space'), pg_temp.u(x), '2027-03-01', 'faith', 'Goal', 30, 'days' from unnest(array['a','o']) x;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.u('task-' || x), pg_temp.u('space'), pg_temp.u(x), pg_temp.u('goal-' || x), 'Read', '2027-03-09' from unnest(array['a','o']) x;

create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.items(p text, p_day text) returns text language sql security definer as $$
  select string_agg(kind || ' ' || status, ', ' order by kind) from public.miss_items where member_id = pg_temp.u(p) and day = p_day::date $$;
create function pg_temp.clear(p text, p_day text) returns jsonb language sql as $$
  select public.clear_missed_items(pg_temp.u('space'), pg_temp.u(p), p_day::date) $$;
create function pg_temp.close(p text, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.u('space'), pg_temp.u(p), p_day::date)::text $$;

-- A and the admin O miss the 9th.
select set_config('wmt.test_now', '2027-03-09 22:01+00', true);
select is(pg_temp.close('a', '2027-03-09'), 'missed', 'setup: A misses the 9th');
select is(pg_temp.close('o', '2027-03-09'), 'missed', 'setup: O misses the 9th');
select is(pg_temp.items('a', '2027-03-09'), 'reflection_note open, buddy_note open, donation open', 'setup: A''s day asks for three things');
select set_config('wmt.test_now', '2027-03-10 09:00+00', true);
select is((select count(*)::int from private.overdue_items(pg_temp.u('space'), pg_temp.u('a'), '2027-03-10 09:00+00')), 1, 'setup: A''s note is overdue, so ticking is blocked');
select is((select count(*)::int from private.overdue_items(pg_temp.u('space'), pg_temp.u('b'), '2027-03-10 09:00+00')), 1, 'setup: so is B''s buddy note');

-- Who may.
select pg_temp.act_as('a');
select throws_ok($$ select pg_temp.clear('a', '2027-03-09') $$, '42501', 'not_allowed', 'a member can''t clear their own');
select pg_temp.act_as('b');
select throws_ok($$ select pg_temp.clear('a', '2027-03-09') $$, '42501', 'not_allowed', 'nor can the buddy');
select pg_temp.act_as('z');
select throws_ok($$ select pg_temp.clear('a', '2027-03-09') $$, '42501', 'not_allowed', 'nor someone outside the group');
select pg_temp.act_as('o');
select throws_ok($$ select pg_temp.clear('o', '2027-03-09') $$, 'P0001', 'own_item', 'an admin can''t clear their own');
select throws_ok($$ select pg_temp.clear('a', '2027-03-08') $$, 'P0001', 'nothing_owed', 'a day that owes nothing says so');

-- Nobody has sent anything.
select is(pg_temp.clear('a', '2027-03-09'), '{"cleared": 3, "kept_own": 0}'::jsonb, 'an admin clears all three before anybody has sent anything');
select throws_ok($$ select pg_temp.clear('a', '2027-03-09') $$, 'P0001', 'nothing_owed', 'a second tap changes nothing');
reset role;
select is(pg_temp.items('a', '2027-03-09'), 'reflection_note void, buddy_note void, donation void', 'they are cancelled');
select is((select count(*)::int from public.miss_items i, private.overdue_items(i.space_id, i.owner_id, '2027-03-14 09:00+00') x where i.member_id = pg_temp.u('a')), 0, 'nothing blocks A or B, now or later');
select is((select status::text from public.day_results where user_id = pg_temp.u('a') and day = '2027-03-09'), 'missed', 'the day still counts as missed');
select is((select count(*)::int from public.audit_log where space_id = pg_temp.u('space') and action = 'miss_item.cleared' and actor_id = pg_temp.u('o')), 3, 'each is in the audit log, with who');
select is((select string_agg(distinct title, ',') || ' ' || count(*) from public.notifications where space_id = pg_temp.u('space') and dedupe_key like 'miss-cleared:%'), 'Cleared by an admin,Voice note cleared for Tue 9 Mar 2', 'A and B are told once each');
select is(pg_temp.close('a', '2027-03-09'), 'missed', 'the day closes again, still missed');
select is(pg_temp.items('a', '2027-03-09'), 'reflection_note void, buddy_note void, donation void', 'and asks for nothing again');

-- One sent, one paid with coins, one not sent.
select set_config('wmt.test_now', '2027-03-10 22:01+00', true);
select is(pg_temp.close('a', '2027-03-10'), 'missed', 'A misses the 10th');
update public.miss_items set status = 'submitted', submitted_at = now(), submitted_via = 'whatsapp' where member_id = pg_temp.u('a') and day = '2027-03-10' and kind = 'reflection_note';
update public.miss_items set status = 'bailed_out', bailed_at = now() where member_id = pg_temp.u('a') and day = '2027-03-10' and kind = 'donation';
select pg_temp.act_as('p');
select is(pg_temp.clear('a', '2027-03-10'), '{"cleared": 2, "kept_own": 0}'::jsonb, 'what was sent is settled too');
reset role;
select is(pg_temp.items('a', '2027-03-10'), 'reflection_note confirmed, buddy_note void, donation bailed_out', 'sent is confirmed, not sent is cancelled, paid with coins stays paid');
select is((select confirmed_by from public.miss_items where member_id = pg_temp.u('a') and day = '2027-03-10' and kind = 'reflection_note'), pg_temp.u('p'), 'confirmed by that admin');

-- What the app itself cancels can still be asked for again.
update public.miss_items set status = 'void', voided_at = now() where member_id = pg_temp.u('o') and day = '2027-03-09';
select is(pg_temp.close('o', '2027-03-09'), 'missed', 'a day nobody cleared closes again');
select is(pg_temp.items('o', '2027-03-09'), 'reflection_note open, donation open', 'and asks as before');
select * from finish();
rollback;
