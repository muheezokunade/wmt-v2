-- MT-04: plans and limits, off until switched on. Own rows only; rolls back.
-- Space A: a0 owner, a1 admin, a2 member, a3 has left; a4 to a6 belong to no Space. w0 owns the WMT Space.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(40);
-- The switch may be on in a restored copy. Only there is "made switched off" skipped: a fresh database has no people, and still checks it.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'platform_plans';

insert into auth.users (id, email) select ('d0400000-0000-4000-8000-0000000000' || x)::uuid, 'mt04-' || x || '@example.test' from unnest(array['a0','a1','a2','a3','a4','a5','a6','b0']) x;
insert into public.spaces (id, slug, name) values ('d0400000-0000-4000-8000-000000000001', 'mt04-a', 'Plans A'), ('d0400000-0000-4000-8000-000000000002', 'mt04-b', 'Plans B');
insert into public.space_settings (space_id) values ('d0400000-0000-4000-8000-000000000001'), ('d0400000-0000-4000-8000-000000000002');
insert into public.memberships (space_id, user_id, role, status) values
  ('d0400000-0000-4000-8000-000000000001', 'd0400000-0000-4000-8000-0000000000a0', 'owner', 'active'), ('d0400000-0000-4000-8000-000000000001', 'd0400000-0000-4000-8000-0000000000a1', 'admin', 'active'), ('d0400000-0000-4000-8000-000000000001', 'd0400000-0000-4000-8000-0000000000a2', 'member', 'active'),
  ('d0400000-0000-4000-8000-000000000001', 'd0400000-0000-4000-8000-0000000000a3', 'member', 'left'), ('d0400000-0000-4000-8000-000000000002', 'd0400000-0000-4000-8000-0000000000b0', 'owner', 'active');
insert into public.invites (space_id, code, created_by) values ('d0400000-0000-4000-8000-000000000001', 'mt04-invite', 'd0400000-0000-4000-8000-0000000000a0');
-- The WMT Space's owner, for this test only.
insert into auth.users (id, email) values ('d0400000-0000-4000-8000-0000000000f0', 'mt04-operator@example.test');
update public.memberships set role = 'admin' where role = 'owner' and space_id = (select id from public.spaces where slug = 'wmt');
insert into public.memberships (space_id, user_id, role) select id, 'd0400000-0000-4000-8000-0000000000f0', 'owner' from public.spaces where slug = 'wmt';

