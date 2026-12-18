-- D-05, Muheez's answer of 16 Dec (#27): an open pardon request holds that day's deadlines for the member
-- until the panel decides; a refusal blocks from then on, never before. Own rows only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(19);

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



create function pg_temp.owed(p_user text, p_at text) returns text language sql security definer as $$
  select coalesce(string_agg(day || ' ' || kind, ', ' order by day, kind), 'nothing')
    from private.overdue_items('d5b00000-0000-4000-8000-0000000000a1', p_user::uuid, p_at::timestamptz) $$;

-- u1 misses Wednesday the 10th. Her note and her buddy's (u2) are due at 9am on the 11th (8am UTC), her donation on the 13th.
select pg_temp.at('2027-03-10 22:05+00');
select private.close_member_day('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-10');

-- No request: blocked at the deadline, as before.
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11 08:30+00'), '2027-03-10 reflection_note', 'no pardon asked for: past 9am her note is overdue');
select pg_temp.at('2027-03-11 08:30+00');
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('d5b00000-0000-4000-8000-0000000000c1', '2027-03-11') $$, 'P0001', 'ticking_blocked', 'and she can''t tick');
reset role;

-- Asked at 7am: 9am passes and she keeps ticking.
insert into public.pardon_requests (id, space_id, member_id, day, requested_by, created_at) values
  ('d5b00000-0000-4000-8000-0000000000d1', 'd5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'd5b00000-0000-4000-8000-0000000000e2', '2027-03-11 06:00+00');
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11 08:30+00'), 'nothing', 'a pardon request is open: past 9am nothing blocks her');
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e1');
select lives_ok($$ select pg_temp.tick('d5b00000-0000-4000-8000-0000000000c1', '2027-03-11') $$, 'a pardon request is open: she can tick');
reset role;
select is((pg_temp.item('d5b00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).status::text, 'open', 'her note is still owed, only held');
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-14 08:30+00'), 'nothing', 'the same day''s donation is held too');
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e2', '2027-03-11 08:30+00'), '2027-03-10 buddy_note', 'her buddy''s own note is not held: she asked for the pardon, it isn''t hers');

-- Asked only at 8:20am UTC, after the deadline: blocked in between, free from the request on.
update public.pardon_requests set created_at = '2027-03-11 08:20+00';
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11 08:10+00'), '2027-03-10 reflection_note', 'asked after 9am: she was blocked until then');
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11 08:30+00'), 'nothing', 'asked after 9am: free from the request on');
update public.pardon_requests set created_at = '2027-03-11 06:00+00';

-- Another day's item still blocks.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds) values
  ('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-09', 'reflection_note', '2027-03-10 08:00+00', 300);
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-11 08:30+00'), '2027-03-09 reflection_note', 'an item from another day still blocks');
delete from public.miss_items where day = '2027-03-09' and space_id = 'd5b00000-0000-4000-8000-0000000000a1';

-- Still undecided at the lock on the 11th: the day isn't a blocked day, it is judged on its ticks.
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e1');
select lives_ok($$ select pg_temp.tick('d5b00000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'she finishes the day');
reset role;
select pg_temp.at('2027-03-11 22:05+00');
select private.close_member_day('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-11');
select is((select status::text from public.day_results where user_id = 'd5b00000-0000-4000-8000-0000000000e1' and day = '2027-03-11'), 'perfect', 'locked while the panel was deciding: the day counts');

-- Refused at 10am on the 12th: blocked from then, not before, and the 11th stands when it is worked out again.
update public.pardon_requests set status = 'rejected', decided_at = '2027-03-12 09:00+00';
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-12 08:59+00'), 'nothing', 'refused at 10am: nothing blocked her a minute before');
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-12 09:00+00'), '2027-03-10 reflection_note', 'refused at 10am: blocked from then on');
select pg_temp.at('2027-03-12 09:30+00');
select pg_temp.act_as('d5b00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('d5b00000-0000-4000-8000-0000000000c1', '2027-03-12') $$, 'P0001', 'ticking_blocked', 'refused: she can''t tick until she sends it');
-- AUD-01 (17 Dec): "overdue" is judged when the tick reaches us, so a phone's earlier time no longer gets past the block.
select throws_ok($$ select pg_temp.tick('d5b00000-0000-4000-8000-0000000000c1', '2027-03-12', '2027-03-12 08:00+00') $$, 'P0001', 'ticking_blocked',
  'AUD-01: a tick stamped before the refusal but sent after it is blocked too');
reset role;
select private.close_member_day('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-11');
select is((select status::text from public.day_results where user_id = 'd5b00000-0000-4000-8000-0000000000e1' and day = '2027-03-11'), 'perfect', 'the refusal isn''t backdated: the 11th still counts');

-- Granted: the day's items are void and nothing blocks.
update public.pardon_requests set status = 'granted', decided_at = '2027-03-12 09:00+00';
select private.close_member_day('d5b00000-0000-4000-8000-0000000000a1', 'd5b00000-0000-4000-8000-0000000000e1', '2027-03-10');
select is(pg_temp.owed('d5b00000-0000-4000-8000-0000000000e1', '2027-03-14 08:30+00'), 'nothing', 'granted: nothing is owed');

select ok(not has_function_privilege('authenticated', 'private.overdue_items(uuid,uuid,timestamptz)', 'execute')
      and not has_function_privilege('anon', 'private.overdue_items(uuid,uuid,timestamptz)', 'execute'), 'who can call it is unchanged');

select * from finish();
rollback;
