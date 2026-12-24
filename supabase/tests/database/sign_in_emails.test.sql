-- EMAIL-LIMIT: how many people were sent a sign-in code in 24 hours. A number only, for admins and the watchdog.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into public.spaces (id, slug, name) values ('e4000000-0000-4000-8000-000000000001', 'email-limit-test', 'Email limit test');
insert into auth.users (id, email) select ('e4000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'email-limit-' || i || '@example.test' from generate_series(1, 6) i;
insert into public.memberships (space_id, user_id, role) values
  ('e4000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000101', 'admin'),
  ('e4000000-0000-4000-8000-000000000001', 'e4000000-0000-4000-8000-000000000102', 'member');
create temp table before as select public.sign_in_codes_sent() as n;
-- Two new people, one returning, one both ways (once), and one from two days ago.
update auth.users set confirmation_sent_at = now() - interval '1 hour' where email in ('email-limit-1@example.test', 'email-limit-2@example.test', 'email-limit-4@example.test');
update auth.users set recovery_sent_at = now() - interval '23 hours' where email in ('email-limit-3@example.test', 'email-limit-4@example.test');
update auth.users set confirmation_sent_at = now() - interval '2 days' where email = 'email-limit-5@example.test';
select is(public.sign_in_codes_sent() - (select n from before), 4, 'counts each person sent a code in 24 hours once, new or returning');

grant select on before to authenticated;
select set_config('request.jwt.claims', '{"sub":"e4000000-0000-4000-8000-000000000101","role":"authenticated"}', true);
set local role authenticated;
select is(public.admin_sign_in_codes('e4000000-0000-4000-8000-000000000001') - (select n from before), 4, 'an admin reads the same number');
select throws_ok('select public.sign_in_codes_sent()', '42501', null, 'the watchdog''s own function isn''t for anyone signed in');
reset role;
select set_config('request.jwt.claims', '{"sub":"e4000000-0000-4000-8000-000000000102","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select public.admin_sign_in_codes('e4000000-0000-4000-8000-000000000001')$$, null, null, 'a member can''t read it');
reset role;
select ok(not has_function_privilege('anon', 'public.admin_sign_in_codes(uuid)', 'execute'), 'nobody signed out can ask');
select ok(not has_function_privilege('authenticated', 'private.sign_in_codes_24h()', 'execute'), 'the count itself is private');
select ok(has_function_privilege('service_role', 'public.sign_in_codes_sent()', 'execute'), 'the watchdog can ask');
select * from finish();
rollback;
