begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);

insert into auth.users (id,email) values
  ('00000000-0000-0000-0000-000000000011','donations-member@example.test'),
  ('00000000-0000-0000-0000-000000000012','donations-owner@example.test');
insert into public.spaces (id,slug,name) values
  ('00000000-0000-0000-0000-000000000021','donations-test','Donations Test'),
  ('00000000-0000-0000-0000-000000000022','separate-space','Separate Space');
insert into public.space_settings (space_id,default_time_zone,use_member_time_zone) values
  ('00000000-0000-0000-0000-000000000021','Africa/Lagos',false),
  ('00000000-0000-0000-0000-000000000022','UTC',false);
insert into public.memberships (space_id,user_id,role) values
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','member'),
  ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000012','owner');

insert into public.miss_items (id,space_id,owner_id,member_id,day,kind,due_at,amount_kobo,status,submitted_at,confirmed_at)
select format('00000000-0000-0000-0000-0000000000%s',n)::uuid,
  '00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000011',
  day::date,'donation',(day::date + 3 + time '22:00') at time zone 'UTC',500000,
  status::public.miss_item_status,submitted::timestamptz,confirmed::timestamptz
from (values
 (31,'2026-12-01','confirmed','2026-12-02T23:10:00Z','2026-12-03T04:00:00Z'),
 (32,'2026-11-29','confirmed','2026-12-01T10:00:00Z','2026-12-01T11:00:00Z'),
 (33,'2026-11-27','confirmed','2026-11-30T17:30:00Z','2026-12-03T05:00:00Z'),
 (34,'2026-12-02','open',null,null),
 (35,'2026-11-30','submitted','2026-12-03T07:00:00Z',null),
 (36,'2026-11-26','bailed_out',null,null),
 (37,'2026-11-25','void',null,null)
) fixture(n,day,status,submitted,confirmed);
insert into public.miss_items (space_id,owner_id,member_id,day,kind,due_at,min_seconds,status,submitted_at,confirmed_at)
values ('00000000-0000-0000-0000-000000000021','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000011',
 '2026-12-01','reflection_note','2026-12-03T08:00:00Z',300,'confirmed','2026-12-03T07:00:00Z','2026-12-03T08:00:00Z');

-- A personal gift entered in the tracker is still outside this report.
insert into public.money_entries (id,space_id,user_id,kind,amount_kobo,category,note,entry_on)
values ('00000000-0000-0000-0000-000000000075','00000000-0000-0000-0000-000000000021',
 '00000000-0000-0000-0000-000000000011','spent',500000,'Charity','Personal giving','2026-12-03');

select set_config('wmt.test_now','2026-12-03T12:00:00Z',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000011","role":"authenticated"}',true);
set local role authenticated;

select is(public.my_missed_donations('00000000-0000-0000-0000-000000000021')->'periods'->'today'->>'amount',
  '500000','Today uses the member’s local proof date and confirmed donations only');
select is(public.my_missed_donations('00000000-0000-0000-0000-000000000021')->'periods'->'month'->>'amount',
  '1000000','December uses proof dates, including a November missed day and excluding a proof sent in November');
select is(public.my_missed_donations('00000000-0000-0000-0000-000000000021')->'periods'->'all'->>'amount',
  '1500000','All time counts confirmed donations and excludes bail-outs, voids, and voice notes');
select is(public.my_missed_donations('00000000-0000-0000-0000-000000000021')->'unpaid'->>'id',
  '00000000-0000-0000-0000-000000000034','The next unpaid donation is selectable for proof');
select is((public.my_missed_donations('00000000-0000-0000-0000-000000000021')->>'awaiting')::int,1,'Submitted proof remains separate until confirmed');
select is(jsonb_array_length(public.my_missed_donations('00000000-0000-0000-0000-000000000021')->'history'),7,'History preserves the donation statuses');
select throws_ok($$ select public.my_missed_donations('00000000-0000-0000-0000-000000000022') $$,
  '42501','donations_not_available','The member cannot query a different Space');

select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}',true);
select is(public.my_missed_donations('00000000-0000-0000-0000-000000000021')->'periods'->'all'->>'amount',
  '0','The Space owner’s own Money overview never aggregates another member’s donations');

select * from finish();
rollback;
