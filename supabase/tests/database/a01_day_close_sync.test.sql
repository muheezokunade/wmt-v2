-- A-01: only synthetic normal task sync and scoring, rolled back on the runner.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(6);
insert into auth.users(id,email)
values ('a0100000-0000-4000-8000-000000000001','a01-sync@example.test');
insert into public.spaces(id,slug,name)
values ('a0100000-0000-4000-8000-000000000002','a01-sync','A-01 disposable');
insert into public.memberships(space_id,user_id,created_at)
values ('a0100000-0000-4000-8000-000000000002','a0100000-0000-4000-8000-000000000001','2027-03-16 09:00+00');
insert into public.goals(id,space_id,owner_id,month,pillar,title,target_value,target_unit)
values ('a0100000-0000-4000-8000-000000000003','a0100000-0000-4000-8000-000000000002',
 'a0100000-0000-4000-8000-000000000001','2027-03-01','health','Walk',10,'walks');
insert into public.tasks(id,space_id,owner_id,goal_id,title,must,effective_from)
select 'a0100000-0000-4000-8000-000000000004',space_id,owner_id,id,'Walk',true,'2027-03-16'
from public.goals where id='a0100000-0000-4000-8000-000000000003';

create function pg_temp.a01_lock(p_day date) returns timestamptz language sql as $$
  select private.lock_at('a0100000-0000-4000-8000-000000000002','a0100000-0000-4000-8000-000000000001',p_day)
$$;
select set_config('request.jwt.claims','{"sub":"a0100000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select set_config('wmt.test_now',(pg_temp.a01_lock('2027-03-16')+interval '5 minutes')::text,true);
select public.set_task_done('a0100000-0000-4000-8000-000000000004','2027-03-16',true,
 'a0100000-0000-4000-8000-000000000005',pg_temp.a01_lock('2027-03-16')-interval '1 minute');
select is((select status::text from public.day_results
 where user_id='a0100000-0000-4000-8000-000000000001' and day='2027-03-16'),
 'perfect','A-01: valid pre-cutoff sync scores a due day even without an existing result');
select public.set_task_done('a0100000-0000-4000-8000-000000000004','2027-03-16',true,
 'a0100000-0000-4000-8000-000000000005',pg_temp.a01_lock('2027-03-16')-interval '1 minute');
select is((select count(*)::int from public.coin_ledger where user_id='a0100000-0000-4000-8000-000000000001'
 and key='day:2027-03-16'),1,'A-01: repeating the same mutation never grants a second award');
select set_config('wmt.test_now',(pg_temp.a01_lock('2027-03-17')-interval '1 minute')::text,true);
select public.set_task_done('a0100000-0000-4000-8000-000000000004','2027-03-17',true,
 'a0100000-0000-4000-8000-000000000006',pg_temp.a01_lock('2027-03-17')-interval '2 minutes');
select ok(not exists(select 1 from public.day_results where user_id='a0100000-0000-4000-8000-000000000001'
 and day='2027-03-17'),'A-01: a pre-cutoff sync does not close an unfinished day early');
select ok(not coalesce(has_function_privilege('authenticated',
 to_regprocedure('private.lock_member_day(uuid,uuid,date)'), 'EXECUTE'),true),
 'A-01: the shared day lock is private');
select ok(position('private.lock_member_day(' in pg_get_functiondef('private.close_member_day(uuid,uuid,date)'::regprocedure))>0
 and position('private.lock_member_day(' in pg_get_functiondef('public.set_task_done(uuid,date,boolean,uuid,timestamptz,timestamptz)'::regprocedure))>0,
 'A-01: scheduled scoring and normal sync use the same lock');
-- Closing a backlog takes one lock per call in one transaction. A lock per member-day ran out of
-- lock memory on staging's restored copy (235 members, about 90 open days each). Count the advisory
-- locks this transaction gains when one new member's 60 days are locked: one per member, not 60.
create function pg_temp.a01_new_locks() returns int language plpgsql as $f$
declare v_before int; v_after int;
begin
  if to_regprocedure('private.lock_member_day(uuid,uuid,date)') is null then return null; end if;
  select count(*) into v_before from pg_locks where locktype='advisory' and pid=pg_backend_pid();
  perform private.lock_member_day('a0100000-0000-4000-8000-000000000007','a0100000-0000-4000-8000-000000000008',d::date)
  from generate_series(date '2027-01-01', date '2027-03-01', interval '1 day') d;
  select count(*) into v_after from pg_locks where locktype='advisory' and pid=pg_backend_pid();
  return v_after - v_before;
end $f$;
select is(pg_temp.a01_new_locks(),1,
 'A-01: closing a member''s backlog in one transaction holds one lock for the member, not one per day');
select * from finish();
rollback;
