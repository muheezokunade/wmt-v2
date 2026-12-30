-- D-04: Close your day. Done when: a journal entry saves offline and syncs (one entry a day; a
-- retried or later save updates it; up to 14 days back). Also the gratitude streak, voice notes,
-- tomorrow's actions, and privacy: never admins; the family only when shared. u1 and u2 share a
-- family in Space J; a is an admin; x is another member. Own rows only (F-09 restore test).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(20);

insert into auth.users (id, email) values
  ('d4000000-0000-4000-8000-0000000000e1', 'd4-u1@example.test'),
  ('d4000000-0000-4000-8000-0000000000e2', 'd4-u2@example.test'),
  ('d4000000-0000-4000-8000-0000000000ea', 'd4-admin@example.test'),
  ('d4000000-0000-4000-8000-0000000000ef', 'd4-x@example.test');
insert into public.spaces (id, slug, name) values ('d4000000-0000-4000-8000-0000000000a1', 'd4-journal', 'Journal');
insert into public.space_settings (space_id) values ('d4000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role) values
  ('d4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e1', 'member'),
  ('d4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e2', 'member'),
  ('d4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000ea', 'admin'),
  ('d4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000ef', 'member');
insert into public.buddy_families (id, space_id, name) values ('d4000000-0000-4000-8000-0000000000f1', 'd4000000-0000-4000-8000-0000000000a1', 'Ihsan');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'd4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000f1', u, '2027-03-01'
  from unnest(array['d4000000-0000-4000-8000-0000000000e1', 'd4000000-0000-4000-8000-0000000000e2']::uuid[]) u;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d4000000-0000-4000-8000-0000000000b1', 'd4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers');
insert into public.tasks (space_id, owner_id, goal_id, title, anchor, at_time, must, effective_from) values
  ('d4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e1', 'd4000000-0000-4000-8000-0000000000b1', 'Walk', 'evening', null, false, '2027-03-01'),
  ('d4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e1', 'd4000000-0000-4000-8000-0000000000b1', 'Fajr', 'at_time', '05:24', true, '2027-03-01');
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('d4000000-0000-4000-8000-0000000000c1', 'd4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e1', 'journal_note', 'audio/webm', 1000, 58),
  ('d4000000-0000-4000-8000-0000000000c2', 'd4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 300),
  ('d4000000-0000-4000-8000-0000000000c3', 'd4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e1', 'donation_proof', 'image/jpeg', 1000, null);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.entry(p_day text, p_extra jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('space_id', 'd4000000-0000-4000-8000-0000000000a1', 'day', p_day, 'client_id', gen_random_uuid(),
    'mood', 4, 'gratitude', 'Praying Fajr with my father', 'reflection', 'A good day.', 'prompt', 'Where did my time go today?') || p_extra
$$;

select pg_temp.at('2027-03-10 20:30+00');   -- 9:30pm in Lagos
select pg_temp.act_as('d4000000-0000-4000-8000-0000000000e1');

-- Saving, and syncing later -----------------------------------------------------------------------
select is(public.save_journal_entry(pg_temp.entry('2027-03-10')), 1, 'tonight''s entry is saved: 1 day of gratitude');
select is(public.save_journal_entry(pg_temp.entry('2027-03-10', '{"mood": 5, "reflection": "Better than I thought."}')), 1,
  'saving again updates it');
select results_eq($$ select count(*)::int, max(mood)::int, max(reflection) from public.journal_entries where user_id = 'd4000000-0000-4000-8000-0000000000e1' $$,
  $$ values (1, 5, 'Better than I thought.') $$, 'one entry a day, with the latest words');
select lives_ok($$ select public.save_journal_entry(pg_temp.entry('2027-03-09')) $$, 'an entry written offline yesterday syncs today');
select lives_ok($$ select public.save_journal_entry(pg_temp.entry('2027-03-08')) $$, 'and the day before');
reset role;
select is(private.gratitude_streak('d4000000-0000-4000-8000-0000000000a1', 'd4000000-0000-4000-8000-0000000000e1'), 3,
  'three days in a row with gratitude');
select pg_temp.act_as('d4000000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.save_journal_entry(pg_temp.entry('2027-03-11')) $$, 'P0001', 'day_out_of_range', 'not for tomorrow');
select throws_ok($$ select public.save_journal_entry(pg_temp.entry('2027-02-20')) $$, 'P0001', 'day_out_of_range', 'nor more than 14 days back');

-- A voice reflection of up to 60 seconds ------------------------------------------------------------
select lives_ok($$ select public.save_journal_entry(pg_temp.entry('2027-03-10', '{"voice_file_id": "d4000000-0000-4000-8000-0000000000c1"}')) $$,
  'a voice reflection is attached');
select throws_ok($$ select public.save_journal_entry(pg_temp.entry('2027-03-10', '{"voice_file_id": "d4000000-0000-4000-8000-0000000000c2"}')) $$,
  'P0001', 'wrong_file', 'but not a missed-day voice note');

-- Tomorrow starts with ------------------------------------------------------------------------------
select results_eq($$ select title, must from public.tomorrow_actions('d4000000-0000-4000-8000-0000000000a1') $$,
  $$ values ('Fajr', true), ('Walk', false) $$, 'tomorrow''s actions, in time order');

-- Private by default; never admins; the family only when shared ------------------------------------------
select pg_temp.act_as('d4000000-0000-4000-8000-0000000000e2');
select is_empty($$ select 1 from public.journal_entries where user_id = 'd4000000-0000-4000-8000-0000000000e1' $$,
  'her family doesn''t see entries she didn''t share');
select is_empty($$ select 1 from public.files where id = 'd4000000-0000-4000-8000-0000000000c1' $$,
  'nor that entry''s voice note (the files Worker would answer 404)');
select pg_temp.act_as('d4000000-0000-4000-8000-0000000000ea');
select is_empty($$ select 1 from public.files where id = 'd4000000-0000-4000-8000-0000000000c1' $$,
  'an admin can''t get a journal voice note either');
select results_eq($$ select kind from public.files where id in ('d4000000-0000-4000-8000-0000000000c2', 'd4000000-0000-4000-8000-0000000000c3') order by kind $$,
  $$ values ('donation_proof'), ('reflection_note') $$, 'but still gets missed-day voice notes and donation proofs (A-01)');
select pg_temp.act_as('d4000000-0000-4000-8000-0000000000e1');
-- SECOND-CLOSE (#1064): she shares the saved entry with her family, with the form showing it (`seen`). Without that (no connection, or an
-- app from before it) the form can't show what's saved or who sees it, so a second save mustn't let more people see it.
select public.save_journal_entry(pg_temp.entry('2027-03-10', '{"share_with_family": true}') || jsonb_build_object('changed', '["share_with"]'::jsonb,
  'seen', (select jsonb_agg(client_id) from public.journal_entries where user_id = 'd4000000-0000-4000-8000-0000000000e1' and day = '2027-03-10')));
select pg_temp.act_as('d4000000-0000-4000-8000-0000000000e2');
select results_eq($$ select day from public.journal_entries where user_id = 'd4000000-0000-4000-8000-0000000000e1' $$,
  $$ values ('2027-03-10'::date) $$, 'her family sees the one she shared');
select results_eq($$ select id from public.files where id = 'd4000000-0000-4000-8000-0000000000c1' $$,
  $$ values ('d4000000-0000-4000-8000-0000000000c1'::uuid) $$, 'and can play its voice note');
select pg_temp.act_as('d4000000-0000-4000-8000-0000000000ea');
select is_empty($$ select 1 from public.journal_entries where user_id = 'd4000000-0000-4000-8000-0000000000e1' $$,
  'an admin never sees journal entries (C4)');
select is_empty($$ select 1 from public.files where id = 'd4000000-0000-4000-8000-0000000000c1' $$,
  'nor a shared one''s voice note');
select pg_temp.act_as('d4000000-0000-4000-8000-0000000000ef');
select is_empty($$ select 1 from public.journal_entries where user_id = 'd4000000-0000-4000-8000-0000000000e1' $$,
  'nor does anyone outside her family');

select * from finish();
rollback;
