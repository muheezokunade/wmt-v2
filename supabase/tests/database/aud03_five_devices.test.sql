-- AUD-03: the beta safety net sends at most 3 pushes a run (#564). A member with more devices than
-- that must still get her reminder, on her newest devices, and never silently expire.
-- Disposable database only. The fixture endpoints are never contacted.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(9);
select set_config('wmt.test_now','2026-06-01 22:30+00',true);

create function pg_temp.member(n int) returns uuid language sql as $$ select ('a0300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;
insert into auth.users(id,email) select pg_temp.member(n), 'aud03-'||n||'@example.test' from generate_series(1,2) n;
insert into public.spaces(id,slug,name) values ('a0300000-0000-4000-8000-100000000000','aud03-five','AUD-03 disposable');
-- Member 1 has five devices, registered a day apart (device 5 is the newest). Member 2 has one.
insert into public.push_subscriptions(user_id,endpoint,p256dh,auth,created_at)
select pg_temp.member(1),'https://push.example.test/aud03/'||d,'synthetic-key','synthetic-auth','2026-05-01'::timestamptz + d * interval '1 day'
from generate_series(1,5) d;
insert into public.push_subscriptions(user_id,endpoint,p256dh,auth)
values (pg_temp.member(2),'https://push.example.test/aud03/single','synthetic-key','synthetic-auth');

create function pg_temp.remind(n int, key text, due timestamptz) returns uuid language sql as $$
  insert into public.notifications(space_id,user_id,kind,title,body,dedupe_key,urgent,send_after)
  values ('a0300000-0000-4000-8000-100000000000',pg_temp.member(n),'last_call','Last call','Lock in 30 minutes',key,true,due)
  returning id $$;
create temp table runs(run int, id uuid, devices jsonb);

-- 1. On her own: one run, her three newest devices.
select pg_temp.remind(1,'aud03-alone','2026-06-01 22:30+00');
insert into runs select 1, c.id, c.devices from public.claim_notification_batch(5) c;
select is((select count(*)::int from runs where run=1),1,
  'AUD-03: a member with 5 devices is claimed in a five-request run');
select is((select array_agg(right(d->>'endpoint',1) order by ord) from runs, lateral jsonb_array_elements(devices) with ordinality as items(d,ord) where run=1),
  array['5','4','3'], 'AUD-03: she gets her 3 newest devices, so the run is 1 claim + 3 pushes + 1 report');
select is((select push_status from public.notifications where dedupe_key='aud03-alone'),'sending',
  'AUD-03: her reminder is on its way, not expired or failed');

-- 2. Behind a single-device member in the queue: she waits one run, then goes.
update public.notifications set push_status='off' where dedupe_key='aud03-alone';
select pg_temp.remind(2,'aud03-first','2026-06-01 22:29+00');
select pg_temp.remind(1,'aud03-second','2026-06-01 22:30+00');
insert into runs select 2, c.id, c.devices from public.claim_notification_batch(5) c;
select is((select array_agg(n.dedupe_key) from runs r join public.notifications n using(id) where run=2),array['aud03-first'],
  'AUD-03: a run that already holds a push does not cut her list to fit');
select is((select push_status from public.notifications where dedupe_key='aud03-second'),'queued',
  'AUD-03: she stays queued for the next run');
insert into runs select 3, c.id, c.devices from public.claim_notification_batch(5) c;
select is((select array_agg(n.dedupe_key) from runs r join public.notifications n using(id) where run=3),array['aud03-second'],
  'AUD-03: the next run sends hers');
select ok((select bool_and(2 + jsonb_array_length(devices) <= 5) from runs),
  'AUD-03: no run goes over 5 requests');

-- 3. Only the five-request budget trims: a 50-request run still reaches all five devices.
update public.notifications set push_status='off' where dedupe_key like 'aud03-%';
select pg_temp.remind(1,'aud03-full','2026-06-01 22:30+00');
select is((select jsonb_array_length(devices) from public.claim_notification_batch(50)),5,
  'AUD-03: other budgets keep sending to every device');
select is((select push_attempts::int from public.notifications where dedupe_key='aud03-full'),1,
  'AUD-03: one claim counts one attempt');

select * from finish();
rollback;
