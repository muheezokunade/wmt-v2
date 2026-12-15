-- A-03: disposable database only. The fixture endpoints are never contacted.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(7);
select set_config('wmt.test_now','2026-06-01 20:00+00',true);
insert into auth.users(id,email) values
 ('a0300000-0000-4000-8000-000000000001','a03-cap@example.test'),
 ('a0300000-0000-4000-8000-000000000002','a03-retry@example.test'),
 ('a0300000-0000-4000-8000-000000000003','a03-devices@example.test');
insert into public.spaces(id,slug,name)
values ('a0300000-0000-4000-8000-000000000004','a03-claim','A-03 disposable');
insert into public.push_subscriptions(user_id,endpoint,p256dh,auth)
select id,'https://push.example.test/'||id||'/'||n,'synthetic-key','synthetic-auth'
from auth.users cross join generate_series(1,4) n
where id in ('a0300000-0000-4000-8000-000000000001','a0300000-0000-4000-8000-000000000002','a0300000-0000-4000-8000-000000000003')
and n <= case when id='a0300000-0000-4000-8000-000000000003' then 4 else 1 end;
insert into public.notifications(space_id,user_id,kind,title,body,dedupe_key,urgent,send_after)
select 'a0300000-0000-4000-8000-000000000004','a0300000-0000-4000-8000-000000000001',
 'system','Cap fixture','Never sent','a03-cap-'||n,true,'2026-06-01 19:59+00'
from generate_series(1,17) n;
create temp table a03_first as select * from public.claim_notifications(200);
select is((select count(*)::int from a03_first),15,'A-03: one claim takes no more than fifteen rows');
update public.notifications set push_status='off' where dedupe_key like 'a03-cap-%';
insert into public.notifications(space_id,user_id,kind,title,body,dedupe_key,urgent,send_after,push_status)
values ('a0300000-0000-4000-8000-000000000004','a0300000-0000-4000-8000-000000000002',
 'system','Retry fixture','Never sent','a03-retry',true,'2026-06-01 19:49+00','sending');
select is((select count(*)::int from public.claim_notifications(200)),1,'A-03: recovers a stale pre-lease claim');
select is((select count(*)::int from public.claim_notifications(200)),0,'A-03: a fresh claim is not given to another run');
select set_config('wmt.test_now','2026-06-01 20:11+00',true);
select is((select count(*)::int from public.claim_notifications(200)),1,'A-03: a timed-out attempt can be reclaimed');
select set_config('wmt.test_now','2026-06-01 20:22+00',true);
select is((select count(*)::int from public.claim_notifications(200)),1,'A-03: a third attempt is available');
select set_config('wmt.test_now','2026-06-01 20:33+00',true);
select count(*) from public.claim_notifications(200);
select is((select push_status from public.notifications where dedupe_key='a03-retry'),'failed','A-03: exhausted work is marked failed, not stranded');
insert into public.notifications(space_id,user_id,kind,title,body,dedupe_key,urgent,send_after)
select 'a0300000-0000-4000-8000-000000000004','a0300000-0000-4000-8000-000000000003',
 'system','Device fixture','Never sent','a03-devices-'||n,true,'2026-06-01 20:33+00'
from generate_series(1,15) n;
create temp table a03_budget as select * from public.claim_notifications(200);
select ok((select 1+sum(1+jsonb_array_length(devices))=46 and count(*)=9 from a03_budget)
 and (select count(*)=6 from public.notifications where dedupe_key like 'a03-devices-%' and push_status='queued'),
 'A-03: actual device fan-out fits the request budget and the remainder stays queued');
select * from finish();
rollback;
