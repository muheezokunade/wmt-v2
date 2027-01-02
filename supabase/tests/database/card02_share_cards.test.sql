-- CARD-02: what the new share cards may show, and who can see it (20270221740000_card02_share_cards.sql).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(52);
-- The restore test runs this on a copy of a live group too, where the switch may be on. Only then is "made switched off" skipped: a fresh database still
-- checks it, because it has no people. Rolls back.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'more_share_cards';

-- A: Aisha Bello (me), Bilqis, Cada (in my family, no consent), Dina (other family). O owns Space 1. Z is only in Space 2.
insert into auth.users (id, email) select ('ca020000-0000-4000-8000-0000000000' || n)::uuid, 'card02-' || n || '@example.test'
  from unnest(array['0a','0b','0c','0d','0e','0f']) n;
create function pg_temp.u(n text) returns uuid language sql immutable as $$ select ('ca020000-0000-4000-8000-0000000000' || n)::uuid $$;
create function pg_temp.s(n int) returns uuid language sql immutable as $$ select ('ca02000' || n || '-0000-4000-8000-000000000000')::uuid $$;
update public.profiles set first_name = v.name, gender = 'sister', time_zone = 'Africa/Lagos'
  from (values ('0a','Aisha Bello'),('0b','Bilqis Okafor'),('0c','Cada'),('0d','Dina'),('0e','Owner'),('0f','Zed')) v(n, name)
 where id = pg_temp.u(v.n);
insert into public.spaces (id, slug, name) values (pg_temp.s(1), 'card02-one', 'Card One'), (pg_temp.s(2), 'card02-two', 'Card Two');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values
  (pg_temp.s(1), 'Africa/Lagos', false), (pg_temp.s(2), 'Africa/Lagos', false);
insert into public.memberships (space_id, user_id, role, family_visibility_at) values
  (pg_temp.s(1), pg_temp.u('0a'), 'member', now()), (pg_temp.s(1), pg_temp.u('0b'), 'member', now()),
  (pg_temp.s(1), pg_temp.u('0c'), 'member', null),  (pg_temp.s(1), pg_temp.u('0d'), 'member', now()),
  (pg_temp.s(1), pg_temp.u('0e'), 'owner', now()),  (pg_temp.s(2), pg_temp.u('0a'), 'member', now()),
  (pg_temp.s(2), pg_temp.u('0f'), 'owner', now());

create function pg_temp.act_as(n text) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true) $$;
create function pg_temp.cards(s int default 1) returns jsonb language sql as $$ select public.my_share_cards(pg_temp.s(s)) $$;
grant execute on all functions in schema pg_temp to authenticated;
create function pg_temp.at(t text) returns void language sql as $$ select set_config('wmt.test_now', t, true) $$;

-- Off by default ------------------------------------------------------------------------------------------
select case when current_setting('wmt.live_on') = 'true' then skip('card02_share_cards: more_share_cards has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'more_share_cards'), false, 'The cards start switched off') end;
update public.platform_flags set enabled = false where key = 'more_share_cards';
select pg_temp.at('2026-12-17T12:00:00Z'); -- a Thursday
select pg_temp.act_as('0a');
set local role authenticated;
select is(pg_temp.cards(), '{"on": false, "worship_hidden": false}'::jsonb, 'Off: the read gives nothing but the switch');
-- Design 2 (Muheez, 22 Dec): year goals don't wait for the switch; only their card does.
select lives_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, '[{"title": "Finish the Quran twice", "pillar": "faith"}]') $$, 'Off: year goals can still be saved');
select is((select count(*)::int from public.year_goals where year = 2027), 1, 'Off: and she reads them back');
select lives_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, '[]') $$, 'Off: and clears them');
reset role;
update public.platform_flags set enabled = true where key = 'more_share_cards';

