-- CLEAR-SOME (Muheez, 23 Dec): an admin clears only what they choose of a missed day, and the rest stays owed. A and B are
-- buddies; O and P are admins. Lagos, lock 11pm (22:00Z). Synthetic; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(36);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('clear-some-' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(x), 'some-' || x || '@example.test' from unnest(array['a','b','o','p','z']) x;
update public.profiles set time_zone = 'Africa/Lagos', first_name = 'Member' from auth.users au where au.id = profiles.id and au.email like 'some-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('space'), 'clear-some', 'CLEAR-SOME, disposable');
insert into public.space_settings (space_id, miss_pledge_kobo) values (pg_temp.u('space'), 500000);
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.u('space'), pg_temp.u(x), (case when x in ('o','p') then 'admin' else 'member' end)::public.space_role, '2027-03-01 06:00+00' from unnest(array['a','b','o','p']) x;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('family'), pg_temp.u('space'), 'Some');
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
create function pg_temp.item(p text, p_day text, p_kind text) returns uuid language sql security definer as $$
  select id from public.miss_items where member_id = pg_temp.u(p) and day = p_day::date and kind::text = p_kind $$;
create function pg_temp.some(p text, p_day text, variadic p_kinds text[]) returns jsonb language sql as $$
  select public.clear_missed_items(pg_temp.u('space'), pg_temp.u(p), p_day::date, (select array_agg(pg_temp.item(p, p_day, k)) from unnest(p_kinds) k)) $$;
create function pg_temp.told(p text, p_day text) returns text language sql security definer as $$
  select string_agg(title || ': ' || body, ' | ' order by id_no) from (select title, body, row_number() over (order by created_at, length(dedupe_key) desc) id_no from public.notifications
   where user_id = pg_temp.u(p) and dedupe_key like 'miss-cleared:%:' || p_day || ':%') x $$;
create function pg_temp.blocks(p text) returns text language sql security definer as $$
  select coalesce(string_agg(kind::text, ', ' order by kind), 'nothing') from private.overdue_items(pg_temp.u('space'), pg_temp.u(p), private.rules_now()) $$;
create function pg_temp.close(p text, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.u('space'), pg_temp.u(p), p_day::date)::text $$;

-- A and the admin O miss the 9th; A misses the 10th too. It's 10am on the 10th: the voice notes are late, the donation isn't.
select set_config('wmt.test_now', '2027-03-09 22:01+00', true);
select is(pg_temp.close('a', '2027-03-09'), 'missed', 'setup: A misses the 9th');
select is(pg_temp.close('o', '2027-03-09'), 'missed', 'setup: O misses the 9th');
select set_config('wmt.test_now', '2027-03-10 09:00+00', true);
select is((select count(*)::int from pg_proc where proname = 'clear_missed_items'), 1, 'one function, not two');

-- Refused, and nothing is cleared.
select pg_temp.act_as('a');
select throws_ok($$ select pg_temp.some('a', '2027-03-09', 'donation') $$, '42501', 'not_allowed', 'a member can''t clear part of their own');
select pg_temp.act_as('o');
select throws_ok($$ select public.clear_missed_items(pg_temp.u('space'), pg_temp.u('a'), '2027-03-09', array[pg_temp.item('a', '2027-03-09', 'donation'), pg_temp.item('o', '2027-03-09', 'donation')]) $$,
  'P0001', 'wrong_items', 'another member''s item among them is refused');
select throws_ok($$ select public.clear_missed_items(pg_temp.u('space'), pg_temp.u('a'), '2027-03-08', array[pg_temp.item('a', '2027-03-09', 'donation')]) $$, 'P0001', 'wrong_items', 'nor one of another day');
select throws_ok($$ select public.clear_missed_items(pg_temp.u('space'), pg_temp.u('a'), '2027-03-09', array[gen_random_uuid()]) $$, 'P0001', 'wrong_items', 'nor one that isn''t there');
select throws_ok($$ select public.clear_missed_items(pg_temp.u('space'), pg_temp.u('a'), '2027-03-09', array[pg_temp.item('a', '2027-03-09', 'donation'), null]) $$, 'P0001', 'wrong_items', 'nor an empty one');
select throws_ok($$ select public.clear_missed_items(pg_temp.u('space'), pg_temp.u('a'), '2027-03-09', '{}') $$, 'P0001', 'wrong_items', 'and none chosen never means all');
select throws_ok($$ select public.clear_missed_items(pg_temp.u('other'), pg_temp.u('a'), '2027-03-09', array[pg_temp.item('a', '2027-03-09', 'donation')]) $$, '42501', 'not_allowed', 'nor through a group they don''t run');
reset role;
select is(pg_temp.items('a', '2027-03-09'), 'reflection_note open, buddy_note open, donation open', 'after all that, everything is still owed');

