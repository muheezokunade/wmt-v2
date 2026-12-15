-- F-18: signed legacy source history and later v2 activity coexist on a normal resume.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(6);
select set_config('wmt.test_now','2026-11-04 09:00+00',true);

insert into auth.users(id,email)
 values ('f1800000-0000-4000-8000-000000000061','f18-resume@example.test');
insert into migration.old_users(id,email,is_active)
 values ('f1800000-0000-4000-8000-000000000062','f18-resume@example.test',true);
insert into migration.old_user_profiles(user_id,display_name,gender)
 values ('f1800000-0000-4000-8000-000000000062','Synthetic F-18','female');
insert into migration.old_goals(id,user_id,pillar,text,schedule,start_date,end_date)
 values ('f1800000-0000-4000-8000-000000000063','f1800000-0000-4000-8000-000000000062',
 'Learning','Read 10 pages','{}','2026-11-01','2026-11-03');
insert into migration.old_checkins(id,goal_id,user_id,date,completed,updated_at)
 values ('f1800000-0000-4000-8000-000000000064','f1800000-0000-4000-8000-000000000063',
 'f1800000-0000-4000-8000-000000000062','2026-11-01',true,'2026-11-01 18:00+00');
insert into migration.old_coin_transactions(id,user_id,amount,reason,ref_date)
 values ('f1800000-0000-4000-8000-000000000065','f1800000-0000-4000-8000-000000000062',7,'synthetic old award','2026-11-01');
insert into migration.old_penalties(id,user_id,date,kind)
 values ('f1800000-0000-4000-8000-000000000067','f1800000-0000-4000-8000-000000000062','2026-11-02','own_vn');
select migration.run('f18-resume@example.test');
select migration.run_history('f18-resume@example.test','2026-11-03');

-- Treat these purely synthetic records as successful later v2 activity before resuming the old import.
insert into public.coin_ledger(space_id,user_id,amount,reason,key,day)
select id,'f1800000-0000-4000-8000-000000000061',3,'synthetic later v2 award','day:2026-11-03','2026-11-03'
from public.spaces where slug='wmt';
update public.miss_items set status='confirmed',confirmed_at=now()
 where member_id='f1800000-0000-4000-8000-000000000061' and day='2026-11-02' and kind='reflection_note';
insert into migration.old_coin_transactions(id,user_id,amount,reason,ref_date)
 values ('f1800000-0000-4000-8000-000000000066','f1800000-0000-4000-8000-000000000062',-2,'synthetic signed legacy correction','2026-11-02');

create temp table f18_resume_result as select migration.run_history('f18-resume@example.test','2026-11-03') r;
select is((select r->>'days_closed' from f18_resume_result),'0','F-18: a historical resume does not re-close known days');
select is((select r->>'coins' from f18_resume_result),'1','F-18: resume appends only the newly supplied old source transaction');
select is((select coins from public.member_stats where user_id='f1800000-0000-4000-8000-000000000061'),8,
 'F-18: the signed correction and the independent v2 award both survive');
select is((select status::text from public.miss_items
 where member_id='f1800000-0000-4000-8000-000000000061' and day='2026-11-02' and kind='reflection_note'),'confirmed',
 'F-18: resuming does not reopen a settled obligation');
select is((migration.run_history('f18-resume@example.test','2026-11-03'))->>'coins','0',
 'F-18: replay is inert after the missing source transaction is imported');
select is((select sum(amount)::int from public.coin_ledger where user_id='f1800000-0000-4000-8000-000000000061'),8,
 'F-18: the signed ledger reconstructs the same current balance');
select * from finish();
rollback;
