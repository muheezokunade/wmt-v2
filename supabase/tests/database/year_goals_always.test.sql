-- Design 2 (UX Auditor 7949378953; Muheez, 22 Dec): with the share cards switched off, a member can still write,
-- see and change her year goals; nobody else can read them, and the share card stays off.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);
-- The restore test runs this on a copy of a live group too, where the switch may be on. Only then is "made switched off" skipped: a fresh database still
-- checks it, because it has no people. Rolls back.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'more_share_cards';

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-0000000000a1', 'year-a@example.test'),
  ('00000000-0000-4000-8000-0000000000a2', 'year-b@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-4000-8000-0000000000b1', 'year-goals-space', 'Sample space');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('00000000-0000-4000-8000-0000000000b1', 'Africa/Lagos', false);
insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a1', 'member'),
  ('00000000-0000-4000-8000-0000000000b1', '00000000-0000-4000-8000-0000000000a2', 'member');
select set_config('wmt.test_now', '2026-12-22T12:00:00Z', true);

select case when current_setting('wmt.live_on') = 'true' then skip('year_goals_always: more_share_cards has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'more_share_cards'), false, 'The share cards are off') end;
update public.platform_flags set enabled = false where key = 'more_share_cards';

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a1", "role": "authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.save_year_goals('00000000-0000-4000-8000-0000000000b1', 2027,
  '[{"title": "Finish the Quran twice", "pillar": "faith"}, {"title": "Run a 10k", "pillar": "health"}]') $$, 'Off: she writes her goals');
select results_eq($$ select title from public.year_goals where year = 2027 order by position $$,
  $$ values ('Finish the Quran twice'), ('Run a 10k') $$, 'She sees them, in her order');
select lives_ok($$ select public.save_year_goals('00000000-0000-4000-8000-0000000000b1', 2027,
  '[{"title": "Run a 10k", "pillar": "health"}]') $$, 'She changes them');
select is((select count(*)::int from public.year_goals where year = 2027), 1, 'The change replaces the list');
select is((public.my_share_cards('00000000-0000-4000-8000-0000000000b1') ->> 'on')::boolean, false, 'The share card is still off');
select throws_ok($$ select public.save_year_goals('00000000-0000-4000-8000-0000000000b1', 2027, '[{"title": "x", "pillar": "faith"}]') $$,
  '22023', 'invalid_goals', 'The rules on a goal still hold');
reset role;

select set_config('request.jwt.claims', '{"sub": "00000000-0000-4000-8000-0000000000a2", "role": "authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.year_goals), 0, 'Another member sees none of them');
reset role;

select * from finish();
rollback;
