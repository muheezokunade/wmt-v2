begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(3);

insert into auth.users (id,email) values
  ('00000000-0000-0000-0000-000000000081','export-owner@example.test'),
  ('00000000-0000-0000-0000-000000000082','export-member@example.test');
insert into public.spaces (id,slug,name) values
  ('00000000-0000-0000-0000-000000000091','export-fixture','Export fixture');
insert into public.space_settings (space_id) values ('00000000-0000-0000-0000-000000000091');
insert into public.memberships (space_id,user_id,role) values
  ('00000000-0000-0000-0000-000000000091','00000000-0000-0000-0000-000000000081','owner'),
  ('00000000-0000-0000-0000-000000000091','00000000-0000-0000-0000-000000000082','member');

insert into public.journal_entries (space_id,user_id,day,reflection,client_id)
select space_id,user_id,current_date,'Private journal ' || role::text,gen_random_uuid() from public.memberships where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.learn_courses (space_id,user_id,title,starts_on)
select space_id,user_id,'Course ' || role::text,current_date from public.memberships where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.learn_schedules (space_id,user_id,course_id,effective_on,frequency,weekdays,target_minutes,due_time)
select space_id,user_id,id,current_date,1,array[1],30,time '21:00' from public.learn_courses where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.learn_lessons (space_id,user_id,course_id,position,title,study_on)
select space_id,user_id,id,1,'Lesson',current_date from public.learn_courses where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.learn_study_days (space_id,user_id,course_id,study_on,minutes)
select space_id,user_id,id,current_date,15 from public.learn_courses where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.learn_breaks (space_id,user_id,course_id,starts_on,ends_on)
select space_id,user_id,id,current_date + 1,current_date + 2 from public.learn_courses where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.learn_milestones (space_id,user_id,course_id,title,due_on)
select space_id,user_id,id,'Milestone',current_date + 3 from public.learn_courses where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.quran_profiles (space_id,user_id)
select space_id,user_id from public.memberships where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.quran_reading_days (space_id,user_id,day,pages)
select space_id,user_id,current_date,5 from public.memberships where space_id = '00000000-0000-0000-0000-000000000091';
insert into public.quran_hifdh_logs (id,space_id,user_id,day,portion,units,unit,firmness)
select gen_random_uuid(),space_id,user_id,current_date,'Practice',3,'ayat',4 from public.memberships where space_id = '00000000-0000-0000-0000-000000000091';

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000081","role":"authenticated"}',true);
set local role authenticated;
select set_config('export.fixture',public.export_my_data()::text,true);
select is_empty($$
  select name from unnest(array['journal_entries','learn_courses','learn_schedules','learn_lessons','learn_study_days',
    'learn_breaks','learn_milestones','quran_profiles','quran_reading_days','quran_hifdh_logs']) as names(name)
  where jsonb_array_length(current_setting('export.fixture')::jsonb->name) is distinct from 1
$$,'Each new export category includes exactly one own row');

select is_empty($$
  select name from jsonb_each(current_setting('export.fixture')::jsonb) as e(name,rows)
  cross join lateral jsonb_array_elements(case when jsonb_typeof(rows)='array' then rows else '[]'::jsonb end) as item(value)
  where (name like 'learn_%' or name like 'quran_%' or name = 'journal_entries')
    and item.value->>'user_id' is distinct from '00000000-0000-0000-0000-000000000081'
$$,'Even a Space owner cannot export another member’s rows');

select is((current_setting('export.fixture')::jsonb->'journal_entries'->0->>'reflection'),
 'Private journal owner','The owner receives only their own journal text');
select * from finish();
rollback;
