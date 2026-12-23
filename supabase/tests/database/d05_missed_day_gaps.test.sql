-- D-05, gaps found on 16 Dec (#27): one uploaded file clears one missed-day item, and a member who is
-- asked to send an item again is told. The same Space as test 12; own rows only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(15);
-- PAUSED-DAYS: this file needs several days owed in a row, so its days closed before that rule began.
update private.rule_dates set starts_at = 'infinity' where rule = 'paused_days_add_nothing';

insert into auth.users (id, email) values
  ('d5b00000-0000-4000-8000-0000000000e1', 'd5b-u1@example.test'),
  ('d5b00000-0000-4000-8000-0000000000e2', 'd5b-u2@example.test'),
  ('d5b00000-0000-4000-8000-0000000000e3', 'd5b-admin@example.test'),
  ('d5b00000-0000-4000-8000-0000000000e4', 'd5b-u4@example.test');
update public.profiles set gender = 'sister'
 where id in ('d5b00000-0000-4000-8000-0000000000e1', 'd5b00000-0000-4000-8000-0000000000e2');

insert into public.spaces (id, slug, name) values
  ('d5b00000-0000-4000-8000-0000000000a1', 'd5b-wmt', 'Missed'),
  ('d5b00000-0000-4000-8000-0000000000a2', 'd5b-gentle', 'Reflection only');
insert into public.space_settings (space_id, miss_pledge_kobo) values ('d5b00000-0000-4000-8000-0000000000a1', 500000);
insert into public.space_settings (space_id, miss_buddy_note, miss_pledge_kobo) values ('d5b00000-0000-4000-8000-0000000000a2', false, null);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'member', '2027-03-10 06:00+00'),
  ('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e2', 'member', '2027-03-10 06:00+00'),
  ('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e3', 'admin', '2027-03-10 06:00+00'),
  ('d5b00000-0000-4000-8000-0000000000a2', 'd5b00000-0000-4000-8000-0000000000e4', 'member', '2027-03-10 06:00+00');
insert into public.buddy_families (id, space_id, name) values
  ('d5b00000-0000-4000-8000-0000000000f1', 'd5b00000-0000-4000-8000-0000000000a1', 'Missed family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000f1',
   'd5b00000-0000-4000-8000-0000000000e1', 'd5b00000-0000-4000-8000-0000000000e2', 'buddy', '2027-03-01');

insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d5b00000-0000-4000-8000-0000000000b1', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers'),
  ('d5b00000-0000-4000-8000-0000000000b4', 'd5b00000-0000-4000-8000-0000000000a2', 'd5b00000-0000-4000-8000-0000000000e4', '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('d5b00000-0000-4000-8000-0000000000c1', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'd5b00000-0000-4000-8000-0000000000b1', 'Fajr', '2027-03-10'),
  ('d5b00000-0000-4000-8000-0000000000c2', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'd5b00000-0000-4000-8000-0000000000b1', 'Quran', '2027-03-10'),
  ('d5b00000-0000-4000-8000-0000000000c4', 'd5b00000-0000-4000-8000-0000000000a2', 'd5b00000-0000-4000-8000-0000000000e4', 'd5b00000-0000-4000-8000-0000000000b4', 'Walk', '2027-03-10');

-- Uploaded files (F-07): a long enough reflection, a short one, a proof, a buddy note.
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('d5b00000-0000-4000-8000-0000000000f1', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 300),
  ('d5b00000-0000-4000-8000-0000000000f2', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 100),
  ('d5b00000-0000-4000-8000-0000000000f3', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'donation_proof', 'image/jpeg', 1000, null),
  ('d5b00000-0000-4000-8000-0000000000f4', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'buddy_note', 'audio/webm', 1000, 130);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.item(p_member text, p_day text, p_kind text) returns public.miss_items language sql as $$
  select * from public.miss_items where member_id = p_member::uuid and day = p_day::date and kind = p_kind::public.miss_item_kind
$$;
create function pg_temp.tick(p_task text, p_day text, p_at text default null) returns jsonb language sql as $$
  select public.set_task_done(p_task::uuid, p_day::date, true, gen_random_uuid(), p_at::timestamptz)
$$;


insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('d5b00000-0000-4000-8000-0000000000f5', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 300),
  ('d5b00000-0000-4000-8000-0000000000f6', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e2', 'buddy_note', 'audio/webm', 1000, 130);
create function pg_temp.told() returns bigint language sql security definer as $$
  select count(*) from public.notifications where dedupe_key like 'item-again:%' and space_id = 'd5b00000-0000-4000-8000-0000000000a1' $$;

-- u1 misses the 10th and the 11th.
select pg_temp.at('2027-03-10 22:05+00');
select private.close_member_day('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-10');
select pg_temp.at('2027-03-11 22:05+00');
select private.close_member_day('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-11');

-- One file, one item --------------------------------------------------------------------------------
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.submit_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, 'd5b00000-0000-4000-8000-0000000000f1') $$, 'D-05: her recording clears the 10th');
select throws_ok($$ select public.submit_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id, 'd5b00000-0000-4000-8000-0000000000f1') $$, 'P0001', 'file_already_used',
  'D-05: the same recording can''t clear the 11th too');
