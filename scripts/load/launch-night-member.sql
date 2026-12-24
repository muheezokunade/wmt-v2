-- LAUNCH-NIGHT-200: one existing member ticking while the newcomers join (psql -v m=… -v at=… -v day=…).
\set ON_ERROR_STOP off
\set QUIET on
select set_config('launch.uid', ('3c000000-0000-4000-8000-' || lpad(:'m', 12, '0'))::text, false) as u \gset
select set_config('launch.wmt', (select id::text from public.spaces where slug = 'wmt'), false) as w \gset
select set_config('wmt.test_now', :'at', false) as t \gset
select set_config('request.jwt.claims', json_build_object('sub', current_setting('launch.uid'), 'role', 'authenticated', 'aal', 'aal1')::text, false) as c \gset
set role authenticated;
select clock_timestamp() as t0 \gset
select (select (t ->> 'id') from jsonb_array_elements(public.my_day(current_setting('launch.wmt')::uuid) -> 'tasks') t
         where t ->> 'title' = 'Read 2 pages of Qur''an' limit 1) as task \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME member_my_day :ms
select clock_timestamp() as t0 \gset
select public.set_task_done(:'task'::uuid, :'day'::date, true, gen_random_uuid(), :'at'::timestamptz) is not null as ok1 \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME set_task_done :ms
select clock_timestamp() as t0 \gset
select public.set_task_done(:'task'::uuid, :'day'::date, false, gen_random_uuid(), :'at'::timestamptz) is not null as ok2 \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME set_task_done :ms
select clock_timestamp() as t0 \gset
select public.set_task_done(:'task'::uuid, :'day'::date, true, gen_random_uuid(), :'at'::timestamptz) is not null as ok3 \gset
select round(extract(epoch from clock_timestamp() - :'t0'::timestamptz) * 1000) as ms \gset
\echo TIME set_task_done :ms
\echo RESULT tick=:ok3