-- Only the voice note, which is late. The donation stays, and isn't late.
select is(pg_temp.blocks('a'), 'reflection_note', 'A''s ticking is paused by the voice note');
select pg_temp.act_as('o');
select is(pg_temp.some('a', '2027-03-09', 'reflection_note'), '{"cleared": 1, "kept_own": 0}'::jsonb, 'one of three is cleared');
select throws_ok($$ select pg_temp.some('a', '2027-03-09', 'reflection_note') $$, 'P0001', 'nothing_owed', 'the same one again changes nothing');
reset role;
select is(pg_temp.items('a', '2027-03-09'), 'reflection_note void, buddy_note open, donation open', 'the other two are still owed');
select is(pg_temp.blocks('a'), 'nothing', 'and A can tick');
select is(pg_temp.blocks('b'), 'buddy_note', 'B''s own note still pauses B');
select is(pg_temp.told('a', '2027-03-09'), 'Voice note cleared for Tue 9 Mar: Still owed: your ₦5,000 donation, by 11pm Fri 12 Mar.', 'A is told what is cleared and what isn''t');
select is(pg_temp.told('b', '2027-03-09'), null, 'B, whose note wasn''t cleared, is told nothing');
select is(pg_temp.close('a', '2027-03-09'), 'missed', 'the day closes again, still missed');
select is(pg_temp.items('a', '2027-03-09'), 'reflection_note void, buddy_note open, donation open', 'and doesn''t ask for the cleared one again');

-- The donation later, by another admin: now A owes nothing, and hears it once.
select pg_temp.act_as('p');
select is(pg_temp.some('a', '2027-03-09', 'donation'), '{"cleared": 1, "kept_own": 0}'::jsonb, 'another admin clears the donation later');
reset role;
select is(pg_temp.told('a', '2027-03-09'), 'Voice note cleared for Tue 9 Mar: Still owed: your ₦5,000 donation, by 11pm Fri 12 Mar. | Cleared by an admin: You no longer owe anything for the missed day on Tue 9 Mar.',
  'A gets a second notice of its own, and only now "you no longer owe anything"');
select pg_temp.act_as('p');
select is(pg_temp.some('a', '2027-03-09', 'buddy_note'), '{"cleared": 1, "kept_own": 0}'::jsonb, 'then B''s note');
reset role;
select is(pg_temp.told('b', '2027-03-09'), 'Voice note cleared for Tue 9 Mar: You no longer owe it. It was for your buddy''s missed day.', 'B is told');
select is((select count(*)::int || ' by ' || count(distinct actor_id) from public.audit_log where space_id = pg_temp.u('space') and action = 'miss_item.cleared'), '3 by 2', 'one audit row each, with who');

-- The other way round, with the voice note late, and then sent while the sheet was open.
select set_config('wmt.test_now', '2027-03-10 22:01+00', true);
select is(pg_temp.close('a', '2027-03-10'), 'missed', 'A misses the 10th');
select set_config('wmt.test_now', '2027-03-11 09:00+00', true);
select pg_temp.act_as('o');
select is(pg_temp.some('a', '2027-03-10', 'donation'), '{"cleared": 1, "kept_own": 0}'::jsonb, 'only the donation is cleared');
reset role;
select is(pg_temp.told('a', '2027-03-10'), '₦5,000 donation cleared for Wed 10 Mar: Still owed: your voice note. It''s late, so ticking stays paused until it''s done.', 'and A is told ticking stays paused');
select is(pg_temp.blocks('a'), 'reflection_note', 'which it does');
update public.miss_items set status = 'submitted', submitted_at = private.rules_now(), submitted_via = 'app' where id = pg_temp.item('a', '2027-03-10', 'reflection_note');
select pg_temp.act_as('o');
select is(pg_temp.some('a', '2027-03-10', 'reflection_note', 'buddy_note'), '{"cleared": 2, "kept_own": 0}'::jsonb, 'A sends the note while the sheet is open, and the admin clears it');
reset role;
select is(pg_temp.items('a', '2027-03-10'), 'reflection_note confirmed, buddy_note void, donation void', 'what was sent is confirmed, not cancelled');

-- What is with an admin already isn't "still owed".
select set_config('wmt.test_now', '2027-03-11 22:01+00', true);
select is(pg_temp.close('a', '2027-03-11'), 'missed', 'A misses the 11th');
update public.miss_items set status = 'submitted', submitted_at = private.rules_now(), submitted_via = 'app' where id = pg_temp.item('a', '2027-03-11', 'reflection_note');
select pg_temp.act_as('o');
select pg_temp.some('a', '2027-03-11', 'donation');
reset role;
select is(pg_temp.told('a', '2027-03-11'), '₦5,000 donation cleared for Thu 11 Mar: Your voice note is with an admin to check.', 'a note already sent is waiting, not owed');

-- Never the admin's own, chosen or not; and the app that is live when this runs sends no list.
select pg_temp.act_as('o');
select throws_ok($$ select pg_temp.some('o', '2027-03-09', 'donation') $$, 'P0001', 'own_item', 'an admin can''t clear part of their own either');
select pg_temp.act_as('p');
select is(public.clear_missed_items(p_space => pg_temp.u('space'), p_member => pg_temp.u('o'), p_day => '2027-03-09'), '{"cleared": 2, "kept_own": 0}'::jsonb, 'with no list, everything, as before');
select * from finish();
rollback;
