-- ADMIN-WAITING (790000): Admin home's "Needs you" and the 9pm notice count the same things. "No buddy" counts who an admin can pair
-- now; a full pause and nobody left to pair with are counted apart. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(23);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('7a000000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

insert into auth.users (id, email)
select pg_temp.u(x), 'aw-' || x || '@example.test' from unnest(array['01','02','11','12','13','14','15','21','22','23','31']) x;
-- The owner, an admin; sisters 11 to 13 and 15, brother 14 in family 1; brothers 21 and 22 (buddies) and 23 (no gender yet) in
-- family 2; 31 in no family.
update public.profiles set first_name = 'Made-up', gender = case
  when id in (pg_temp.u('11'), pg_temp.u('12'), pg_temp.u('13'), pg_temp.u('15')) then 'sister'
  when id in (pg_temp.u('14'), pg_temp.u('21'), pg_temp.u('22')) then 'brother' end
 where id in (select pg_temp.u(x) from unnest(array['01','02','11','12','13','14','15','21','22','23','31']) x);
insert into public.spaces (id, slug, name) values ('7a000000-0000-4000-8000-0000000000a0', 'aw-space', 'Made-up group');
insert into public.space_settings (space_id) values ('7a000000-0000-4000-8000-0000000000a0');
insert into public.memberships (space_id, user_id, role)
select '7a000000-0000-4000-8000-0000000000a0', pg_temp.u(x), (case x when '01' then 'owner' when '02' then 'admin' else 'member' end)::public.space_role
  from unnest(array['01','02','11','12','13','14','15','21','22','23','31']) x;
insert into public.buddy_families (id, space_id, name) values
  ('7a000000-0000-4000-8000-0000000000f1', '7a000000-0000-4000-8000-0000000000a0', 'Made-up one'),
  ('7a000000-0000-4000-8000-0000000000f2', '7a000000-0000-4000-8000-0000000000a0', 'Made-up two');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select '7a000000-0000-4000-8000-0000000000a0', case when x like '1%' then '7a000000-0000-4000-8000-0000000000f1'::uuid else '7a000000-0000-4000-8000-0000000000f2'::uuid end,
       pg_temp.u(x), current_date - 3
  from unnest(array['11','12','13','14','15','21','22','23']) x;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('7a000000-0000-4000-8000-0000000000a0', '7a000000-0000-4000-8000-0000000000f2', pg_temp.u('21'), pg_temp.u('22'), 'buddy', current_date - 3);
-- Sister 15 is on a full pause today.
insert into public.pauses (space_id, user_id, start_day, end_day)
values ('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('15'), current_date - 3, current_date + 10);

-- Something in each queue: sister 11's voice note and the admin's own, a pause request, a problem.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, status, submitted_at) values
  ('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), pg_temp.u('11'), current_date - 1, 'reflection_note', now() + interval '1 day', 300, 'submitted', now()),
  ('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('02'), pg_temp.u('02'), current_date - 1, 'reflection_note', now() + interval '1 day', 300, 'submitted', now());
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason) values
  ('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('12'), current_date + 2, current_date + 9, true, 'A made-up reason that is long enough.');
insert into public.problem_reports (space_id, user_id, message) values ('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('13'), 'Made up.');
-- A reported Community post and a reported family message: Moderation lists both (470000).
insert into public.community_posts (id, space_id, author_id, kind, body, anonymous)
values ('7a000000-0000-4000-8000-0000000000c1', '7a000000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'rant', 'Made up.', false);
insert into public.community_reports (post_id, reporter_id, reason) values ('7a000000-0000-4000-8000-0000000000c1', pg_temp.u('12'), 'Made up');
insert into public.family_posts (id, space_id, family_id, author_id, kind, body)
values ('7a000000-0000-4000-8000-0000000000c2', '7a000000-0000-4000-8000-0000000000a0', '7a000000-0000-4000-8000-0000000000f1', pg_temp.u('11'), 'text', 'Made up.');
insert into public.family_reports (message_id, reporter_id, reason) values ('7a000000-0000-4000-8000-0000000000c2', pg_temp.u('12'), 'Made up');

-- What no_buddy says about each of them.
select set_eq($$ select user_id::text || ' ' || why from private.no_buddy('7a000000-0000-4000-8000-0000000000a0') $$,
  $$ values (pg_temp.u('11')::text || ' pair'), (pg_temp.u('12')::text || ' pair'), (pg_temp.u('13')::text || ' pair'),
            (pg_temp.u('14')::text || ' alone'), (pg_temp.u('15')::text || ' paused'), (pg_temp.u('23')::text || ' pair') $$,
  'three sisters who can pair, a brother with no other brother, a sister on a pause, and someone with no gender yet');

select pg_temp.as_user(pg_temp.u('01'));
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'no_buddy')::int, 4, 'no buddy: the four who can be paired now');
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'no_buddy_paused')::int, 1, 'apart: on a full pause');
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'no_buddy_alone')::int, 1, 'apart: nobody left to pair with');
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'no_family')::int, 1, 'one member with no family');
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'missed')::int, 2, 'the owner confirms both voice notes');
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'requests')::int, 1, 'one pause request');
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'problems')::int, 1, 'one problem');
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'reports')::int,
  jsonb_array_length(public.community_review_queue('7a000000-0000-4000-8000-0000000000a0')),
  'reported: the post and the family message, as many as Moderation lists');
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'extensions')::int, 0, 'the owner counts requests for more time');
select pg_temp.as_user(pg_temp.u('02'));
select is((public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') ->> 'missed')::int, 1, 'an admin isn''t asked to confirm their own');
select ok(public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') -> 'extensions' = 'null'::jsonb, 'requests for more time are the owner''s');
select pg_temp.as_user(pg_temp.u('11'));
select throws_ok($$ select public.admin_waiting('7a000000-0000-4000-8000-0000000000a0') $$, '42501', null, 'a member can''t read it');
reset role;

-- Pairing two sisters leaves the third with nobody: the number an admin works on reaches zero for sisters.
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('7a000000-0000-4000-8000-0000000000a0', '7a000000-0000-4000-8000-0000000000f1', pg_temp.u('11'), pg_temp.u('12'), 'buddy', current_date);
select is((private.admin_waiting('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('01')) ->> 'no_buddy')::int, 1,
  'after pairing two sisters, only the one with no gender yet can still be paired');

-- The 9pm notice: the same things, in Admin home's words, or nothing.
select is(private.queue_whatsapp_waiting('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('01'), (current_date + time '20:59') at time zone 'Africa/Lagos'), 0,
  'not before 9pm');
select is(private.queue_whatsapp_waiting('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('01'), (current_date + time '21:05') at time zone 'Africa/Lagos'), 1,
  'at 9pm it goes');
select is((select title || ' | ' || body from public.notifications where user_id = pg_temp.u('01') and dedupe_key like 'wa-waiting:%'),
  '8 things are waiting for you | 2 reported posts and messages · 2 voice notes and proofs to confirm · 1 pause or action change · 1 member with no family · 1 member with no buddy · 1 problem reported.',
  'what it says: everything, with Admin home''s numbers');
delete from public.miss_items where space_id = '7a000000-0000-4000-8000-0000000000a0';
delete from public.pause_requests where space_id = '7a000000-0000-4000-8000-0000000000a0';
delete from public.problem_reports where space_id = '7a000000-0000-4000-8000-0000000000a0';
update public.community_reports set reviewed_at = now() where post_id = '7a000000-0000-4000-8000-0000000000c1';
update public.family_reports set reviewed_at = now() where message_id = '7a000000-0000-4000-8000-0000000000c2';
update public.memberships set role = 'admin' where user_id = pg_temp.u('31');
update public.memberships set status = 'left' where user_id = pg_temp.u('23');
select is(private.queue_whatsapp_waiting('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('02'), (current_date + time '21:05') at time zone 'Africa/Lagos'), 0,
  'nothing waiting: nothing is said');

-- One report, the next evening: "1 reported post or message" (Muheez, #830 24 Dec).
update public.family_reports set reviewed_at = null where message_id = '7a000000-0000-4000-8000-0000000000c2';
select private.queue_whatsapp_waiting('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('01'), (current_date + 1 + time '21:05') at time zone 'Africa/Lagos');
select is((select title || ' | ' || body from public.notifications where user_id = pg_temp.u('01')
             and dedupe_key = 'wa-waiting:' || (current_date + 1)::text),
  '1 thing is waiting for you | 1 reported post or message.',
  'one report: "1 reported post or message"');

-- The body holds 200 characters (#830 24 Dec): parts in their order, stopping at the first that doesn't fit whole.
-- Stand-in counts, so every case is exact; rolled back with the rest.
create temp table stand_in (counts jsonb);
create or replace function private.admin_waiting(p_space uuid, p_user uuid) returns jsonb language sql as $f$
  select counts from stand_in $f$;
create function pg_temp.notice(p_day integer) returns text language sql as $f$
  select title || ' | ' || body from public.notifications where user_id = pg_temp.u('01') and dedupe_key = 'wa-waiting:' || (current_date + p_day)::text $f$;
create function pg_temp.evening(p_day integer, p_counts jsonb) returns void language plpgsql as $f$
begin
  delete from stand_in; insert into stand_in values (p_counts);
  perform private.queue_whatsapp_waiting('7a000000-0000-4000-8000-0000000000a0', pg_temp.u('01'), (current_date + p_day + time '21:05') at time zone 'Africa/Lagos');
end $f$;

-- All eight waiting, in double figures.
select pg_temp.evening(2, '{"reports":50,"missed":99,"extensions":99,"requests":99,"no_family":99,"no_buddy":99,"problems":99,"shop":99}');
select is(split_part(pg_temp.notice(2), ' | ', 1), '743 things are waiting for you', 'all eight in double figures: the title has the full total');
select is(split_part(pg_temp.notice(2), ' | ', 2),
  '50 reported posts and messages · 99 voice notes and proofs to confirm · 99 requests for more time · 99 pauses and action changes · 99 members with no family · 99 members with no buddy.',
  'all eight in double figures: 200 or under, ending on a whole part');
-- An evening that comes to exactly 200: everything fits.
select pg_temp.evening(3, '{"reports":2,"missed":2,"extensions":2,"requests":2,"no_family":2,"no_buddy":2,"problems":2}');
select is(char_length(split_part(pg_temp.notice(3), ' | ', 2)) || ' ' || split_part(pg_temp.notice(3), ' | ', 2),
  '200 2 reported posts and messages · 2 voice notes and proofs to confirm · 2 requests for more time · 2 pauses and action changes · 2 members with no family · 2 members with no buddy · 2 problems reported.',
  'exactly 200 characters: every part goes in');
-- Problems don't fit whole: the body stops there, and the shorter shop line further down doesn't take its place.
select pg_temp.evening(4, '{"reports":1,"missed":2,"extensions":2,"requests":10,"no_family":10,"no_buddy":10,"problems":10,"shop":1}');
select is(pg_temp.notice(4),
  '46 things are waiting for you | 1 reported post or message · 2 voice notes and proofs to confirm · 2 requests for more time · 10 pauses and action changes · 10 members with no family · 10 members with no buddy.',
  'it stops at the first part that doesn''t fit, not skipping to a shorter one');

select * from finish();
rollback;
