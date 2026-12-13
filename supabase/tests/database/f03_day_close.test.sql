-- F-03: bounded closure, rollback/resume, durable retry and exactly-once penalties.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(10);
insert into auth.users(id,email) values
 ('f0300000-0000-4000-8000-000000000001','f03-a@example.test'),
 ('f0300000-0000-4000-8000-000000000002','f03-b@example.test');
insert into public.spaces(id,slug,name) values ('f0300000-0000-4000-8000-000000000003','f03-local-only','F03 disposable');
insert into public.space_settings(space_id,miss_reflection_note,miss_buddy_note,miss_pledge_kobo)
 values ('f0300000-0000-4000-8000-000000000003',true,false,null);
insert into public.memberships(space_id,user_id,created_at)
select 'f0300000-0000-4000-8000-000000000003',id,'2027-03-16 09:00+00' from auth.users where email in ('f03-a@example.test','f03-b@example.test');
insert into public.goals(id,space_id,owner_id,month,pillar,title,target_value,target_unit) values
 ('f0300000-0000-4000-8000-000000000004','f0300000-0000-4000-8000-000000000003','f0300000-0000-4000-8000-000000000001','2027-03-01','health','Walk',10,'walks'),
 ('f0300000-0000-4000-8000-000000000005','f0300000-0000-4000-8000-000000000003','f0300000-0000-4000-8000-000000000002','2027-03-01','health','Walk',10,'walks');
insert into public.tasks(space_id,owner_id,goal_id,title,must,effective_from)
select space_id,owner_id,id,'Walk',true,date '2027-03-16' from public.goals where space_id='f0300000-0000-4000-8000-000000000003';

create function pg_temp.f03_local_fault() returns trigger language plpgsql as $$
begin
  if new.user_id='f0300000-0000-4000-8000-000000000002' and current_setting('wmt.f03_fixture_fault',true)='on'
     then raise exception 'controlled disposable F-03 failure' using errcode='P0001'; end if;
  return new;
end $$;
create trigger f03_local_fault before insert on public.day_results for each row execute function pg_temp.f03_local_fault();
create temporary table f03_outputs(k text primary key,v text);

do $$
declare
  s uuid:='f0300000-0000-4000-8000-000000000003';
  t timestamptz:='2027-03-16 23:30+00';
  v jsonb;
  n bigint;
  n_runs bigint;
begin
  if to_regprocedure('private.enqueue_day_closes(timestamp with time zone,integer,integer,uuid)') is null
     or to_regprocedure('private.process_day_close_batch(timestamp with time zone,integer,uuid,timestamp with time zone)') is null then
    insert into f03_outputs values ('enqueued','missing'),('interrupted','missing'),('partial','missing'),
      ('retried','missing'),('deduped','missing'),('receipts','missing');
    return;
  end if;
  perform set_config('wmt.test_now',t::text,true);
  execute 'select private.enqueue_day_closes($1,60,10,$2)' into n using t,s;
  insert into f03_outputs values ('enqueued',n::text);
  begin
    execute 'select private.process_day_close_batch($1,1,$2)' into v using t,s;
    if v->>'closed'<>'1' then raise exception 'Expected the disposable partial attempt to close exactly one'; end if;
    raise exception 'controlled F03 rollback' using errcode='P0002';
  exception when no_data_found then null;
  end;
  execute 'select count(*) from private.day_close_queue where space_id=$1 and status=''pending''' into n using s;
  insert into f03_outputs values ('interrupted',n||':'||(select count(*) from public.day_results where space_id=s));
  execute 'select coalesce(max(id),0) from private.job_runs' into n_runs;
  perform set_config('wmt.f03_fixture_fault','on',true);
  execute 'select private.process_day_close_batch($1,2,$2)' into v using t,s;
  insert into f03_outputs values ('partial',(v->>'closed')||':'||(v->>'failed'));
  perform set_config('wmt.f03_fixture_fault','off',true);
  perform set_config('wmt.test_now',(t+interval '16 minutes')::text,true);
  execute 'select private.process_day_close_batch($1,2,$2)' into v using t+interval '16 minutes',s;
  insert into f03_outputs values ('retried',(v->>'closed')||':'||(v->>'failed'));
  execute 'select private.process_day_close_batch($1,2,$2)' into v using t+interval '16 minutes',s;
  insert into f03_outputs values ('deduped',(v->>'closed')||':'||(select count(*) from public.miss_items where space_id=s and kind='reflection_note'));
  execute 'select count(*) from private.job_runs where id>$1 and job=''wmt-close-due-days'' and not ok and processed_rows=1' into n using n_runs;
  insert into f03_outputs values ('receipts',n::text);