-- Who may call ------------------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.my_share_cards(uuid)', 'execute'), 'Signed out: no share card read');
select ok(not has_function_privilege('anon', 'public.save_year_goals(uuid, integer, jsonb)', 'execute'), 'Signed out: no saving');
select ok(not has_table_privilege('authenticated', 'public.year_goals', 'insert, update, delete'), 'Year goals are written only through the function');
select pg_temp.act_as('0f');
set local role authenticated;
select throws_ok($$ select pg_temp.cards(1) $$, '42501', 'not_a_member', 'Another Space: refused');
select throws_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, '[]') $$, '42501', 'not_a_member', 'Another Space: no saving there');

-- Year goals ------------------------------------------------------------------------------------------
select pg_temp.act_as('0a');
select lives_ok($$ select public.save_year_goals(pg_temp.s(1), 2027,
  '[{"title":"  Finish the Qur''an twice ","pillar":"faith"},{"title":"Walk 6,000 steps every day","pillar":"health"}]') $$, 'Two goals are saved');
select is((select array_agg(position || ' ' || pillar || ' ' || title order by position) from public.year_goals where year = 2027),
  array['1 faith Finish the Qur''an twice', '2 health Walk 6,000 steps every day'], 'In order, with the spaces trimmed');
select lives_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, '[{"title":"Learn data analysis","pillar":"learning"}]') $$, 'Saving again');
select is((select array_agg(title) from public.year_goals), array['Learn data analysis'], 'replaces the whole list');
select lives_ok($$ select public.save_year_goals(pg_temp.s(2), 2027, '[{"title":"Only in Space two","pillar":"work"}]') $$, 'The other Space has its own list');
select is((select array_agg(title) from public.year_goals where space_id = pg_temp.s(1)), array['Learn data analysis'], 'and leaves this one alone');
select throws_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, (select jsonb_agg('{"title":"Goal","pillar":"work"}'::jsonb) from generate_series(1, 6))) $$,
  '22023', 'invalid_goals', 'Six goals: refused');
select lives_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, (select jsonb_agg('{"title":"Goal","pillar":"work"}'::jsonb) from generate_series(1, 5))) $$,
  'Five goals: fine');
select throws_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, '[{"title":" x ","pillar":"work"}]') $$, '22023', 'invalid_goals', 'A title that is too short: refused');
select throws_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, jsonb_build_array(jsonb_build_object('title', repeat('a', 81), 'pillar', 'work'))) $$,
  '22023', 'invalid_goals', 'A title over 80 letters: refused');
select throws_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, '[{"title":"Goal","pillar":"money"}]') $$, '22023', 'invalid_goals', 'An unknown pillar: refused');
select throws_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, '["Goal"]') $$, '22023', 'invalid_goals', 'Not a goal: refused');
select throws_ok($$ select public.save_year_goals(pg_temp.s(1), 2027, '{}') $$, '22023', 'invalid_goals', 'Not a list: refused');
select throws_ok($$ select public.save_year_goals(pg_temp.s(1), 2029, '[]') $$, '22023', 'invalid_year', 'A year too far ahead: refused');
select is((select count(*)::int from public.year_goals where space_id = pg_temp.s(1)), 5, 'A refused save changes nothing');
select throws_ok($$ insert into public.year_goals values (pg_temp.s(1), pg_temp.u('0a'), 2027, 5, 'work', 'Straight in') $$, '42501', null, 'No writing to the table directly');
select ok(public.export_my_data()::text like '%Only in Space two%', 'Her download has her year goals');
select pg_temp.act_as('0b');
select is((select count(*)::int from public.year_goals), 0, 'Her family can''t read them');
select pg_temp.act_as('0e');
select is((select count(*)::int from public.year_goals), 0, 'Nor can the Space''s owner');

-- Khatm ------------------------------------------------------------------------------------------
reset role;
insert into public.quran_profiles (space_id, user_id, start_page) values (pg_temp.s(1), pg_temp.u('0a'), 301);
insert into public.quran_reading_days (space_id, user_id, day, pages) values
  (pg_temp.s(1), pg_temp.u('0a'), '2026-12-01', 200), (pg_temp.s(1), pg_temp.u('0a'), '2026-12-10', 103);
