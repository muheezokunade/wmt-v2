-- F-03: bounded closure, rollback/resume, durable retry and exactly-once penalties.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(17);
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
-- Reviewer item 2 (13 Dec): old done rows are pruned, a bounded number per call.
insert into private.day_close_queue(space_id,user_id,day,lock_due,status,attempts,finished_at) values
 ('f0300000-0000-4000-8000-000000000003','f0300000-0000-4000-8000-000000000001','2026-01-01','2026-01-01 22:00+00','done',1,clock_timestamp()-interval '20 days'),
 ('f0300000-0000-4000-8000-000000000003','f0300000-0000-4000-8000-000000000001','2026-01-02','2026-01-02 22:00+00','done',1,clock_timestamp()-interval '15 days'),
 ('f0300000-0000-4000-8000-000000000003','f0300000-0000-4000-8000-000000000001','2026-01-03','2026-01-03 22:00+00','done',1,clock_timestamp()-interval '13 days'),
 ('f0300000-0000-4000-8000-000000000003','f0300000-0000-4000-8000-000000000001','2026-01-04','2026-01-04 22:00+00','dead',5,clock_timestamp()-interval '20 days');
create temporary table f03_prune(k text primary key,v text);
do $$
declare n integer;
begin
  if to_regprocedure('private.prune_day_close_queue(integer)') is null then
    insert into f03_prune values ('capped','missing'),('aged','missing');
    return;
  end if;
  execute 'select private.prune_day_close_queue(1)' into n;
  insert into f03_prune values ('capped',n||':'||(select string_agg(day::text,',' order by day) from private.day_close_queue
    where space_id='f0300000-0000-4000-8000-000000000003' and day<'2026-02-01'));
  execute 'select private.prune_day_close_queue(1000)' into n;
  insert into f03_prune values ('aged',n||':'||(select string_agg(day||'='||status,',' order by day) from private.day_close_queue
    where space_id='f0300000-0000-4000-8000-000000000003' and day<'2026-02-01'));
end $$;
select is((select v from f03_prune where k='capped'),'1:2026-01-02,2026-01-03,2026-01-04',
  'F-03 prune: one call deletes at most its cap, oldest done row first');
select is((select v from f03_prune where k='aged'),'1:2026-01-03=done,2026-01-04=dead',
  'F-03 prune: only done rows finished over 14 days ago go; recent and dead rows stay');
select ok(coalesce((select prosrc like '%private.prune_day_close_queue(1000)%' from pg_proc
  where oid=to_regprocedure('private.close_due_days(integer)')),false),
  'F-03 prune: every tick prunes, capped at 1,000 rows');
-- Reviewer item 3 (13 Dec): discovery was rewritten for speed (10,000 members: 36.8 s before, 0.8 s
-- after). These pin what it returns for a member far behind: the oldest day in the 60-day window that
-- ends at the latest locked day, with private.lock_at's own lock time.
insert into auth.users(id,email) values ('f0300000-0000-4000-8000-00000000000b','f03-behind@example.test');
insert into public.spaces(id,slug,name) values ('f0300000-0000-4000-8000-00000000000c','f03-behind','F03 far behind');
insert into public.memberships(space_id,user_id,created_at)
values ('f0300000-0000-4000-8000-00000000000c','f0300000-0000-4000-8000-00000000000b','2026-12-01 09:00+00');
do $$ begin perform set_config('wmt.test_now','2027-03-16 23:30+00',true); end $$;
select is(private.enqueue_day_closes('2027-03-16 23:30+00',60,5,'f0300000-0000-4000-8000-00000000000c'),1,
  'F-03 discovery: a member 100 days behind gets one day queued');
select is((select day::text||' '||(lock_due=private.lock_at(space_id,user_id,day))::text from private.day_close_queue
  where space_id='f0300000-0000-4000-8000-00000000000c'),'2027-01-16 true',
  'F-03 discovery: it is the oldest day of the 60 ending at the latest locked day, at lock_at''s time');
-- Reviewer (#27, 14:25 Lagos 15 Dec): after #361, a member's day lock is one per member per
-- transaction, so one close must stay bounded by its batch size. Closing a member's day takes two
-- per-member locks (A-01's day lock and F18-01's day_balances lock) and, on a day that earns XP, one
-- xp-cap lock for that member and day: at most 3 per item. A scheduled tick closes at most 200
-- items, so it holds at most 3 x 200 + 1 (its single-run lock), against the 11,000+ that ran out of
-- shared memory before #361.
create function pg_temp.f03_my_advisory_locks() returns bigint language sql as $$
  select count(*) from pg_locks where locktype='advisory' and pid=pg_backend_pid() and granted
$$;
insert into auth.users(id,email)
select ('f0300000-0000-4000-8001-'||lpad(to_hex(n),12,'0'))::uuid,'f03-bound-'||n||'@example.test'
  from generate_series(1,210) n;
insert into public.spaces(id,slug,name) values
 ('f0300000-0000-4000-8000-00000000000d','f03-batch-locks','F03 batch locks'),
 ('f0300000-0000-4000-8000-00000000000e','f03-tick-locks','F03 tick locks');
insert into public.memberships(space_id,user_id,created_at)
select case when n<=5 then 'f0300000-0000-4000-8000-00000000000d'::uuid else 'f0300000-0000-4000-8000-00000000000e'::uuid end,
       ('f0300000-0000-4000-8001-'||lpad(to_hex(n),12,'0'))::uuid,'2027-03-16 09:00+00'
  from generate_series(1,210) n;
create temporary table f03_locks(k text primary key,v text);
do $$
declare before_n bigint; held bigint; closed integer;
begin
  if to_regprocedure('private.process_day_close_batch(timestamp with time zone,integer,uuid,timestamp with time zone)') is null then
    insert into f03_locks values ('batch','missing'),('tick','missing');
    return;
  end if;
  perform set_config('wmt.test_now','2027-03-17 12:00+00',true);
  perform private.enqueue_day_closes('2027-03-17 12:00+00',60,5,'f0300000-0000-4000-8000-00000000000d');
  before_n:=pg_temp.f03_my_advisory_locks();
  perform private.process_day_close_batch('2027-03-17 12:00+00',3,'f0300000-0000-4000-8000-00000000000d');
  insert into f03_locks values ('batch',(pg_temp.f03_my_advisory_locks()-before_n)||' locks, '||
    (select count(*) from public.day_results where space_id='f0300000-0000-4000-8000-00000000000d')||' closed');
  before_n:=pg_temp.f03_my_advisory_locks();
  closed:=private.close_due_days();
  held:=pg_temp.f03_my_advisory_locks()-before_n;
  insert into f03_locks values ('tick',case when closed between 1 and 200 and held<=3*closed+1 then 'bounded'
    else held||' locks for '||closed||' closed' end);
end $$;
select is((select v from f03_locks where k='batch'),'6 locks, 3 closed',
  'F-03 with A-01: a batch of 3 holds two per-member locks for each member it closes, 6 in all');
select is((select v from f03_locks where k='tick'),'bounded',
  'F-03 with A-01: a whole tick closes at most 200 items and holds at most 3 advisory locks per item plus one');
select * from finish();
rollback;
