-- PRAYERS-APART: the rules version from the start date (Reviewer, #830 27 Dec 17:32). Made-up people; rolls back.
--   By the member's first day, their date plus one, as Welcome shows the words (Reviewer, c704). a agrees on 30 December
--   (Lagos) and finishes setting up on 1 January. b agrees on 31 December, f on 1 January. c lives in London and agrees at
--   23:30 on 30 December there, already 31 December in Lagos. d is in a Space with no date set.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(19);
create function pg_temp.u(p text) returns uuid language sql as $$ select ('9e110000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.agree(p_user uuid, p_space uuid, p_at text, p_shown text default null, p_old boolean default false) returns text language plpgsql as $$
begin
  perform set_config('wmt.test_now', p_at, true);
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  -- p_old: yesterday's app, which sends p_space alone, named, as the API calls it (SHOWN, Reviewer 28 Dec 12:59).
  if p_old then perform public.accept_covenant(p_space => p_space); else perform public.accept_covenant(p_space => p_space, p_shown => p_shown); end if;
  reset role;
  return (select version from public.covenant_acceptances where user_id = p_user and space_id = p_space order by accepted_at desc limit 1);
end $$;
insert into auth.users (id, email) select pg_temp.u(x), 'rv-' || x || '@example.test' from unnest(array['0a','0b','0c','0d','0f']) x;
update public.profiles set first_name = 'Made-up', gender = 'brother', adult_confirmed_at = '2026-12-01', family_visibility_at = '2026-12-01',
       time_zone = case when id = pg_temp.u('0c') then 'Europe/London' else 'Africa/Lagos' end
 where id in (select pg_temp.u(x) from unnest(array['0a','0b','0c','0d','0f']) x);
insert into public.spaces (id, slug, name) values ('9e110000-0000-4000-8000-0000000000f1', 'rv-space', 'Made-up group'),
                                                  ('9e110000-0000-4000-8000-0000000000f2', 'rv-other', 'Another made-up group');
insert into public.space_settings (space_id) values ('9e110000-0000-4000-8000-0000000000f1'), ('9e110000-0000-4000-8000-0000000000f2');
insert into public.memberships (space_id, user_id, role)
select '9e110000-0000-4000-8000-0000000000f1', pg_temp.u(x), 'member' from unnest(array['0a','0b','0c','0f']) x;
insert into public.memberships (space_id, user_id, role) values ('9e110000-0000-4000-8000-0000000000f2', pg_temp.u('0d'), 'member');
update public.memberships set family_visibility_at = '2026-12-01' where user_id in (select pg_temp.u(x) from unnest(array['0a','0b','0c','0d','0f']) x);
select set_config('wmt.test_now', '2026-12-29 10:00+00', true);
update public.space_settings set prayers_apart_from = '2027-01-01' where space_id = '9e110000-0000-4000-8000-0000000000f1';

select is(pg_temp.agree(pg_temp.u('0a'), '9e110000-0000-4000-8000-0000000000f1', '2026-12-30 12:00+00', '2026-12'), '2026-12', 'agreed on 30 December: the version as now');
select is(pg_temp.agree(pg_temp.u('0b'), '9e110000-0000-4000-8000-0000000000f1', '2026-12-31 12:00+00', '2027-01'), '2027-01',
  'agreed on 31 December, when Welcome already shows the new words (their first day is the 1st): the new version');
select is(pg_temp.agree(pg_temp.u('0f'), '9e110000-0000-4000-8000-0000000000f1', '2027-01-01 06:00+00', '2027-01'), '2027-01', 'agreed on 1 January: the new version');
select is(pg_temp.agree(pg_temp.u('0c'), '9e110000-0000-4000-8000-0000000000f1', '2026-12-30 23:30+00', '2027-01'), '2026-12',
  'on their own calendar: 23:30 on 30 December in London is still the old version, though it is 31 December in Lagos');
select is(pg_temp.agree(pg_temp.u('0d'), '9e110000-0000-4000-8000-0000000000f2', '2027-03-01 12:00+00', '2027-01'), '2026-12', 'no date set in that Space: as now, whenever, even if the app says otherwise');

-- SHOWN (Reviewer, #830 28 Dec 12:59): what's kept is what was on the screen. g, h, i and j are in the Space with the date.
insert into auth.users (id, email) select pg_temp.u(x), 'rv-' || x || '@example.test' from unnest(array['1a','1b','1c','1d']) x;
update public.profiles set first_name = 'Made-up', gender = 'sister', adult_confirmed_at = '2026-12-01', family_visibility_at = '2026-12-01', time_zone = 'Africa/Lagos'
 where id in (select pg_temp.u(x) from unnest(array['1a','1b','1c','1d']) x);
insert into public.memberships (space_id, user_id, role) select '9e110000-0000-4000-8000-0000000000f1', pg_temp.u(x), 'member' from unnest(array['1a','1b','1c','1d']) x;
update public.memberships set family_visibility_at = '2026-12-01' where user_id in (select pg_temp.u(x) from unnest(array['1a','1b','1c','1d']) x);
select is(pg_temp.agree(pg_temp.u('1a'), '9e110000-0000-4000-8000-0000000000f1', '2026-12-31 12:00+00', null, true), '2026-12',
  'yesterday''s app on 31 December, p_space alone through the API: kept as the old words it showed');
select is(pg_temp.agree(pg_temp.u('1b'), '9e110000-0000-4000-8000-0000000000f1', '2026-12-31 12:00+00', '2026-12'), '2026-12',
  'on 31 December the app says it showed the old words (a page open since before): the old version');
select is(pg_temp.agree(pg_temp.u('1c'), '9e110000-0000-4000-8000-0000000000f1', '2026-12-30 12:00+00', '2027-01'), '2026-12',
  'the app says new words on 30 December, but the date doesn''t agree: the old version');
select set_config('wmt.test_now', '2026-12-31 12:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('1d'), 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.accept_covenant(p_space => '9e110000-0000-4000-8000-0000000000f1', p_shown => '2027-02') $$, '22023', 'unknown_rules_version',
  'a version the server doesn''t know is refused');
reset role;
select is((select count(*)::int from public.covenant_acceptances where user_id = pg_temp.u('1d')), 0, 'and nothing is kept');
-- One function, with the grants it had.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'accept_covenant'), 1,
  'one accept_covenant only: the one-argument version is gone');
select is(has_function_privilege('authenticated', 'public.accept_covenant(uuid, text)', 'execute'), true, 'members may call it');
select is(has_function_privilege('anon', 'public.accept_covenant(uuid, text)', 'execute'), false, 'nobody signed out may');
-- Kept as the old words on 31 December, she finishes setting up on 1 January: not stopped, not asked again.
select set_config('wmt.test_now', '2027-01-01 08:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('1a'), 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok($$ select public.complete_onboarding('9e110000-0000-4000-8000-0000000000f1') $$,
  'agreed on yesterday''s app (kept as 2026-12), finishes setting up on 1 January: not asked again');
reset role;

-- Setting up on 1 January with the 31 December agreement: carries on, not asked again.
select set_config('wmt.test_now', '2027-01-01 08:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0a'), 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok($$ select public.complete_onboarding('9e110000-0000-4000-8000-0000000000f1') $$, 'agreed on 31 December, finishes setting up on 1 January: not asked again');
reset role;
select is((select count(*)::int from public.covenant_acceptances where user_id = pg_temp.u('0a')), 1, 'and nothing makes them agree a second time');
-- Someone who never agreed still can't finish.
insert into auth.users (id, email) values (pg_temp.u('0e'), 'rv-0e@example.test');
update public.profiles set first_name = 'Made-up', gender = 'sister', adult_confirmed_at = '2026-12-01', family_visibility_at = '2026-12-01' where id = pg_temp.u('0e');
insert into public.memberships (space_id, user_id, role) values ('9e110000-0000-4000-8000-0000000000f1', pg_temp.u('0e'), 'member');
update public.memberships set family_visibility_at = '2026-12-01' where user_id = pg_temp.u('0e');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('0e'), 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.complete_onboarding('9e110000-0000-4000-8000-0000000000f1') $$, 'P0001', 'covenant_needed', 'never agreed: still asked');
reset role;
select is(has_function_privilege('authenticated', 'private.covenant_version(uuid, uuid)', 'execute'), false, 'the version is worked out on the server only');
-- Welcome (#988, Welcome.tsx's rules step) shows the new words from the member's first day, their date plus one. This must
-- use the same day: if either changes, change both (Welcome's test names this file).
select is(position('::date + 1 >= s.prayers_apart_from' in pg_get_functiondef('private.covenant_version(uuid,uuid)'::regprocedure)) > 0, true,
  'the same day as Welcome.tsx''s rules step: the member''s date plus one (change both together)');
select * from finish();
rollback;
