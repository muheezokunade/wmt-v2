begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(11);

insert into auth.users (id,email) values
  ('00000000-0000-0000-0000-000000000011','story-member@example.test'),
  ('00000000-0000-0000-0000-000000000012','story-family@example.test'),
  ('00000000-0000-0000-0000-000000000013','story-private@example.test');
insert into public.spaces (id,slug,name) values
  ('00000000-0000-0000-0000-000000000021','weekly-story','Weekly Story'),
  ('00000000-0000-0000-0000-000000000022','other-story','Other Story');
insert into public.space_settings (space_id,default_time_zone,salah_built_in) values
  ('00000000-0000-0000-0000-000000000021','Africa/Lagos',true);
select set_config('wmt.test_now','2026-11-22T16:00:00Z',true);
insert into public.memberships (space_id,user_id,role) values
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','member'),
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000012','member'),
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000013','member');
insert into public.buddy_families (id,space_id,name) values
  ('00000000-0000-0000-0000-000000000031','00000000-0000-0000-0000-000000000021','Story Family');
insert into public.buddy_family_members(space_id,family_id,user_id,joined_on)
select space_id,'00000000-0000-0000-0000-000000000031',user_id,'2026-11-23'
  from public.memberships where space_id='00000000-0000-0000-0000-000000000021';

insert into public.day_results (space_id,user_id,day,status,tasks_total,tasks_done,pct,must_missed) values
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','2026-11-23','missed',5,3,60,false),
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','2026-11-24','perfect',5,5,100,false),
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','2026-11-25','leave',0,0,0,false),
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000013','2026-11-24','missed',5,2,40,false);

insert into public.journal_entries (space_id,user_id,day,gratitude,mood,client_id) values
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','2026-11-24','My gratitude',4,gen_random_uuid()),
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000012','2026-11-24','Someone else’s gratitude',5,gen_random_uuid());
select set_config('wmt.test_now','2026-11-29T16:00:00Z',true);
alter table public.task_days disable trigger task_days_lock;   -- AUD-01: history is seeded, not ticked
insert into public.task_days (space_id,task_id,owner_id,day,done,ticked_at,mutation_id)
select space_id,id,owner_id,logged.day,true,logged.day + time '15:00',gen_random_uuid()
  from public.tasks cross join (values ('2026-11-24'::date),('2026-11-29'::date)) logged(day)
 where owner_id='00000000-0000-0000-0000-000000000011' and builtin is not null;
alter table public.task_days enable trigger task_days_lock;

select ok(not has_function_privilege('anon','public.my_weekly_story(uuid)','EXECUTE'),'Signed-out visitors cannot request stories');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
set local role authenticated;
select set_config('wmt.test_now','2026-11-29T16:59:59Z',true);
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'week_end','2026-11-22','Before 6pm local time the latest release is last week');
select set_config('wmt.test_now','2026-11-29T17:00:00Z',true);
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'week_start','2026-11-23','This week opens at exactly 6pm in Lagos');
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'days_on_track','2','Open Sunday uses saved ticks and leave does not count');
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'best_day','2026-11-24','The first of two equally good days wins');
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'prayers_done','10','Prayer actions use the member’s own ticks');
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'family_average','66','FAMILY-PCT: family scores include every member, consented or not');
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'best_moment','My gratitude','Another member’s journal cannot enter the story');
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'average','86','The average uses tracked days and includes Sunday');
select throws_ok($$select public.my_weekly_story('00000000-0000-0000-0000-000000000022')$$,'42501','not_a_member','Member cannot read another Space');
select set_config('wmt.test_now','2026-11-30T10:00:00Z',true);
select is(public.my_weekly_story('00000000-0000-0000-0000-000000000021')->>'week_end','2026-11-29','Monday still shows the story released on Sunday');
select * from finish();
rollback;
