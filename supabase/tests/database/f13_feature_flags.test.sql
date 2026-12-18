-- F-13 (#266): on main the only switch is LIVE_WORKERS, a build-time list in deploy.yml, so pausing
-- checkouts or uploads takes a production build and covers every Space at once. public.feature_flags
-- adds switches that work at once, for every Space (service role) or for one Space (its owner at
-- aal2, audited), enforced in the database. Synthetic users and Spaces only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);

insert into auth.users (id, email)
select ('f1300000-0000-4000-8000-0000000000' || x)::uuid, 'f13-' || x || '@example.test'
  from unnest(array['a0', 'a1', 'a2', 'b0', 'b1']) x;
insert into public.spaces (id, slug, name) values
  ('f1300000-0000-4000-8000-0000000000aa', 'f13-flags-a', 'F13 A'),
  ('f1300000-0000-4000-8000-0000000000bb', 'f13-flags-b', 'F13 B');
-- Space A: a0 owner, a1 admin, a2 member. Space B: b0 owner, b1 member.
insert into public.memberships (space_id, user_id, role) values
  ('f1300000-0000-4000-8000-0000000000aa', 'f1300000-0000-4000-8000-0000000000a0', 'owner'),
  ('f1300000-0000-4000-8000-0000000000aa', 'f1300000-0000-4000-8000-0000000000a1', 'admin'),
  ('f1300000-0000-4000-8000-0000000000aa', 'f1300000-0000-4000-8000-0000000000a2', 'member'),
  ('f1300000-0000-4000-8000-0000000000bb', 'f1300000-0000-4000-8000-0000000000b0', 'owner'),
  ('f1300000-0000-4000-8000-0000000000bb', 'f1300000-0000-4000-8000-0000000000b1', 'member');

create function pg_temp.act_as(p_user text, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1300000-0000-4000-8000-0000000000' || p_user,
    'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
-- A checkout as the payments Worker starts one: a pending payment with no saved card behind it.
create function pg_temp.checkout(p_space text, p_user text, p_ref text) returns void language sql as $$
  insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status)
  values (('f1300000-0000-4000-8000-0000000000' || p_space)::uuid, ('f1300000-0000-4000-8000-0000000000' || p_user)::uuid,
          'wmt_f13' || p_ref, 500000, 'NGN', 'membership', 'pending')
$$;
create function pg_temp.upload(p_space text, p_user text) returns void language sql as $$
  insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds)
  values (('f1300000-0000-4000-8000-0000000000' || p_space)::uuid, ('f1300000-0000-4000-8000-0000000000' || p_user)::uuid,
          'reflection_note', 'f13/' || gen_random_uuid(), 'audio/webm', 100, 3)
$$;

-- With no switch set, everything is on -------------------------------------------------------------
select is(public.feature_enabled('payments_checkout', 'f1300000-0000-4000-8000-0000000000aa'), true,
  'F-13: with no switch set, checkouts are on');
select lives_ok($$ select pg_temp.checkout('aa', 'a2', 'ok1') $$, 'F-13: a member starts a checkout while it is on');

-- The all-Spaces switch: the service role only ----------------------------------------------------
select pg_temp.act_as('a0', 'aal2');
select throws_ok($$ insert into public.platform_flags (key, enabled, reason) values ('payments_checkout', false, 'try') $$,
  '42501', null, 'F-13: signed-in people, even an owner, cannot write a switch directly');
reset role;
set local role service_role;
insert into public.platform_flags (key, enabled, reason) values ('payments_checkout', false, 'Paystack incident drill')
on conflict (key) do update set enabled = excluded.enabled, reason = excluded.reason;  -- AUD2-08: the row exists now
reset role;
select is(public.feature_enabled('payments_checkout', 'f1300000-0000-4000-8000-0000000000aa'), false,
  'F-13: the all-Spaces switch turns checkouts off without a deploy');
select throws_ok($$ select pg_temp.checkout('aa', 'a2', 'paused1') $$, 'PT503', 'feature_paused',
  'F-13: a new checkout is refused while paused (503), so no Paystack checkout opens');
select lives_ok($$ insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, recorded_manually)
  values ('f1300000-0000-4000-8000-0000000000aa', 'f1300000-0000-4000-8000-0000000000a2', 'wmt_f13manual', 500000, 'NGN', 'membership', 'pending', true) $$,
  'F-13: a payment an admin records by hand is not a checkout and is not paused');

-- A Space's own switch: its owner at aal2 ----------------------------------------------------------
select pg_temp.act_as('b0', 'aal2');
select throws_ok($$ select public.set_feature_flag('f1300000-0000-4000-8000-0000000000aa', 'payments_checkout', true, 'not mine') $$,
  '42501', null, 'F-13: another Space''s owner cannot switch Space A');
select pg_temp.act_as('a0', 'aal1');
select throws_ok($$ select public.set_feature_flag('f1300000-0000-4000-8000-0000000000aa', 'payments_checkout', true, 'aal1 try') $$,
  '42501', null, 'F-13: an owner without a second factor (aal1) cannot switch');
select pg_temp.act_as('a1', 'aal2');
select throws_ok($$ select public.set_feature_flag('f1300000-0000-4000-8000-0000000000aa', 'payments_checkout', true, 'admin try') $$,
  '42501', null, 'F-13: an admin cannot switch, only the owner');
select pg_temp.act_as('a0', 'aal2');
-- F19-R5 (20270221197000): during an all-Spaces pause an owner can only turn things off for their Space.
select lives_ok($$ select public.set_feature_flag('f1300000-0000-4000-8000-0000000000aa', 'payments_checkout', false, 'Space A keeps checkouts off') $$,
  'F-13: Space A''s owner at aal2 sets Space A''s own checkout switch');
reset role;
set local role service_role;
update public.platform_flags set enabled = true, reason = 'Drill over' where key = 'payments_checkout';
reset role;
select is(
  array[public.feature_enabled('payments_checkout', 'f1300000-0000-4000-8000-0000000000aa'),
        public.feature_enabled('payments_checkout', 'f1300000-0000-4000-8000-0000000000bb')],
  array[false, true],
  'F-13: once the all-Spaces pause ends, Space A''s own switch keeps it off; Space B is back on');
select is((select count(*)::int from public.audit_log where action = 'feature_flag.set'
             and space_id = 'f1300000-0000-4000-8000-0000000000aa' and details ->> 'key' = 'payments_checkout'
             and not (details ->> 'to')::boolean),
  1, 'F-13: the owner''s switch is in audit_log with the key and the new value');

-- Who sees which switches --------------------------------------------------------------------------
select pg_temp.act_as('b1');
-- (MG-04's migration seeds a move_me default row for everyone; this counts the switch set above.)
select is(array[(select count(*)::int from public.platform_flags where key = 'payments_checkout'), (select count(*)::int from public.feature_flags)], array[1, 0],
  'F-13: a Space B member sees the all-Spaces switch but not Space A''s');

-- Uploads, paused for one Space --------------------------------------------------------------------
select pg_temp.act_as('b0', 'aal2');
select public.set_feature_flag('f1300000-0000-4000-8000-0000000000bb', 'file_uploads', false, 'Storage clean-up');
reset role;
select throws_ok($$ select pg_temp.upload('bb', 'b1') $$, 'PT503', 'feature_paused',
  'F-13: uploads paused for Space B refuse a new file there');
select lives_ok($$ select pg_temp.upload('aa', 'a2') $$, 'F-13: uploads in Space A carry on');

select * from finish();
rollback;