select is(((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).status::text), 'open', 'D-05: the 11th stays open');
select lives_ok($$ select public.submit_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id, 'd5b00000-0000-4000-8000-0000000000f5') $$, 'D-05: a new recording does');
select lives_ok($$ select public.submit_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'donation')).id, 'd5b00000-0000-4000-8000-0000000000f3') $$, 'D-05: a donation proof clears the 10th');
select throws_ok($$ select public.submit_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11', 'donation')).id, 'd5b00000-0000-4000-8000-0000000000f3') $$, 'P0001', 'file_already_used',
  'D-05: the same proof can''t clear the 11th too');
reset role;

-- Asked again: the member is told --------------------------------------------------------------------
select pg_temp.at('2027-03-12 01:00+00');   -- 2am in Lagos, in quiet hours
select is(pg_temp.told(), 0::bigint, 'D-05: nothing is sent for handing items in');
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e3');
select public.review_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, false, 'Too quiet to hear.');
select public.review_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'donation')).id, false, 'The amount is cut off.');
select public.review_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id, true);
reset role;
select results_eq($$ select title, body, url like '/today/item/%', urgent from public.notifications
    where dedupe_key like 'item-again:%' and user_id = 'd5b00000-0000-4000-8000-0000000000e1' order by body $$,
  $$ values ('Please send it again', 'An admin asked you to redo your voice note. Open it to see why. You can keep ticking until 9am Fri 12 Mar.', true, false),
            ('Please send it again', 'An admin asked you to upload your donation proof again. Open it to see why.', true, false) $$,
  'D-05: she is told about each item to send again, and where; the confirmed one sends nothing');
select is((select count(*) from public.notifications where dedupe_key like 'item-again:%' and user_id <> 'd5b00000-0000-4000-8000-0000000000e1' and space_id = 'd5b00000-0000-4000-8000-0000000000a1'), 0::bigint,
  'D-05: nobody else is');
select ok(not exists (select 1 from public.notifications where dedupe_key like 'item-again:%' and space_id = 'd5b00000-0000-4000-8000-0000000000a1' and body ~ 'quiet|cut off'),
  'D-05: the admin''s own words stay in the app, not on a lock screen');
select ok((select min(send_after) >= '2027-03-12 04:00+00' from public.notifications where dedupe_key like 'item-again:%' and space_id = 'd5b00000-0000-4000-8000-0000000000a1'),
  'D-05: it waits until quiet hours end (5am)');

-- The same file again for the same item is fine (as before), and a second ask tells her again.
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.submit_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, 'd5b00000-0000-4000-8000-0000000000f1') $$, 'D-05: she can send the same file for the same item');
reset role;
update public.miss_items set submitted_at = submitted_at + interval '1 minute' where id = (pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id;
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e3');
select public.review_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, false, 'Still too quiet.');
reset role;
select is(pg_temp.told(), 3::bigint, 'D-05: asked a second time, she is told a second time');

-- A buddy note: the buddy who owes it is told, not the member who missed.
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e2');
select public.submit_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'buddy_note')).id, 'd5b00000-0000-4000-8000-0000000000f6');
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e3');
select public.review_miss_item((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'buddy_note')).id, false, 'Please record it again.');
reset role;
select is((select string_agg(user_id::text, ',') from public.notifications where dedupe_key like 'item-again:' || (pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'buddy_note')).id || ':%'),
  'd5b00000-0000-4000-8000-0000000000e2', 'D-05: for a buddy note, the buddy who owes it is told');

select ok(not has_function_privilege('anon', 'public.submit_miss_item(uuid,uuid)', 'execute')
      and not has_function_privilege('anon', 'public.review_miss_item(uuid,boolean,text)', 'execute')
      and has_function_privilege('authenticated', 'public.submit_miss_item(uuid,uuid)', 'execute')
      and has_function_privilege('authenticated', 'public.review_miss_item(uuid,boolean,text)', 'execute'), 'D-05: who can call them is unchanged');

select * from finish();
rollback;