select pg_temp.act_as('0a');
set local role authenticated;
select is(pg_temp.cards() -> 'khatm', 'null'::jsonb, 'On page 604 and not past it: no khatm card');
reset role;
insert into public.quran_reading_days (space_id, user_id, day, pages) values (pg_temp.s(1), pg_temp.u('0a'), '2026-12-12', 1), (pg_temp.s(1), pg_temp.u('0a'), '2026-12-15', 20);
set local role authenticated;
select is(pg_temp.cards() -> 'khatm' ->> 'finished_on', '2026-12-12', 'The day page 604 was read, not the last day of reading');
select is(pg_temp.cards() -> 'khatm' -> 'days', 'null'::jsonb, 'Begun on page 301: how long it took isn''t claimed');
reset role;
update public.quran_profiles set start_page = 1 where user_id = pg_temp.u('0a');
update public.quran_reading_days set pages = pages + 300 where user_id = pg_temp.u('0a') and day = '2026-12-01';
set local role authenticated;
select is(pg_temp.cards() -> 'khatm', '{"finished_on":"2026-12-12","days":12}'::jsonb, 'Begun on page 1: the first day to the last');
reset role;
insert into public.quran_reading_days (space_id, user_id, day, pages) values (pg_temp.s(1), pg_temp.u('0a'), '2026-12-17', 600);
set local role authenticated;
select is(pg_temp.cards() -> 'khatm', '{"finished_on":"2026-12-17","days":3}'::jsonb, 'A second khatm counts from where the first one ended');
reset role;
delete from public.quran_reading_days where user_id = pg_temp.u('0a') and day = '2026-12-17';
set local role authenticated;
select is(pg_temp.cards(2) -> 'khatm', 'null'::jsonb, 'Only in the Space it was read in');
select pg_temp.at('2026-12-25T12:00:00Z');
select is(pg_temp.cards() -> 'khatm' ->> 'finished_on', '2026-12-12', 'Offered for 14 days');
select pg_temp.at('2026-12-26T12:00:00Z');
select is(pg_temp.cards() -> 'khatm', 'null'::jsonb, 'and then no more');
select pg_temp.at('2026-12-17T12:00:00Z');
select lives_ok($$ update public.profiles set worship_cards_hidden = true where id = pg_temp.u('0a') $$, 'She can switch worship cards off');
select ok((pg_temp.cards() ->> 'worship_hidden')::boolean and pg_temp.cards() -> 'khatm' = 'null'::jsonb, 'Then no khatm card is offered');
select pg_temp.act_as('0b');
select is(pg_temp.cards() -> 'khatm', 'null'::jsonb, 'Another member''s khatm is never shown');

-- Family week ------------------------------------------------------------------------------------------
reset role;
insert into public.buddy_families (id, space_id, name) values ('ca020000-0000-4000-8000-00000000fa01', pg_temp.s(1), 'Falah'), ('ca020000-0000-4000-8000-00000000fa02', pg_temp.s(1), 'Himmah');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.s(1), f::uuid, pg_temp.u(n), '2026-11-01' from (values
  ('ca020000-0000-4000-8000-00000000fa01', '0a'), ('ca020000-0000-4000-8000-00000000fa01', '0b'),
  ('ca020000-0000-4000-8000-00000000fa01', '0c'), ('ca020000-0000-4000-8000-00000000fa02', '0d')) v(f, n);
-- Last week is 7 to 13 December. A 90, B 80: 85. C (no consent) had 10s, and this week and the week before are low.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select pg_temp.s(1), pg_temp.u(n), d::date, 'met', 10, p / 10, p
  from (values ('0a', 90), ('0b', 80), ('0c', 10)) v(n, p), generate_series('2026-12-07'::date, '2026-12-13'::date, '1 day') d;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  (pg_temp.s(1), pg_temp.u('0a'), '2026-12-06', 'missed', 10, 0, 0), (pg_temp.s(1), pg_temp.u('0a'), '2026-12-14', 'missed', 10, 0, 0);
