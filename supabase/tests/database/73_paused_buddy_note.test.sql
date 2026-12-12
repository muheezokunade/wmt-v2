-- D-05 follow-up (DEC-24): a missed day owes no buddy note when the buddy is paused the morning
-- it's due, the same as leave. A cancelled pause, or one that ends the day before, still owes it.
-- Space P: WMT rules (all three items). u1 and u2 are buddies. Only this test's own rows are checked.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);

insert into auth.users (id, email) values
  ('d5a00000-0000-4000-8000-0000000000e1', 'd5p-u1@example.test'),
  ('d5a00000-0000-4000-8000-0000000000e2', 'd5p-u2@example.test');
insert into public.spaces (id, slug, name) values ('d5a00000-0000-4000-8000-0000000000a1', 'd5p-wmt', 'Paused buddy');
insert into public.space_settings (space_id, miss_pledge_kobo) values ('d5a00000-0000-4000-8000-0000000000a1', 500000);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('d5a00000-0000-4000-8000-0000000000a1', 'd5a00000-0000-4000-8000-0000000000e1', 'member', '2027-03-01 06:00+00'),
  ('d5a00000-0000-4000-8000-0000000000a1', 'd5a00000-0000-4000-8000-0000000000e2', 'member', '2027-03-01 06:00+00');

-- u2 is paused 15 to 21 March (the 14th's note is due on the 15th).
insert into public.pauses (space_id, user_id, start_day, end_day) values
  ('d5a00000-0000-4000-8000-0000000000a1', 'd5a00000-0000-4000-8000-0000000000e2', '2027-03-15', '2027-03-21');

create function pg_temp.kinds(p_day text) returns text[] language sql as $$
  select coalesce(array_agg(kind::text order by kind::text), '{}') from public.miss_items
   where member_id = 'd5a00000-0000-4000-8000-0000000000e1' and day = p_day::date and status = 'open'
$$;
create function pg_temp.miss(p_day text) returns void language sql as $$
  select private.sync_miss_items('d5a00000-0000-4000-8000-0000000000a1', 'd5a00000-0000-4000-8000-0000000000e1',
                                 p_day::date, true, 'd5a00000-0000-4000-8000-0000000000e2')
$$;

select pg_temp.miss('2027-03-14');
select is(pg_temp.kinds('2027-03-14'), array['donation', 'reflection_note'],
  'the buddy is paused the morning the note is due: no buddy note, the member''s own items stay');
select pg_temp.miss('2027-03-20');
select is(pg_temp.kinds('2027-03-20'), array['donation', 'reflection_note'], 'still paused on the last day of the pause');
select pg_temp.miss('2027-03-21');
select is(pg_temp.kinds('2027-03-21'), array['buddy_note', 'donation', 'reflection_note'],
  'the pause has ended by the morning the note is due: the buddy owes it');
select pg_temp.miss('2027-03-13');
select is(pg_temp.kinds('2027-03-13'), array['buddy_note', 'donation', 'reflection_note'],
  'the 13th''s note is due on the 14th, the day before the pause starts: the buddy owes it');

update public.pauses set cancelled_at = now() where user_id = 'd5a00000-0000-4000-8000-0000000000e2';
select pg_temp.miss('2027-03-16');
select is(pg_temp.kinds('2027-03-16'), array['buddy_note', 'donation', 'reflection_note'], 'a cancelled pause doesn''t count');

-- Leave still works as before.
insert into public.leave_days (space_id, user_id, day, status) values
  ('d5a00000-0000-4000-8000-0000000000a1', 'd5a00000-0000-4000-8000-0000000000e2', '2027-03-24', 'booked');
select pg_temp.miss('2027-03-23');
select is(pg_temp.kinds('2027-03-23'), array['donation', 'reflection_note'], 'a buddy on leave owes no note (unchanged)');

select * from finish();
rollback;