end $$;

select is((select v from f03_outputs where k='enqueued'),'2','F-03: bounded discovery enqueues due fixture days');
select is((select v from f03_outputs where k='interrupted'),'2:0','F-03: an interrupted partial batch leaves both queued and no result committed');
select is((select v from f03_outputs where k='partial'),'1:1','F-03: one failed item does not roll back its successful sibling');
select is((select v from f03_outputs where k='retried'),'1:0','F-03: the retry closes only the failed fixture day');
select is((select v from f03_outputs where k='deduped'),'0:2','F-03: repeat closes nothing and keeps exactly one penalty per day');
select is((select v from f03_outputs where k='receipts'),'1','F-03: the partially failed batch has a durable unhealthy heartbeat');
-- A fresh disposable overdue day for the same actor, immediately before its last attempt.
insert into private.day_close_queue(space_id,user_id,day,lock_due,status,attempts)
values ('f0300000-0000-4000-8000-000000000003','f0300000-0000-4000-8000-000000000002','2027-03-15','2027-03-16 22:00+00','retry',4),
       ('f0300000-0000-4000-8000-000000000003','f0300000-0000-4000-8000-000000000002','2027-03-17','2027-03-17 22:00+00','pending',0);
select is(private.process_day_close_batch('2027-03-18 00:00+00',5,'f0300000-0000-4000-8000-000000000003',clock_timestamp()-interval '1 second')->>'closed','0','F-03: expired soft deadline starts no item');
do $$
begin
  perform set_config('wmt.test_now','2027-03-18 00:00+00',true);
  perform set_config('wmt.f03_fixture_fault','on',true);
  perform private.process_day_close_batch('2027-03-18 00:00+00',5,'f0300000-0000-4000-8000-000000000003');
  perform set_config('wmt.f03_fixture_fault','off',true);
  perform private.process_day_close_batch('2027-03-18 00:00+00',5,'f0300000-0000-4000-8000-000000000003');
end $$;
select is((select string_agg(status||':'||attempts,',' order by day) from private.day_close_queue
  where space_id='f0300000-0000-4000-8000-000000000003' and day in ('2027-03-15','2027-03-17')),
  'dead:5,done:1','F-03: fifth failure is dead and the later day can close');
select ok(coalesce((select not ok and error_code='DEAD_PENDING_REVIEW' from private.job_runs where job='wmt-close-due-days' order by id desc limit 1),false),'F-03: dead rows keep the batch heartbeat unhealthy for review');
-- The scoped runner used in restored DB tests must not drain another Space's backlog.
insert into public.spaces(id,slug,name)
values ('f0300000-0000-4000-8000-000000000009','f03-unrelated','F03 unrelated fixture');
insert into public.memberships(space_id,user_id,created_at)
values ('f0300000-0000-4000-8000-000000000009','f0300000-0000-4000-8000-000000000001','2027-03-16 09:00+00');
insert into private.day_close_queue(space_id,user_id,day,lock_due,status,attempts)
values ('f0300000-0000-4000-8000-000000000009','f0300000-0000-4000-8000-000000000001',
 '2027-03-16','2027-03-16 22:00+00','pending',0);
select private.process_day_close_batch('2027-03-18 00:00+00',5,'f0300000-0000-4000-8000-000000000003');
select ok((select status='pending' and attempts=0 from private.day_close_queue
 where space_id='f0300000-0000-4000-8000-000000000009')
 and not exists(select from public.day_results where space_id='f0300000-0000-4000-8000-000000000009'),
 'F-03: a scoped drain leaves unrelated due work untouched');
select * from finish();
rollback;