create function pg_temp.act_as(p text, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd0400000-0000-4000-8000-0000000000' || p, 'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.join() returns uuid language sql as $$ select public.join_space('mt04-invite') $$;
create function pg_temp.members() returns int language sql security definer as $$ select count(*)::int from public.memberships where space_id = 'd0400000-0000-4000-8000-000000000001' and status = 'active' $$;

-- As it ships ------------------------------------------------------------------------------------------
select case when current_setting('wmt.live_on') = 'true' then skip('mt04_platform_plans: platform_plans has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'platform_plans'), false, 'MT-04: ships switched off') end;
update public.platform_flags set enabled = false where key = 'platform_plans';
select is((select count(*)::int from public.platform_plans where placeholder and amount_kobo is null), 2, 'MT-04: two placeholders, with no price');
select is((select exempt from public.space_platform_plans s join public.spaces w on w.id = s.space_id where w.slug = 'wmt'), true, 'MT-04: WMT is exempt');

-- Who sets plans ----------------------------------------------------------------------------------------
select pg_temp.act_as('a0');
select throws_ok($$ select public.platform_set_space_plan('d0400000-0000-4000-8000-000000000001', 'growth') $$, '42501', 'not_allowed', 'MT-04: an owner can''t give their own Space a plan');
select throws_ok($$ select public.platform_save_plan('free', 'Free for me', 0, 1, null, null) $$, '42501', 'not_allowed', 'MT-04: nor write one');
select throws_ok($$ update public.space_platform_plans set exempt = true $$, '42501', null, 'MT-04: nor change the row');
select is((select count(*)::int from public.platform_plans), 0, 'MT-04: while it''s off, the plans aren''t shown to owners');
select is(public.space_plan('d0400000-0000-4000-8000-000000000001'), null, 'MT-04: nor is there anything about their own');
select pg_temp.act_as('f0', 'aal1');
select throws_ok($$ select public.platform_set_space_plan('d0400000-0000-4000-8000-000000000001', 'growth') $$, '42501', 'not_allowed', 'MT-04: an operator needs the second sign-in step');
select pg_temp.act_as('f0');
select throws_ok($$ select public.platform_save_plan('tiny', 'Tiny', null, 1, 4, 1) $$, 'P0001', 'price_needed', 'MT-04: a real plan needs a price');
select lives_ok($$ select public.platform_save_plan('tiny', 'Tiny', 100000, 1, 4, 1) $$, 'MT-04: an operator writes a plan');
select lives_ok($$ select public.platform_set_space_plan('d0400000-0000-4000-8000-000000000001', 'tiny', 'active', '2027-04-01', 'Test') $$, 'MT-04: and gives it to a Space');
select throws_ok($$ select public.platform_set_space_plan('d0400000-0000-4000-8000-000000000001', 'nothing') $$, 'P0001', 'plan_not_found', 'MT-04: only a plan that exists');
select throws_ok($$ select public.platform_set_space_plan((select id from public.spaces where slug = 'wmt'), 'tiny') $$, 'P0001', 'space_exempt', 'MT-04: WMT stays exempt');
select throws_ok($$ select public.platform_set_space_plan('d0400000-0000-4000-8000-000000000001', 'tiny', 'free for ever') $$, '22023', 'invalid_status', 'MT-04: nor with a status that doesn''t exist');
reset role;
select is((select string_agg(action, ', ' order by action) from public.audit_log where actor_id = 'd0400000-0000-4000-8000-0000000000f0' and action like 'platform_plan.%'), 'platform_plan.saved, platform_plan.set', 'MT-04: both are in the audit log');

-- Off: a Space past its limit still takes people ------------------------------------------------------------
select pg_temp.act_as('a4');
select lives_ok('select pg_temp.join()', 'MT-04: off, the fourth joins');
select pg_temp.act_as('a5');
select lives_ok('select pg_temp.join()', 'MT-04: off, so does the fifth, past the limit of four');

-- On -------------------------------------------------------------------------------------------------------
reset role;
update public.platform_flags set enabled = true, reason = 'MT-04 test' where key = 'platform_plans';
select is(pg_temp.members(), 5, 'MT-04: switching it on removes nobody, though there are five');
select pg_temp.act_as('a6');
select throws_ok('select pg_temp.join()', 'P0001', 'space_full', 'MT-04: a full Space takes no one new');
select pg_temp.act_as('a3');
select throws_ok('select pg_temp.join()', 'P0001', 'space_full', 'MT-04: nor someone coming back');
select pg_temp.act_as('a2');
select lives_ok('select pg_temp.join()', 'MT-04: a member opening the link again is fine');
reset role;
select is((select use_count from public.invites where code = 'mt04-invite'), 2, 'MT-04: a refused join doesn''t use up the invite');
update public.memberships set status = 'left' where space_id = 'd0400000-0000-4000-8000-000000000001' and user_id in ('d0400000-0000-4000-8000-0000000000a4', 'd0400000-0000-4000-8000-0000000000a5');
select pg_temp.act_as('a6');
select lives_ok('select pg_temp.join()', 'MT-04: once there''s room, she joins');
reset role;
select throws_ok($$ update public.memberships set role = 'admin' where space_id = 'd0400000-0000-4000-8000-000000000001' and user_id = 'd0400000-0000-4000-8000-0000000000a2' $$, 'P0001', 'space_admins_full', 'MT-04: one admin is this plan''s limit');
select lives_ok($$ update public.memberships set role = 'member' where space_id = 'd0400000-0000-4000-8000-000000000001' and user_id = 'd0400000-0000-4000-8000-0000000000a1' $$, 'MT-04: the admin steps down');
select lives_ok($$ update public.memberships set role = 'admin' where space_id = 'd0400000-0000-4000-8000-000000000001' and user_id = 'd0400000-0000-4000-8000-0000000000a2' $$, 'MT-04: and another takes the place');

-- What the owner sees ------------------------------------------------------------------------------------------
select pg_temp.act_as('a0');
select is(public.space_plan('d0400000-0000-4000-8000-000000000001') - 'current_period_end', '{"plan":"tiny","name":"Tiny","amount_kobo":100000,"currency":"NGN","interval_months":1,"status":"active","exempt":false,"max_members":4,"max_admins":1,"members":4,"admins":1}'::jsonb, 'MT-04: the owner sees the plan and what''s used');
select throws_ok($$ select public.space_plan('d0400000-0000-4000-8000-000000000002') $$, '42501', 'not_allowed', 'MT-04: not another Space''s');
select is((select count(*)::int from public.space_platform_plans), 1, 'MT-04: and reads only their own row');
select pg_temp.act_as('a2', 'aal1');
select throws_ok($$ select public.space_plan('d0400000-0000-4000-8000-000000000001') $$, '42501', 'not_allowed', 'MT-04: an admin without the second step doesn''t');
select is((select count(*)::int from public.space_platform_plans), 0, 'MT-04: nor any row');

-- Ended, exempt, no plan --------------------------------------------------------------------------------------------
select pg_temp.act_as('f0');
select public.platform_set_space_plan('d0400000-0000-4000-8000-000000000001', 'growth', 'ended');
reset role;
update public.memberships set status = 'left' where space_id = 'd0400000-0000-4000-8000-000000000001' and user_id = 'd0400000-0000-4000-8000-0000000000a6';
select pg_temp.act_as('a6');
select throws_ok('select pg_temp.join()', 'P0001', 'space_plan_ended', 'MT-04: an ended plan takes no new member');
reset role;
select is(pg_temp.members(), 3, 'MT-04: and those already in stay');
select lives_ok($$ insert into public.memberships (space_id, user_id) values ('d0400000-0000-4000-8000-000000000002', 'd0400000-0000-4000-8000-0000000000a6') $$, 'MT-04: a Space with no plan yet has no limit');
select lives_ok($$ insert into public.memberships (space_id, user_id) select id, 'd0400000-0000-4000-8000-0000000000a6' from public.spaces where slug = 'wmt' $$, 'MT-04: nor does WMT');
delete from public.platform_flags where key = 'platform_plans';
select is((select count(*)::int from private.space_limits('d0400000-0000-4000-8000-000000000001')), 0, 'MT-04: no switch at all means off');

select ok(not has_function_privilege('anon', 'public.space_plan(uuid)', 'execute') and not has_function_privilege('anon', 'public.platform_set_space_plan(uuid,text,text,timestamptz,text)', 'execute')
      and not has_function_privilege('anon', 'public.platform_save_plan(text,text,bigint,integer,integer,integer,boolean)', 'execute'), 'MT-04: nothing for anyone signed out');
select ok(not has_function_privilege('authenticated', 'private.space_limits(uuid)', 'execute'), 'MT-04: the limits can''t be read directly');

-- Another flag that got in first stays allowed.
select private.allow_feature_flag('mt04_other', 'MT-04 test');
select private.allow_feature_flag('platform_plans', 'MT-04 test');
select is((select count(*)::int from public.platform_flags where key in ('mt04_other', 'platform_plans', 'move_me')), 3, 'MT-04: adding its flag keeps every other');

select * from finish();
rollback;
