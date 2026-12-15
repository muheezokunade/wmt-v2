-- D-08 email (switched off until a provider is chosen): only URGENT reminders (the lock warning, deadlines)
-- for a member with NO push device go by email, at most 2 a day per member, through the service-role
-- claim_emails / report_email used by the notify Worker. A claim that is never reported is taken again
-- after 10 minutes (A-03's lesson). Synthetic accounts only; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(12);

select has_function('public', 'claim_emails', array['integer'], 'claim_emails(limit) exists');
select ok(not has_function_privilege('authenticated', 'public.claim_emails(integer)', 'execute')
          and not has_function_privilege('anon', 'public.claim_emails(integer)', 'execute')
          and has_function_privilege('service_role', 'public.claim_emails(integer)', 'execute'), 'only the notify Worker can claim emails');
select ok(not has_function_privilege('authenticated', 'public.report_email(uuid, boolean, text)', 'execute')
          and has_function_privilege('service_role', 'public.report_email(uuid, boolean, text)', 'execute'), 'only the notify Worker can report them');

select set_config('wmt.test_now', '2027-03-10 21:10+00', true);
insert into auth.users (id, email) values
  ('d0800000-0000-4000-8000-0000000000e1', 'd08-nophone@example.test'),
  ('d0800000-0000-4000-8000-0000000000e2', 'd08-phone@example.test');
create temp table t as select (select id from public.spaces where slug = 'wmt') as wmt;
insert into public.memberships (space_id, user_id) select wmt, u from t,
  unnest(array['d0800000-0000-4000-8000-0000000000e1', 'd0800000-0000-4000-8000-0000000000e2']::uuid[]) u;

-- What the push sender left behind: no_device for e1 (no phone), sent for e2.
insert into public.notifications (id, space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status) values
  ('d0800000-0000-4000-8000-000000000001', (select wmt from t), 'd0800000-0000-4000-8000-0000000000e1', 'last_call', 'One hour to the lock', '2 more and today counts.', '/today', 'd08:lastcall', true, '2027-03-10 21:00+00', 'no_device'),
  ('d0800000-0000-4000-8000-000000000002', (select wmt from t), 'd0800000-0000-4000-8000-0000000000e1', 'nudge', 'Still time today', '3 actions left.', '/today', 'd08:nudge', false, '2027-03-10 19:00+00', 'no_device'),
  ('d0800000-0000-4000-8000-000000000003', (select wmt from t), 'd0800000-0000-4000-8000-0000000000e2', 'last_call', 'One hour to the lock', '1 more and today counts.', '/today', 'd08:lastcall2', true, '2027-03-10 21:00+00', 'sent'),
  ('d0800000-0000-4000-8000-000000000004', (select wmt from t), 'd0800000-0000-4000-8000-0000000000e1', 'deadline', 'Your reflection is due', 'Due 9am.', '/today', 'd08:old', true, '2027-03-10 16:00+00', 'no_device');

create temp table c1 as select * from public.claim_emails(10);
select results_eq($$ select id::text, email, title from c1 $$,
  $$ values ('d0800000-0000-4000-8000-000000000001', 'd08-nophone@example.test', 'One hour to the lock') $$,
  'only the urgent, recent reminder of the member with no phone is claimed, with their address');
select is((select email_status from public.notifications where id = 'd0800000-0000-4000-8000-000000000002'), 'off', 'a non-urgent nudge never goes by email');
select is((select email_status from public.notifications where id = 'd0800000-0000-4000-8000-000000000003'), 'off', 'a reminder the phone took is not emailed too');
select is((select email_status from public.notifications where id = 'd0800000-0000-4000-8000-000000000004'), 'off', 'a reminder more than 3 hours old is not emailed');
select is((select count(*)::int from public.claim_emails(10)), 0, 'a claimed email is not claimed twice');

-- Never reported: taken again after 10 minutes.
select set_config('wmt.test_now', '2027-03-10 21:21+00', true);
select is((select count(*)::int from public.claim_emails(10)), 1, 'a claim never reported is taken again after 10 minutes');

select public.report_email('d0800000-0000-4000-8000-000000000001', true, null);
select is((select email_status from public.notifications where id = 'd0800000-0000-4000-8000-000000000001'), 'sent', 'reported sent');

-- At most 2 a day per member.
insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status)
select (select wmt from t), 'd0800000-0000-4000-8000-0000000000e1', 'deadline', 'Due soon ' || n, 'Due soon.', '/today', 'd08:cap' || n, true, '2027-03-10 21:15+00', 'no_device'
  from generate_series(1, 3) n;
select is((select count(*)::int from public.claim_emails(10)), 1, 'with one sent today, only one more is claimed (2 a day)');
select is((select count(*)::int from public.notifications where user_id = 'd0800000-0000-4000-8000-0000000000e1' and dedupe_key like 'd08:cap%' and email_status = 'off'), 2,
  'the rest stay off');

select * from finish();
rollback;
