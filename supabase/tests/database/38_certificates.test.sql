-- G-06: certificates. Done when: a certificate verifies at /verify/WMT-XXXX-XX. Also: issued once
-- per belt and streak milestone, readable code, anyone can verify (first name only), revoked shows
-- as no longer valid, only admins revoke. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(10);

insert into auth.users (id, email) values
  ('a6000000-0000-4000-8000-0000000000e1', 'g6-u1@example.test'),
  ('a6000000-0000-4000-8000-0000000000ea', 'g6-admin@example.test');
update public.profiles set first_name = 'Maryam' where id = 'a6000000-0000-4000-8000-0000000000e1';
insert into public.spaces (id, slug, name) values ('a6000000-0000-4000-8000-0000000000a1', 'g6-certs', 'Certificates Space');
insert into public.memberships (space_id, user_id, role) values
  ('a6000000-0000-4000-8000-0000000000a1', 'a6000000-0000-4000-8000-0000000000e1', 'member'),
  ('a6000000-0000-4000-8000-0000000000a1', 'a6000000-0000-4000-8000-0000000000ea', 'admin');

-- She earns 1,200 XP: Yellow belt, so a certificate.
insert into public.xp_ledger (space_id, user_id, amount, reason, key)
values ('a6000000-0000-4000-8000-0000000000a1', 'a6000000-0000-4000-8000-0000000000e1', 1200, 'test', 'g6-a');
select results_eq($$ select kind, subject, title from public.certificates where user_id = 'a6000000-0000-4000-8000-0000000000e1' $$,
  $$ values ('belt', 'yellow', 'Yellow belt') $$, 'reaching Yellow issues one certificate (none for White)');
select ok((select code from public.certificates where user_id = 'a6000000-0000-4000-8000-0000000000e1') ~ '^WMT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{2}$',
  'its code is WMT-XXXX-XX, without 0, O, 1 or I');

-- A 30-day streak milestone.
insert into public.xp_ledger (space_id, user_id, amount, reason, key)
values ('a6000000-0000-4000-8000-0000000000a1', 'a6000000-0000-4000-8000-0000000000e1', 150, 'streak_30', 'g6-streak-30');
select is((select title from public.certificates where user_id = 'a6000000-0000-4000-8000-0000000000e1' and kind = 'streak'), '30 days in a row',
  'a 30-day streak issues one too');
select is(private.issue_certificate('a6000000-0000-4000-8000-0000000000a1', 'a6000000-0000-4000-8000-0000000000e1', 'belt', 'yellow', 'Yellow belt'), null,
  'never twice for the same belt');

-- Anyone can verify, even signed out: first name, title, Space, date. Nothing more.
select set_config('g6.code', (select code from public.certificates where user_id = 'a6000000-0000-4000-8000-0000000000e1' and kind = 'belt'), true);
set local role anon;
select results_eq($$ select v ->> 'first_name', v ->> 'title', v ->> 'space', (v ->> 'valid')::boolean
                      from (select public.verify_certificate(lower(current_setting('g6.code'))) v) x $$,
  $$ values ('Maryam', 'Yellow belt', 'Certificates Space', true) $$,
  'anyone can check a code (any case): her first name, the belt, the Space, valid');
select ok(not (public.verify_certificate(current_setting('g6.code')) ?| array['email', 'user_id', 'last_name']),
  'no email or other detail is shown');
select is(public.verify_certificate('WMT-ZZZZ-ZZ'), null, 'an unknown code shows nothing');
reset role;

-- Only an admin can revoke; then it shows as no longer valid.
select set_config('request.jwt.claims', json_build_object('sub', 'a6000000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.revoke_certificate((select id from public.certificates where code = current_setting('g6.code'))) $$,
  '42501', 'not_allowed', 'a member can''t revoke one');
select set_config('request.jwt.claims', json_build_object('sub', 'a6000000-0000-4000-8000-0000000000ea', 'role', 'authenticated')::text, true);
select public.revoke_certificate((select id from public.certificates where code = current_setting('g6.code')));
reset role;
select is((public.verify_certificate(current_setting('g6.code')) ->> 'valid')::boolean, false, 'revoked: it shows as no longer valid');
select is((select count(*)::int from public.audit_log where action = 'certificate.revoked' and details ->> 'code' = current_setting('g6.code')), 1, 'and it''s audited');

select * from finish();
rollback;
