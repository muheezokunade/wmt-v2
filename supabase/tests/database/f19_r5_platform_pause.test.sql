-- F19-R5 (F-19 review, #381): the platform pause always wins. On main (F-13) a Space's own row beat
-- the all-Spaces pause, so an owner could switch checkouts or uploads back on for their Space during
-- an incident. With 20270221197000 the owner can only turn things off while the pause is set.
-- Synthetic users and Spaces only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);

insert into auth.users (id, email)
select ('f19a5000-0000-4000-8000-0000000000' || x)::uuid, 'f19r5-' || x || '@example.test'
  from unnest(array['a0', 'a1', 'b0', 'b1']) x;
insert into public.spaces (id, slug, name) values
  ('f19a5000-0000-4000-8000-0000000000aa', 'f19r5-a', 'F19 R5 A'),
  ('f19a5000-0000-4000-8000-0000000000bb', 'f19r5-b', 'F19 R5 B');
insert into public.memberships (space_id, user_id, role) values
  ('f19a5000-0000-4000-8000-0000000000aa', 'f19a5000-0000-4000-8000-0000000000a0', 'owner'),
  ('f19a5000-0000-4000-8000-0000000000aa', 'f19a5000-0000-4000-8000-0000000000a1', 'member'),
  ('f19a5000-0000-4000-8000-0000000000bb', 'f19a5000-0000-4000-8000-0000000000b0', 'owner'),
  ('f19a5000-0000-4000-8000-0000000000bb', 'f19a5000-0000-4000-8000-0000000000b1', 'member');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'f19a5000-0000-4000-8000-0000000000' || p_user,
    'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.checkout(p_space text, p_user text, p_ref text) returns void language sql as $$
  insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status)
  values (('f19a5000-0000-4000-8000-0000000000' || p_space)::uuid, ('f19a5000-0000-4000-8000-0000000000' || p_user)::uuid,
          'wmt_f19r5' || p_ref, 500000, 'NGN', 'membership', 'pending')
$$;
create function pg_temp.upload(p_space text, p_user text) returns void language sql as $$
  insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes, duration_seconds)
  values (('f19a5000-0000-4000-8000-0000000000' || p_space)::uuid, ('f19a5000-0000-4000-8000-0000000000' || p_user)::uuid,
          'reflection_note', 'f19r5/' || gen_random_uuid(), 'audio/webm', 100, 3)
$$;

-- Space B's row says "on" from before the pause (written as F-13 allowed). Then the team pauses
-- checkouts and uploads for every Space.
insert into public.feature_flags (space_id, key, enabled, reason) values
  ('f19a5000-0000-4000-8000-0000000000bb', 'payments_checkout', true, 'Space B set this before the incident'),
  ('f19a5000-0000-4000-8000-0000000000bb', 'file_uploads', true, 'Space B set this before the incident');
insert into public.platform_flags (key, enabled, reason) values
  ('payments_checkout', false, 'F19-R5 incident drill'),
  ('file_uploads', false, 'F19-R5 incident drill')
on conflict (key) do update set enabled = excluded.enabled, reason = excluded.reason;  -- AUD2-08: the rows exist now

-- 1. The owner's re-enable is refused while the platform pause is on.
select pg_temp.act_as('a0');
select throws_ok($$ select public.set_feature_flag('f19a5000-0000-4000-8000-0000000000aa', 'payments_checkout', true, 'we need payments') $$,
  '42501', 'platform_paused', 'F19-R5: the owner''s re-enable is refused while the platform pause is on');
reset role;
-- 2. Nothing was written or audited for the refused call.
select is((select count(*)::int from public.feature_flags where space_id = 'f19a5000-0000-4000-8000-0000000000aa')
        + (select count(*)::int from public.audit_log where action = 'feature_flag.set'
             and space_id = 'f19a5000-0000-4000-8000-0000000000aa'),
  0, 'F19-R5: the refused re-enable writes no switch and no audit row');
-- 3 and 4. An older Space row that says "on" no longer beats the pause.
select is(public.feature_enabled('payments_checkout', 'f19a5000-0000-4000-8000-0000000000bb'), false,
  'F19-R5: a Space row that says on does not beat the platform pause');
select throws_ok($$ select pg_temp.checkout('bb', 'b1', 'paused') $$, 'PT503', 'feature_paused',
  'F19-R5: a checkout in that Space is refused while the platform pause is on');
-- 5. The same for uploads.
select throws_ok($$ select pg_temp.upload('bb', 'b1') $$, 'PT503', 'feature_paused',
  'F19-R5: an upload in that Space is refused while the platform pause is on');
-- 6. Turning something off is always allowed.
select pg_temp.act_as('a0');
select lives_ok($$ select public.set_feature_flag('f19a5000-0000-4000-8000-0000000000aa', 'file_uploads', false, 'Space A pauses its own uploads') $$,
  'F19-R5: an owner can still turn a capability off during the platform pause');
-- 7 and 8. Once the pause ends, the owner can turn things back on, and the Space row decides again.
reset role;
update public.platform_flags set enabled = true, reason = 'Incident over' where key = 'payments_checkout';
select pg_temp.act_as('a0');
select lives_ok($$ select public.set_feature_flag('f19a5000-0000-4000-8000-0000000000aa', 'payments_checkout', true, 'Incident over') $$,
  'F19-R5: after the pause ends, the owner can turn checkouts back on');
reset role;
select is(array[public.feature_enabled('payments_checkout', 'f19a5000-0000-4000-8000-0000000000aa'),
                public.feature_enabled('file_uploads', 'f19a5000-0000-4000-8000-0000000000aa')],
  array[true, false],
  'F19-R5: after the pause ends, each Space''s own switch decides again');

select * from finish();
rollback;
