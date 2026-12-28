-- F-02: disposable database only. The fixture endpoints are never contacted.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(15);
select set_config('wmt.test_now','2026-06-01 22:30+00',true);
insert into auth.users(id,email)
select ('f0200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid, 'f02-'||n||'@example.test'
from generate_series(1,1003) n;
insert into public.spaces(id,slug,name) values ('f0200000-0000-4000-8000-100000000000','f02-batch','F-02 disposable');
-- Members 1-1000 and 1001 have one device; member 1002 has four.
insert into public.push_subscriptions(user_id,endpoint,p256dh,auth)
select u.id,'https://push.example.test/'||u.id||'/'||d,'synthetic-key','synthetic-auth'
from auth.users u cross join generate_series(1,4) d
where u.email like 'f02-%' and u.email <> 'f02-1003@example.test'
and d <= case when u.email='f02-1002@example.test' then 4 else 1 end;
create temp table f02_runs(run int, id uuid);
create function pg_temp.f02_member(n int) returns uuid language sql as $$ select ('f0200000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 1,000 lock reminders, all due at 22:30.
insert into public.notifications(space_id,user_id,kind,title,body,dedupe_key,urgent,send_after)
select 'f0200000-0000-4000-8000-100000000000',pg_temp.f02_member(n),'last_call','Last call','Lock in 30 minutes','f02-lock',true,'2026-06-01 22:30+00'
from generate_series(1,1000) n;

insert into f02_runs select 1, id from public.claim_notification_batch(50);
select is((select count(*)::int from f02_runs),48,
 'F-02: one run claims 48 single-device reminders (1 claim + 48 pushes + 1 report = 50 requests)');
select ok(not exists(select 1 from public.claim_notification_batch(50) c join f02_runs r using (id)),
 'F-02: a second run at the same moment never gets a reminder the first run holds');
update public.notifications set push_status='queued', push_claimed_at=null, push_attempts=0 where dedupe_key='f02-lock';
truncate f02_runs;

-- Drain 1,000 the way production would, a run at a time: count the runs.
do $$
declare v_run int := 0; v_got int;
begin
  loop
    v_run := v_run + 1;
    insert into f02_runs select v_run, id from public.claim_notification_batch(50);
    get diagnostics v_got = row_count;
    exit when v_got = 0 or v_run > 100;
  end loop;
end $$;
select is((select count(distinct id)::int from f02_runs),1000,'F-02: all 1,000 reminders are claimed');
select is((select count(*)::int from f02_runs),1000,'F-02: no reminder is claimed twice');
select is((select max(run)::int from f02_runs),21,
 'F-02: 1,000 single-device reminders take 21 runs: about 21 minutes at one run a minute, 7 at three');

-- A member with four devices costs four pushes.
update public.notifications set push_status='off' where dedupe_key='f02-lock';
insert into public.notifications(space_id,user_id,kind,title,body,dedupe_key,urgent,send_after)
select 'f0200000-0000-4000-8000-100000000000',pg_temp.f02_member(1002),'system','Devices','Fixture','f02-devices-'||n,true,'2026-06-01 22:30+00'
from generate_series(1,15) n;
select ok((select count(*)=12 and 2+sum(jsonb_array_length(devices))=50 from public.claim_notification_batch(50)),
 'F-02: a run with four-device members still stays within 50 requests (12 of 15 claimed)');
select is((select count(*)::int from public.notifications where dedupe_key like 'f02-devices-%' and push_status='queued'),3,
 'F-02: what does not fit stays queued for the next run');

-- AUD-03: the oldest subscription must not crowd out a newer one.
update public.push_subscriptions set created_at = '2026-05-01'::timestamptz
  + right(endpoint,1)::int * interval '1 day' where user_id=pg_temp.f02_member(1002);
create temp table beta_claim as select * from public.claim_notification_batch(5);
select is((select sum(jsonb_array_length(devices)) from beta_claim),3::bigint,
  'AUD-03: a five-call run claims exactly three pushes across queued notifications');
select is((select array_agg(right(d->>'endpoint',1) order by ord) from beta_claim,
  lateral jsonb_array_elements(devices) with ordinality as items(d,ord)),array['4','3','2'],
  'AUD-03: a member with four devices gets the three newest instead of expiring');
select ok(not exists(select 1 from public.claim_notification_batch(5) c join beta_claim b using(id)),
  'AUD-03: the capped notification cannot be claimed twice');

-- One report for the batch.
update public.notifications set push_status='off' where dedupe_key like 'f02-devices-%';
insert into public.notifications(space_id,user_id,kind,title,body,dedupe_key,urgent,send_after)
values ('f0200000-0000-4000-8000-100000000000',pg_temp.f02_member(1001),'system','Report','Fixture','f02-report-a',true,'2026-06-01 22:30+00'),
       ('f0200000-0000-4000-8000-100000000000',pg_temp.f02_member(1002),'system','Report','Fixture','f02-report-b',true,'2026-06-01 22:30+00'),
       ('f0200000-0000-4000-8000-100000000000',pg_temp.f02_member(1003),'system','Report','Fixture','f02-report-c',true,'2026-06-01 22:30+00');
select is((select count(*)::int from public.claim_notification_batch(50)),2,'F-02: a member with no device is not claimed');
select is(public.report_notifications(jsonb_build_array(
  jsonb_build_object('id',(select id from public.notifications where dedupe_key='f02-report-a'),'sent',true,'gone',jsonb_build_array()),
  jsonb_build_object('id',(select id from public.notifications where dedupe_key='f02-report-b'),'sent',false,'error','HTTP 500',
    'gone',jsonb_build_array('https://push.example.test/'||pg_temp.f02_member(1002)||'/1',
                             'https://push.example.test/'||pg_temp.f02_member(1001)||'/1')),
  jsonb_build_object('id',(select id from public.notifications where dedupe_key='f02-report-c'),'sent',true))),2,
 'F-02: one call reports the batch, and only rows that were being sent change');
select ok((select push_status='sent' from public.notifications where dedupe_key='f02-report-a')
 and (select push_status='failed' and error='HTTP 500' from public.notifications where dedupe_key='f02-report-b')
 and (select push_status='no_device' from public.notifications where dedupe_key='f02-report-c'),
 'F-02: sent, failed and no-device outcomes are recorded');
select ok(not exists(select 1 from public.push_subscriptions where endpoint='https://push.example.test/'||pg_temp.f02_member(1002)||'/1')
 and exists(select 1 from public.push_subscriptions where endpoint='https://push.example.test/'||pg_temp.f02_member(1001)||'/1'),
 'F-02: a gone device is removed only from that notification''s member, never another member''s');
select ok(not has_function_privilege('authenticated','public.claim_notification_batch(integer, boolean)','execute')
 and not has_function_privilege('anon','public.report_notifications(jsonb)','execute')
 and has_function_privilege('service_role','public.report_notifications(jsonb)','execute'),
 'F-02: only the service key can claim or report');
select * from finish();
rollback;
