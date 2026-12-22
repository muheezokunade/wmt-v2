-- JOIN-DIRECT (#27, Reviewer 22 Dec): at launch a signed-in person joins the group whose season is open, with no invite
-- link. Refused while sign-ups are closed, always as a member, needs her saved place (same email), and keeps join_space's
-- rules: already in, left, removed, the audit log. Synthetic accounts only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(22);

insert into public.spaces (slug, name) values ('wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
insert into public.space_settings (space_id) select id from public.spaces where slug = 'wmt' on conflict do nothing;
update public.space_settings set open_seasons = array_remove(open_seasons, '2097');
update public.spaces set status = 'active' where slug = 'wmt';
select set_config('jd.wmt', (select id::text from public.spaces where slug = 'wmt'), false);
insert into auth.users (id, email) values
  ('1d000000-0000-4000-8000-0000000000e1', 'jd-new@example.test'),
  ('1d000000-0000-4000-8000-0000000000e2', 'jd-noplace@example.test'),
  ('1d000000-0000-4000-8000-0000000000e3', 'JD-Left@Example.test'),
  ('1d000000-0000-4000-8000-0000000000e4', 'jd-removed@example.test'),
  ('1d000000-0000-4000-8000-0000000000e5', 'jd-deleting@example.test'),
  ('1d000000-0000-4000-8000-0000000000e6', 'jd-moved@example.test');
insert into public.memberships (space_id, user_id, status) values
  (current_setting('jd.wmt')::uuid, '1d000000-0000-4000-8000-0000000000e3', 'left'),
  (current_setting('jd.wmt')::uuid, '1d000000-0000-4000-8000-0000000000e4', 'removed'),
  (current_setting('jd.wmt')::uuid, '1d000000-0000-4000-8000-0000000000e6', 'active');
update public.profiles set deletion_requested_at = now() where id = '1d000000-0000-4000-8000-0000000000e5';
-- Their places on the Join page (the Worker saves them before sign-ups close in the real flow).
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
select current_setting('jd.wmt')::uuid, '2097', 'Test', e, '+2348012345678', array['Study']
  from unnest(array['jd-new@example.test', 'jd-left@example.test', 'jd-removed@example.test', 'jd-deleting@example.test']) e;

create function pg_temp.act_as(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '1d000000-0000-4000-8000-0000000000e' || n, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.join(n int) returns uuid language plpgsql as $$
begin
  perform pg_temp.act_as(n);
  return public.join_open_season('2097');
end $$;

select ok(not has_function_privilege('anon', 'public.join_open_season(text,text)', 'execute'), 'JOIN-DIRECT: a signed-out visitor can''t call it');
select ok(has_function_privilege('authenticated', 'public.join_open_season(text,text)', 'execute'), 'JOIN-DIRECT: a signed-in person can');
select ok(not has_function_privilege('authenticated', 'private.join_membership(uuid,uuid,public.space_role,jsonb,text,text)', 'execute'), 'JOIN-DIRECT: nobody goes round it to the shared rules');

-- Closed.
select throws_ok($$ select pg_temp.join(1) $$, '22023', 'season_unavailable', 'JOIN-DIRECT: closed, joining is refused');
reset role;
update public.space_settings set open_seasons = array_append(open_seasons, '2097') where space_id = current_setting('jd.wmt')::uuid;

-- Open.
select is(pg_temp.join(1), current_setting('jd.wmt')::uuid, 'JOIN-DIRECT: open, she joins WMT');
reset role;
select is((select role::text || ' ' || status from public.memberships where space_id = current_setting('jd.wmt')::uuid and user_id = '1d000000-0000-4000-8000-0000000000e1'),
  'member active', 'JOIN-DIRECT: as a member');
select is(pg_temp.join(1), current_setting('jd.wmt')::uuid, 'JOIN-DIRECT: again is harmless');
reset role;
select is((select count(*)::int from public.memberships where user_id = '1d000000-0000-4000-8000-0000000000e1'), 1, 'JOIN-DIRECT: one membership');
select results_eq($$ select action, details ->> 'via', details ->> 'season', details ->> 'role' from public.audit_log
                      where actor_id = '1d000000-0000-4000-8000-0000000000e1' and action = 'membership.join' $$,
  $$ values ('membership.join', 'season', '2097', 'member') $$, 'JOIN-DIRECT: logged once, as joined through the season');

select throws_ok($$ select pg_temp.join(2) $$, 'P0001', 'place_needed', 'JOIN-DIRECT: no place saved for her email: sent to the Join form first');
reset role;
select is(pg_temp.join(3), current_setting('jd.wmt')::uuid, 'JOIN-DIRECT: someone who left comes back (her place matched whatever the case of her email)');
reset role;
select is((select status from public.memberships where space_id = current_setting('jd.wmt')::uuid and user_id = '1d000000-0000-4000-8000-0000000000e3'),
  'active', 'JOIN-DIRECT: her old membership is active again');
select throws_ok($$ select pg_temp.join(4) $$, 'P0001', 'removed', 'JOIN-DIRECT: someone removed stays out');
reset role;
select throws_ok($$ select pg_temp.join(5) $$, 'P0001', 'deletion_requested', 'JOIN-DIRECT: an account that asked to be deleted is refused');
reset role;
select is(pg_temp.join(6), current_setting('jd.wmt')::uuid, 'JOIN-DIRECT: a member already in (moved from the old app) needs no place, and nothing changes');
reset role;
select is((select count(*)::int from public.audit_log where actor_id = '1d000000-0000-4000-8000-0000000000e6' and action = 'membership.join'), 0,
  'JOIN-DIRECT: and nothing is logged for her');

-- Two groups with the season open: refused, not guessed.
insert into public.spaces (id, slug, name) values ('1d000000-0000-4000-8000-0000000000a2', 'jd-two', 'Another group');
insert into public.space_settings (space_id, open_seasons) values ('1d000000-0000-4000-8000-0000000000a2', '{2097}');
select throws_ok($$ select pg_temp.join(2) $$, '22023', 'season_unavailable', 'JOIN-DIRECT: two groups with it open: refused, not guessed');
reset role;
delete from public.space_settings where space_id = '1d000000-0000-4000-8000-0000000000a2';

-- join_space keeps its rules through the shared function.
insert into public.invites (space_id, code, max_uses, use_count) values (current_setting('jd.wmt')::uuid, 'jd-full', 1, 1);
select throws_ok($$ select pg_temp.act_as(2); select public.join_space('jd-full') $$, 'P0001', 'invite_used_up', 'join_space: a used-up link still refuses a newcomer');
reset role;
select lives_ok($$ select pg_temp.act_as(1); select public.join_space('jd-full') $$, 'join_space: and is still harmless for someone already in');
reset role;
select is((select use_count from public.invites where code = 'jd-full'), 1, 'join_space: without using it up again');
insert into public.invites (space_id, code) values (current_setting('jd.wmt')::uuid, 'jd-open');
select pg_temp.act_as(2);
select is(public.join_space('jd-open'), current_setting('jd.wmt')::uuid, 'join_space: an invite link still works, with no place saved');
reset role;
select is((select use_count from public.invites where code = 'jd-open'), 1, 'join_space: and counts its use');

select * from finish();
rollback;