select pg_temp.act_as('0a');
set local role authenticated;
select is(pg_temp.cards() -> 'family', '{"name":"Falah","from":"2026-12-07","to":"2026-12-13","target":80,"pct":85,"people":2,"names":["Aisha","Bilqis"]}'::jsonb,
  'Last week only, first names only, and only the members who share their days');
select pg_temp.act_as('0b');
select is(pg_temp.cards() -> 'family' ->> 'pct', '85', 'Everyone in the family gets the same figure');
select pg_temp.act_as('0d');
select is(pg_temp.cards() -> 'family', 'null'::jsonb, 'Not another family''s');
select pg_temp.act_as('0a');
select pg_temp.at('2026-12-14T12:00:00Z');
select is(pg_temp.cards() -> 'family', 'null'::jsonb, 'Not on Monday: Sunday hasn''t closed for everyone');
select pg_temp.at('2026-12-15T12:00:00Z');
select is(pg_temp.cards() -> 'family' ->> 'pct', '85', 'From Tuesday');
reset role;
update public.day_results set pct = 60 where user_id = pg_temp.u('0b') and space_id = pg_temp.s(1);
set local role authenticated;
select is(pg_temp.cards() -> 'family', 'null'::jsonb, 'Under 80%: no card');
reset role;
update public.memberships set family_visibility_at = null where space_id = pg_temp.s(1) and user_id = pg_temp.u('0b');
set local role authenticated;
select is(pg_temp.cards() -> 'family', 'null'::jsonb, 'Only one member who shares: no card, it would be her own result');

-- Giving ------------------------------------------------------------------------------------------
reset role;
create function pg_temp.gave(s int, n text, d date, proof timestamptz, st text) returns void language sql as $$
  insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, amount_kobo, status, submitted_at, confirmed_at)
  values (pg_temp.s(s), pg_temp.u(n), pg_temp.u(n), d, 'donation', proof + interval '1 day', 500000, st::public.miss_item_status, proof, case when st = 'confirmed' then proof + interval '1 hour' end) $$;
select pg_temp.gave(1, '0a', '2026-12-01', '2026-12-03T10:00:00Z', 'confirmed');
select pg_temp.gave(1, '0a', '2026-12-02', '2026-12-04T10:00:00Z', 'confirmed');
select pg_temp.gave(1, '0b', '2026-12-02', '2026-12-04T10:00:00Z', 'confirmed');
select pg_temp.gave(1, '0c', '2026-12-02', '2026-12-04T10:00:00Z', 'submitted');
select pg_temp.gave(2, '0f', '2026-12-02', '2026-12-04T10:00:00Z', 'confirmed');
select pg_temp.at('2026-12-17T12:00:00Z');
set local role authenticated;
select is(pg_temp.cards() -> 'giving', 'null'::jsonb, 'Two givers this month: no total, however many times they gave');
reset role;
-- 23:30 UTC on 30 November is 1 December in Lagos.
select pg_temp.gave(1, '0d', '2026-11-28', '2026-11-30T23:30:00Z', 'confirmed');
set local role authenticated;
select is(pg_temp.cards() -> 'giving', '{"month":"2026-12-01","total_kobo":"2000000","givers":3}'::jsonb,
  'Three givers: one total, confirmed only, this Space only, by the Space''s own clock');
select pg_temp.at('2027-01-03T12:00:00Z');
select is(pg_temp.cards() -> 'giving' ->> 'month', '2026-12-01', 'Early in a month: last month''s total');
select pg_temp.at('2027-02-03T12:00:00Z');
select is(pg_temp.cards() -> 'giving', 'null'::jsonb, 'Nothing older than last month');
select pg_temp.at('2026-12-17T12:00:00Z');
reset role;
update public.space_settings set module_money = false where space_id = pg_temp.s(1);
set local role authenticated;
select is(pg_temp.cards() -> 'giving', 'null'::jsonb, 'Money switched off in the Space: no giving card');

select * from finish();
rollback;
