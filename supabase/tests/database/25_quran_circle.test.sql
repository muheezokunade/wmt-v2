begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(21);

insert into auth.users (id,email) values
  ('00000000-0000-0000-0000-000000000011','reviewer@example.test'),
  ('00000000-0000-0000-0000-000000000012','member@example.test'),
  ('00000000-0000-0000-0000-000000000013','bystander@example.test');
insert into public.spaces (id,slug,name) values ('00000000-0000-0000-0000-000000000021','quran-test','Quran Test');
insert into public.space_settings (space_id,default_time_zone) values ('00000000-0000-0000-0000-000000000021','UTC');
insert into public.memberships (space_id,user_id)
select '00000000-0000-0000-0000-000000000021',id from auth.users where email like '%@example.test'
  and id in ('00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000013');

select set_config('wmt.test_now','2026-12-07T12:00:00Z',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
set local role authenticated;
select set_config('quran.circle',public.create_quran_circle('00000000-0000-0000-0000-000000000021','Practice','Read Al-Kahf')::text,true);
select is((select role from public.quran_circle_members),'facilitator','The circle creator becomes its facilitator');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}',true);
select is((select name from public.quran_circles),'Practice','A Space member can discover circles');
select public.request_quran_circle(current_setting('quran.circle')::uuid,true);
select is((select status from public.quran_circle_members),'pending','Joining requires approval');
select throws_ok($$ select * from public.quran_circle_week(current_setting('quran.circle')::uuid) $$,
 '42501','circle_role_required','Pending members cannot read weekly totals');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
select public.review_quran_join(current_setting('quran.circle')::uuid,'00000000-0000-0000-0000-000000000012',true);
select public.add_quran_meeting(current_setting('quran.circle')::uuid,'Practice together','2026-12-08 07:00+00');
select set_config('quran.meeting',(select id::text from public.quran_meetings),true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}',true);
select public.save_quran_profile('00000000-0000-0000-0000-000000000021',600,50,'Al-Mulk','lines',20);
select public.log_quran_pages('00000000-0000-0000-0000-000000000021',8);
select public.log_quran_pages('00000000-0000-0000-0000-000000000021',8);
select is((public.my_quran_progress('00000000-0000-0000-0000-000000000021')->>'page')::integer,
  4,'A retry leaves the daily total unchanged and khatm wraps at 604 pages');
select is((public.my_quran_progress('00000000-0000-0000-0000-000000000021')->>'month_pages')::integer,
  8,'The month shows the logged total');
select public.log_quran_hifdh('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000031','2026-12-06','Al-Mulk 1–4',7,'lines',3);
select public.log_quran_hifdh('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000032','2026-12-07','',1,'lines',4,'00000000-0000-0000-0000-000000000031');
select is((public.my_quran_progress('00000000-0000-0000-0000-000000000021')->>'streak')::integer,
  2,'Memorisation and revision on consecutive days count toward the practice streak');
select is((public.my_quran_progress('00000000-0000-0000-0000-000000000021')->>'memorised')::integer,
  7,'Revising a portion does not inflate memorisation units');

select public.set_quran_circle_goal(current_setting('quran.circle')::uuid,true);
select is((select goal_done from public.quran_circle_week(current_setting('quran.circle')::uuid)
  where user_id = '00000000-0000-0000-0000-000000000012'),true,'A member can mark the weekly goal complete');
select throws_ok($$ select public.assign_quran_check(current_setting('quran.circle')::uuid,
  '00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','Al-Mulk 1–4') $$,
  '42501','circle_role_required','Members cannot book their own recitation checks');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
select public.assign_quran_check(current_setting('quran.circle')::uuid,
  '00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','Al-Mulk 1–4');
select set_config('quran.check',(select id::text from public.quran_recitations),true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}',true);
select throws_ok($$ select public.complete_quran_check(current_setting('quran.check')::uuid,2,'Needs practice') $$,
  '42501','check_not_available','The member cannot grade their own recitation');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
select is_empty($$ select id from public.quran_hifdh_logs $$,'Even a facilitator cannot see private logs');
select is((select pages from public.quran_circle_week(current_setting('quran.circle')::uuid)
  where user_id = '00000000-0000-0000-0000-000000000012'),8::bigint,'An active circle peer sees the opted-in weekly total');
select public.complete_quran_check(current_setting('quran.check')::uuid,2,'Needs practice');
select public.send_quran_peer_note(current_setting('quran.circle')::uuid,'00000000-0000-0000-0000-000000000012','encouragement','Keep practising');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}',true);
select is((select rating from public.quran_recitations),2,'The member sees the assigned checker’s rating');
select is((select revision_due_on from public.quran_recitations),'2026-12-08'::date,'A manageable recitation comes back tomorrow');
select is((select body from public.quran_peer_notes),'Keep practising','The opted-in recipient sees the encouragement');
select throws_ok($$ select public.attend_quran_meeting(current_setting('quran.meeting')::uuid) $$,
  '42501','meeting_not_available','Future meetings cannot be marked attended');
select set_config('wmt.test_now','2026-12-08T08:00:00Z',true);
select public.attend_quran_meeting(current_setting('quran.meeting')::uuid);
select public.attend_quran_meeting(current_setting('quran.meeting')::uuid);
select is((select count(*) from public.quran_attendance),1::bigint,'Attendance is recorded once');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000013","role":"authenticated"}',true);
select is_empty($$ select id from public.quran_peer_notes $$,'Another member cannot read notes');
select is_empty($$ select id from public.quran_recitations $$,'Another member cannot read recitations');
reset role;
select ok(not exists (select 1 from public.task_days where space_id = '00000000-0000-0000-0000-000000000021')
  and not exists (select 1 from public.xp_ledger where space_id = '00000000-0000-0000-0000-000000000021')
  and not exists (select 1 from public.miss_items where space_id = '00000000-0000-0000-0000-000000000021'),
  'Reading, memorisation and circle activity stay outside WMT scoring, rewards and penalties');

select * from finish();
rollback;
