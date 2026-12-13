-- F-12 (#265): active product paths don't assume the WMT Space. Website registration finds the
-- Space by the season it has open, not by the slug 'wmt' or a fixed '2027'; the year Wrapped counts
-- by the member's own zone, not Lagos. Space O ("Other") is a synthetic Karachi Space; Space T is a
-- third Space. Every check looks only at this test's own rows.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email) values ('f1200000-0000-4000-8000-0000000000e1', 'f12-member@example.test');
insert into public.spaces (id, slug, name) values
  ('f1200000-0000-4000-8000-0000000000a1', 'f12-other', 'F12 Other'),
  ('f1200000-0000-4000-8000-0000000000a2', 'f12-third', 'F12 Third');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values
  ('f1200000-0000-4000-8000-0000000000a1', 'Asia/Karachi', false),
  ('f1200000-0000-4000-8000-0000000000a2', 'Africa/Lagos', false);
insert into public.memberships (space_id, user_id) values ('f1200000-0000-4000-8000-0000000000a1', 'f1200000-0000-4000-8000-0000000000e1');

create function pg_temp.register(p_season text, p_email text) returns void language sql as $$
  select public.register_website_season(p_season, 'Test', p_email, '+2348012345678', array['Study'])
$$;

-- 1. Website registration -------------------------------------------------------------------------
select lives_ok($$ update public.space_settings set open_seasons = '{2028}' where space_id = 'f1200000-0000-4000-8000-0000000000a1' $$,
  'a Space other than WMT can open a season for website registration in its settings');
select lives_ok($$ select pg_temp.register('2028', 'f12-a@example.test') $$, 'a visitor registers for that Space''s 2028 season');
select results_eq($$ select space_id::text from public.website_registrations where email = 'f12-a@example.test' $$,
  $$ values ('f1200000-0000-4000-8000-0000000000a1') $$, 'and the registration belongs to that Space, not WMT');

update public.spaces set slug = 'wmt-renamed' where slug = 'wmt';
select lives_ok($$ select pg_temp.register('2027', 'f12-b@example.test') $$,
  'WMT''s 2027 registration keeps working if WMT''s address (slug) changes');
select throws_ok($$ select pg_temp.register('2031', 'f12-c@example.test') $$, '22023', 'season_unavailable',
  'a season no Space has open is refused');
do $$ begin   -- (the column doesn't exist before F-12; the check below then fails on its own)
  update public.space_settings set open_seasons = '{2028}' where space_id = 'f1200000-0000-4000-8000-0000000000a2';
exception when undefined_column then null;
end $$;
select throws_ok($$ select pg_temp.register('2028', 'f12-d@example.test') $$, '22023', 'season_unavailable',
  'two Spaces with the same season open is refused, not guessed');
select ok(not has_function_privilege('anon', 'public.register_website_season(text,text,text,text,text[])', 'execute'),
  'visitors still reach it only through the rate-limited Worker');

-- 2. The year Wrapped in the member's own zone ----------------------------------------------------
-- 20:30 UTC on 31 Dec 2027 is 01:30 on 1 Jan 2028 in Karachi (but still 31 Dec in Lagos).
insert into public.xp_ledger (space_id, user_id, amount, reason, key, created_at) values
  ('f1200000-0000-4000-8000-0000000000a1', 'f1200000-0000-4000-8000-0000000000e1', 10, 'test', 'f12-june', '2027-06-01 12:00+00'),
  ('f1200000-0000-4000-8000-0000000000a1', 'f1200000-0000-4000-8000-0000000000e1', 50, 'test', 'f12-newyear', '2027-12-31 20:30+00');
select set_config('request.jwt.claims', json_build_object('sub', 'f1200000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select is(public.wrapped('f1200000-0000-4000-8000-0000000000a1', 2027) ->> 'xp', '10',
  'a Karachi member''s 2027 Wrapped leaves out XP earned after midnight on New Year''s Eve, Karachi time');
select is(public.wrapped('f1200000-0000-4000-8000-0000000000a1', 2028) ->> 'xp', '50', 'and counts it in 2028');
reset role;

select * from finish();
rollback;
