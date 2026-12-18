-- A-06 nightly retention. All fixtures and changes roll back in the disposable test database.
-- AUD2-07b (18 Dec): the scheduled run deletes job receipts older than 30 days only; notifications and
-- webhook payloads are only touched with p_member_data, which these tests ask for by name.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(11);
select is((select count(*) from cron.job where jobname='wmt-a06-prune' and schedule='25 4 * * *'),
  1::bigint,'A-06 one nightly schedule');
select ok(not has_function_privilege('authenticated','private.a06_prune(boolean,boolean)','execute')
  and not has_function_privilege('anon','private.a06_nightly(boolean,boolean)','execute'),'A-06 cannot be invoked by members or anon');
insert into auth.users(id,email) values(md5('a06-user')::uuid,'a06@example.test');
insert into public.spaces(id,slug,name) values(md5('a06-space')::uuid,'a06-test','A06');
insert into public.notifications(space_id,user_id,kind,title,body,dedupe_key,push_status,email_status,created_at)
select md5('a06-space')::uuid,md5('a06-user')::uuid,'system','Fixture','Fixture',k,p,e,now()-age
from (values ('expired','sent','off',interval '31 days'),('edge','sent','off',interval '30 days'),
  ('push','queued','off',interval '31 days'),('email','sent','queued',interval '31 days'),
  ('sending','sending','off',interval '31 days')) v(k,p,e,age);
insert into public.webhook_events(event,event_key,signature_ok,payload,received_at,processed_at,retry_after)
select 'charge.success','a06:'||k,true,'{"test":1}',now()-interval '100 days',finished,retry
from (values ('expired',now()-interval '91 days',null),('edge',now()-interval '90 days',null),
  ('retry',now()-interval '91 days',now()),('pending',null,null)) v(k,finished,retry);
insert into private.job_expectations(job,max_age) values('a06_fixture',interval '1 day');
insert into private.job_runs(job,started_at,finished_at,ok)
select 'a06_fixture',now()-age,now()-age,true from (values(interval '31 days'),(interval '30 days')) v(age);
insert into public.audit_log(action,created_at) values('a06.fixture',now()-interval '10 years');
select ok(private.a06_prune(false,true)>=3,'A-06 counts candidates');
select is((select count(*) from public.notifications where space_id=md5('a06-space')::uuid and dedupe_key='expired'),
  1::bigint,'A-06 dry run retained the old notification');
select private.a06_nightly(true,true);
select ok(exists(select from private.job_runs where job='wmt-a06-prune' and ok and processed_rows>=3 and started_at>=now()),
  'A-06 records a successful heartbeat with affected count');
select results_eq($$select dedupe_key from public.notifications where space_id=md5('a06-space')::uuid
  and dedupe_key in ('expired','edge','email','push','sending') order by 1$$,
  $$values ('edge'),('email'),('push'),('sending')$$,'A-06 keeps boundary and outstanding notifications');
select is((select payload from public.webhook_events where event_key='a06:expired'),'{}'::jsonb,
  'A-06 clears old payload and retains replay key');
select is((select count(*) from public.webhook_events where event_key like 'a06:%' and payload='{"test":1}'),
  3::bigint,'A-06 retains pending, retry and exactly 90 day payloads');
select results_eq($$select finished_at from private.job_runs where job='a06_fixture'$$,
  $$select now()-interval '30 days'$$,'A-06 keeps the exact 30 day boundary');
select private.a06_prune(true,true);
select is((select count(*) from public.audit_log where action='a06.fixture'),1::bigint,'A-06 keeps audit history');
select is((select count(*) from public.webhook_events where event_key like 'a06:%'),4::bigint,
  'A-06 repeated run keeps all event records');
select * from finish();
rollback;
