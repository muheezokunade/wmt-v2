-- ONBOARDING-NOTICE (Reviewer, #830 29 Dec 11:38): a short email to the community assistant's mailbox when someone joins,
-- finishes Welcome, or is stuck. Off by default; once per Space + member + kind; nobody from the old app or from before the
-- switch; never stops a sign-up; three tries, 50 claims a Lagos day; the claim holds only the email's fields. Made-up
-- accounts only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(49);

insert into public.spaces (slug, name) values ('wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
select set_config('on.wmt', (select id::text from public.spaces where slug = 'wmt'), false);
create function pg_temp.u(n int) returns uuid language sql as $$ select ('0b000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.at(p timestamptz) returns void language sql as $$ select set_config('wmt.test_now', p::text, true) $$;
create function pg_temp.member(n int, p_at timestamptz default now()) returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (pg_temp.u(n), 'onb-' || n || '@example.test') on conflict do nothing;
  update public.profiles set first_name = 'Made-up ' || n where id = pg_temp.u(n);
  insert into public.memberships (space_id, user_id, created_at) values (current_setting('on.wmt')::uuid, pg_temp.u(n), p_at);
end $$;
create function pg_temp.rows(n int) returns text language sql as $$
  select coalesce(string_agg(kind, ',' order by kind), '') from private.onboarding_notices where user_id = pg_temp.u(n) $$;
create function pg_temp.claim(p int default 10) returns setof uuid language sql as $$
  select id from public.claim_onboarding_notices(p) $$;
create function pg_temp.switch(p_on boolean, p_at timestamptz default now() - interval '1 hour') returns void language sql as $$
  update public.platform_flags set enabled = p_on, updated_at = p_at where key = 'onboarding_notice' $$;
select pg_temp.at(now());

-- Who may call it.
select ok(not has_function_privilege('authenticated', 'public.claim_onboarding_notices(integer)', 'execute'), 'NOTICE: a member can''t claim');
select ok(not has_function_privilege('anon', 'public.report_onboarding_notice(uuid,text,text)', 'execute'), 'NOTICE: nor report');
select ok(has_function_privilege('service_role', 'public.claim_onboarding_notices(integer)', 'execute'), 'NOTICE: the Worker can');
select ok(not has_table_privilege('authenticated', 'private.onboarding_notices', 'select'), 'NOTICE: nobody reads the table');

-- Off by default: nothing is made, nothing is claimed.
select is((select enabled from public.platform_flags where key = 'onboarding_notice'), false, 'NOTICE: off by default');
select pg_temp.member(1, now() - interval '2 hours');
select is(pg_temp.rows(1), '', 'NOTICE: off, a new member makes no row');

-- On.
select pg_temp.switch(true);
select pg_temp.member(2);
select is(pg_temp.rows(2), 'joined', 'NOTICE: a new member: joined');
select private.onboarding_notice_event(current_setting('on.wmt')::uuid, pg_temp.u(2), 'joined');
select private.onboarding_notice_event(current_setting('on.wmt')::uuid, pg_temp.u(2), 'joined');
select is((select count(*)::int from private.onboarding_notices where user_id = pg_temp.u(2)), 1, 'NOTICE: the same event twice makes nothing more');
insert into public.onboarding (space_id, user_id, step) values (current_setting('on.wmt')::uuid, pg_temp.u(2), 3);
select is(pg_temp.rows(2), 'joined', 'NOTICE: Welcome under way: nothing more');
update public.onboarding set step = 6, completed_at = now() where user_id = pg_temp.u(2);
select is(pg_temp.rows(2), 'finished,joined', 'NOTICE: Welcome finished: finished');
update public.onboarding set completed_at = now() + interval '1 minute' where user_id = pg_temp.u(2);
select is(pg_temp.rows(2), 'finished,joined', 'NOTICE: finished again: nothing more');
-- Finished straight away (inserted complete).
select pg_temp.member(3);
insert into public.onboarding (space_id, user_id, step, completed_at) values (current_setting('on.wmt')::uuid, pg_temp.u(3), 6, now());
select is(pg_temp.rows(3), 'finished,joined', 'NOTICE: finished on the first save: finished');
-- Admins and owners aren't newcomers.
insert into auth.users (id, email) values (pg_temp.u(4), 'onb-4@example.test');
insert into public.memberships (space_id, user_id, role) values (current_setting('on.wmt')::uuid, pg_temp.u(4), 'admin');
select is(pg_temp.rows(4), '', 'NOTICE: an admin: nothing');
-- From the old app.
insert into auth.users (id, email) values (pg_temp.u(5), 'onb-5@example.test');
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'onb-old-5', pg_temp.u(5));
insert into public.memberships (space_id, user_id) values (current_setting('on.wmt')::uuid, pg_temp.u(5));
update public.onboarding set completed_at = now() where user_id = pg_temp.u(5);
select is(pg_temp.rows(5), '', 'NOTICE: moved from the old app: nothing, joined or finished');
-- Before the switch went on.
select pg_temp.member(6, now() - interval '2 hours');
insert into public.onboarding (space_id, user_id, step, completed_at) values (current_setting('on.wmt')::uuid, pg_temp.u(6), 6, now());
select is(pg_temp.rows(6), '', 'NOTICE: joined before the switch: nothing, even on finishing after it');

-- Stuck: 24 hours in, unfinished, still active.
select pg_temp.member(7);
select pg_temp.member(8);
update public.memberships set status = 'left' where user_id = pg_temp.u(8);
select pg_temp.member(9);
update public.profiles set deletion_requested_at = now() where id = pg_temp.u(9);
select pg_temp.at(now() + interval '23 hours');
select is(private.onboarding_notice_hourly(), 0, 'NOTICE: 23 hours in: nobody is stuck yet');
select pg_temp.at(now() + interval '25 hours');
do $$ begin perform private.onboarding_notice_hourly(); end $$;
select is(pg_temp.rows(7), 'joined,stuck', 'NOTICE: 25 hours in and unfinished: stuck');
select is(pg_temp.rows(2) || ' / ' || pg_temp.rows(8) || ' / ' || pg_temp.rows(9), 'finished,joined / joined / joined',
  'NOTICE: not stuck: finished, left, or deleting the account');
select is(private.onboarding_notice_hourly(), 0, 'NOTICE: stuck once only');

-- The claim: exactly the email's fields, and nothing else.
select is(pg_get_function_result('public.claim_onboarding_notices(integer)'::regprocedure),
  'TABLE(id uuid, kind text, username text, member_id uuid, joined_at timestamp with time zone, stage text, steps_left integer, whatsapp_last4 text, admin_path text)',
  'NOTICE: the claim holds these fields only; a new one fails here on purpose');
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
values (current_setting('on.wmt')::uuid, '2097', 'Made-up', 'onb-7@example.test', '0803 123 4407', array['Study']);
create temp table c1 on commit drop as select * from public.claim_onboarding_notices(10);
select is((select count(*)::int from c1), 6, 'NOTICE: everything waiting is claimed (2: joined, finished; 3: joined, finished; 7: joined, stuck; 8 left, 9 deleting)');
select results_eq($$ select username, kind, stage, steps_left, whatsapp_last4, admin_path from c1 where member_id = pg_temp.u(7) order by kind $$,
  $$ values ('Made-up 7'::text, 'joined'::text, 'Welcome not started'::text, 6, '4407'::text, '/admin/members?member=0b000000-0000-4000-8000-000000000007'::text),
            ('Made-up 7', 'stuck', 'Welcome not started', 6, '4407', '/admin/members?member=0b000000-0000-4000-8000-000000000007') $$,
  'NOTICE: username, stage, steps left, the last four digits, the Admin path');
select is((select string_agg(distinct coalesce(whatsapp_last4, 'none'), ',') from c1 where member_id = pg_temp.u(2)), 'none', 'NOTICE: no number: none');
select is((select stage || ' / ' || steps_left from c1 where member_id = pg_temp.u(2) and kind = 'finished'), 'finished Welcome / 0', 'NOTICE: finished: no steps left');
select is((select string_agg(last_error, ' / ' order by user_id) from private.onboarding_notices where user_id in (pg_temp.u(8), pg_temp.u(9))),
  'not an active member any more / deleting the account', 'NOTICE: not sent for someone who left or is deleting the account');

-- Reports: sent; pretend; a failure once, then three times.
select public.report_onboarding_notice((select id from c1 where member_id = pg_temp.u(3) and kind = 'joined'), 'sent');
select public.report_onboarding_notice((select id from c1 where member_id = pg_temp.u(3) and kind = 'finished'), 'pretend');
select is((select string_agg(status, ',' order by kind) from private.onboarding_notices where user_id = pg_temp.u(3)), 'pretend,sent', 'NOTICE: sent and pretend are done');
select set_config('on.f', (select id::text from c1 where member_id = pg_temp.u(2) and kind = 'joined'), false);
select public.report_onboarding_notice(current_setting('on.f')::uuid, 'failed', 'HTTP 500');
select is((select status || ' ' || tries from private.onboarding_notices where id = current_setting('on.f')::uuid), 'waiting 1', 'NOTICE: failed once: waits');
select is((select count(*)::int from pg_temp.claim() x where x = current_setting('on.f')::uuid), 0, 'NOTICE: not again before 15 minutes');
select pg_temp.at(now() + interval '25 hours 16 minutes');
select is((select count(*)::int from pg_temp.claim() x where x = current_setting('on.f')::uuid), 1, 'NOTICE: tried again after 15 minutes');
select public.report_onboarding_notice(current_setting('on.f')::uuid, 'failed', 'HTTP 502');
select pg_temp.at(now() + interval '25 hours 46 minutes');
select is((select count(*)::int from pg_temp.claim() x where x = current_setting('on.f')::uuid), 0, 'NOTICE: the second gap is longer (an hour)');
select pg_temp.at(now() + interval '26 hours 17 minutes');
select is((select count(*)::int from pg_temp.claim() x where x = current_setting('on.f')::uuid), 1, 'NOTICE: the third try');
select public.report_onboarding_notice(current_setting('on.f')::uuid, 'failed', 'HTTP 503');
select is((select status || ' ' || tries || ' ' || last_error from private.onboarding_notices where id = current_setting('on.f')::uuid),
  'failed 3 HTTP 500 · HTTP 502 · HTTP 503', 'NOTICE: three failures: given up, with each error');
select pg_temp.at(now() + interval '30 hours');
select is((select count(*)::int from pg_temp.claim() x where x = current_setting('on.f')::uuid), 0, 'NOTICE: never a fourth try');
select throws_ok($$ select public.report_onboarding_notice(gen_random_uuid(), 'maybe') $$, '22023', null, 'NOTICE: only sent, pretend or failed');

-- A claim whose report is lost: taken again after 10 minutes, and it used a try; on the third, it's given up.
select set_config('on.l', (select id::text from c1 where member_id = pg_temp.u(2) and kind = 'finished'), false);
update private.onboarding_notices set status = 'claimed', tries = 1, last_error = null, claimed_at = now() + interval '30 hours' where id = current_setting('on.l')::uuid;
select pg_temp.at(now() + interval '30 hours 5 minutes');
select is((select count(*)::int from pg_temp.claim() x where x = current_setting('on.l')::uuid), 0, 'NOTICE: a claim 5 minutes old isn''t taken again');
select pg_temp.at(now() + interval '30 hours 11 minutes');
select is((select count(*)::int from pg_temp.claim() x where x = current_setting('on.l')::uuid), 1, 'NOTICE: 11 minutes and no report: taken again');
select is((select tries::int from private.onboarding_notices where id = current_setting('on.l')::uuid), 2, 'NOTICE: the lost one counted as a try');
update private.onboarding_notices set tries = 3 where id = current_setting('on.l')::uuid;
select pg_temp.at(now() + interval '30 hours 22 minutes');
select is((select count(*)::int from pg_temp.claim() x where x = current_setting('on.l')::uuid), 0, 'NOTICE: no report on the third try: not taken again');
select is((select status || ' ' || last_error from private.onboarding_notices where id = current_setting('on.l')::uuid), 'failed no report', 'NOTICE: given up, as no report');

-- The 51st of a Lagos day waits for the next day.
select pg_temp.at(date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos' + interval '3 days 9 hours');
insert into auth.users (id, email) select pg_temp.u(100 + g), 'onb-' || (100 + g) || '@example.test' from generate_series(1, 51) g;
insert into public.memberships (space_id, user_id) select current_setting('on.wmt')::uuid, pg_temp.u(100 + g) from generate_series(1, 51) g;
select is((select count(*)::int from private.onboarding_notices where kind = 'joined' and user_id >= pg_temp.u(101) and status = 'waiting'), 51, 'NOTICE: 51 new members waiting');
create temp table c51 (id uuid) on commit drop;
insert into c51 select pg_temp.claim(10); insert into c51 select pg_temp.claim(10); insert into c51 select pg_temp.claim(10);
insert into c51 select pg_temp.claim(10); insert into c51 select pg_temp.claim(10); insert into c51 select pg_temp.claim(10);
select is((select count(*)::int from c51), 50, 'NOTICE: 50 claims in a Lagos day, no more');
select public.report_onboarding_notice(id, 'sent') from c51;
select pg_temp.at(date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos' + interval '4 days 0 hours 30 minutes');
select is((select count(*)::int from pg_temp.claim(10)), 1, 'NOTICE: the 51st goes the next day');

-- Switched off half way: nothing claimed, nothing new.
insert into auth.users (id, email) values (pg_temp.u(60), 'onb-60@example.test');
insert into public.memberships (space_id, user_id) values (current_setting('on.wmt')::uuid, pg_temp.u(60));
select pg_temp.switch(false);
select is((select count(*)::int from pg_temp.claim(10)), 0, 'NOTICE: off half way: the waiting one isn''t claimed');
select pg_temp.member(61);
select is(pg_temp.rows(61), '', 'NOTICE: off: a new member makes no row');
select pg_temp.switch(true, now() - interval '1 hour');

-- A deleted account takes its rows; 90 days take the rest.
delete from auth.users where id = pg_temp.u(7);
select is(pg_temp.rows(7), '', 'NOTICE: the account deleted: its rows go');
update private.onboarding_notices set made_at = private.rules_now() - interval '91 days' where user_id = pg_temp.u(3);
do $$ begin perform private.onboarding_notice_hourly(); end $$;
select is(pg_temp.rows(3), '', 'NOTICE: after 90 days: gone');

-- A sign-up and Welcome work while the table is broken; the fault is counted.
alter table private.onboarding_notices add constraint broken_for_the_test check (false) not valid;
select lives_ok($$ select pg_temp.member(70) $$, 'NOTICE: the table broken: joining still works');
select lives_ok($$ insert into public.onboarding (space_id, user_id, step, completed_at) values (current_setting('on.wmt')::uuid, pg_temp.u(70), 6, now()) $$,
  'NOTICE: the table broken: finishing Welcome still works');
select is((select sum(faults)::int from private.onboarding_notice_days), 2, 'NOTICE: and both faults are counted');
alter table private.onboarding_notices drop constraint broken_for_the_test;

select * from finish();
rollback;
