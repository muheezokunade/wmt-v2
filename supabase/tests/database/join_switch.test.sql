-- JOIN-SWITCH: whether a season takes sign-ups is one live setting; the page asks it and WMT's owner changes it. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(21);

insert into public.spaces (slug, name) values ('wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
insert into public.space_settings (space_id) select id from public.spaces where slug = 'wmt' on conflict do nothing;
update public.space_settings set open_seasons = '{2098}' where space_id = (select id from public.spaces where slug = 'wmt');
insert into auth.users (id, email) select ('0c000000-0000-4000-8000-0000000000e' || n)::uuid, 'join-switch-' || n || '@example.test' from generate_series(1, 3) n;
insert into public.spaces (id, slug, name) values ('0c000000-0000-4000-8000-0000000000a2', 'join-switch-two', 'Join Switch Two');
insert into public.space_settings (space_id) values ('0c000000-0000-4000-8000-0000000000a2');
-- A Space has one owner, and the copy of staging these also run on has its own already.
update public.memberships set role = 'admin' where role = 'owner' and space_id = (select id from public.spaces where slug = 'wmt');
insert into public.memberships (space_id, user_id, role) values
  ((select id from public.spaces where slug = 'wmt'), '0c000000-0000-4000-8000-0000000000e1', 'owner'),
  ((select id from public.spaces where slug = 'wmt'), '0c000000-0000-4000-8000-0000000000e2', 'admin'),
  ('0c000000-0000-4000-8000-0000000000a2', '0c000000-0000-4000-8000-0000000000e3', 'owner');
create function pg_temp.act_as(n int, p_aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '0c000000-0000-4000-8000-0000000000e' || n, 'role', 'authenticated', 'aal', p_aal)::text, true) $$;
create function pg_temp.register(p_email text) returns void language sql as $$
  select public.register_website_season('2099', 'Test', p_email, '+2348012345678', array['Study']) $$;

-- Who may ask, and who may change it.
select ok(has_function_privilege('anon', 'public.season_open(text)', 'execute'), 'JOIN-SWITCH: a visitor can ask');
select ok(not has_function_privilege('anon', 'public.set_season_open(text,boolean)', 'execute'), 'JOIN-SWITCH: but not change it');
select ok(not has_function_privilege('authenticated', 'private.put_season_open(text,boolean,uuid)', 'execute'), 'JOIN-SWITCH: nor can anyone go round the check');
select is(public.season_open('2099'), false, 'JOIN-SWITCH: closed to begin with');
select is(public.season_open(null), false, 'JOIN-SWITCH: no season is closed, not an error');
select throws_ok($$ select pg_temp.register('a@example.test') $$, '22023', 'season_unavailable', 'JOIN-SWITCH: closed, the database refuses a sign-up');
select pg_temp.act_as(2);
select throws_ok($$ select public.set_season_open('2099', true) $$, '42501', 'not_allowed', 'JOIN-SWITCH: not an admin');
select pg_temp.act_as(3);
select throws_ok($$ select public.set_season_open('2099', true) $$, '42501', 'not_allowed', 'JOIN-SWITCH: not another Space''s owner');
select pg_temp.act_as(1, 'aal1');
select throws_ok($$ select public.set_season_open('2099', true) $$, '42501', 'not_allowed', 'JOIN-SWITCH: not the owner before the second sign-in step');

-- Open, closed, open.
select pg_temp.act_as(1);
select throws_ok($$ select public.set_season_open('soon', true) $$, '22023', 'bad_season', 'JOIN-SWITCH: a season is a year');
select is(public.set_season_open('2099', true), true, 'JOIN-SWITCH: the owner opens it');
select is(public.set_season_open('2099', true), true, 'JOIN-SWITCH: twice is the same as once');
select is(public.season_open('2099'), true, 'JOIN-SWITCH: the page is told at once');
select lives_ok($$ select pg_temp.register('b@example.test') $$, 'JOIN-SWITCH: and sign-ups are taken');
select is(public.set_season_open('2099', false), false, 'JOIN-SWITCH: the owner closes it again');
select throws_ok($$ select pg_temp.register('c@example.test') $$, '22023', 'season_unavailable', 'JOIN-SWITCH: and they''re refused again');
select is((select count(*)::int from public.website_registrations where season = '2099'), 1, 'JOIN-SWITCH: the saved sign-up is still there');
select is((select open_seasons from public.space_settings where space_id = (select id from public.spaces where slug = 'wmt')), '{2098}', 'JOIN-SWITCH: other seasons are left alone');
select results_eq($$ select action, actor_id::text, details ->> 'season' from public.audit_log where action like 'season.%' and details ->> 'season' = '2099' order by action $$,
  $$ values ('season.closed', '0c000000-0000-4000-8000-0000000000e1', '2099'), ('season.opened', '0c000000-0000-4000-8000-0000000000e1', '2099') $$, 'JOIN-SWITCH: each change is logged once, with who made it');

-- Another Space has it: opening says so instead of looking open.
update public.space_settings set open_seasons = '{2099}' where space_id = '0c000000-0000-4000-8000-0000000000a2';
select throws_ok($$ select public.set_season_open('2099', true) $$, 'P0001', 'season_unavailable', 'JOIN-SWITCH: refused, not guessed, when another Space has the season');
select is((select open_seasons from public.space_settings where space_id = (select id from public.spaces where slug = 'wmt')), '{2098}', 'JOIN-SWITCH: and nothing was changed');

select * from finish();
rollback;
