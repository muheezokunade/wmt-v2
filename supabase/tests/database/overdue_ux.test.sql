-- OVERDUE-UX (#27, 19 Dec): my_overdue_items returns exactly what blocks my tick (private.overdue_items), for
-- the Space the tick goes to, with what Today's card needs to name it. Own rows only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(24);

insert into auth.users (id, email) values
  ('0d0e0000-0000-4000-8000-0000000000e1', 'oux-u1@example.test'),
  ('0d0e0000-0000-4000-8000-0000000000e2', 'oux-u2@example.test'),
  ('0d0e0000-0000-4000-8000-0000000000e3', 'oux-out@example.test');
update public.profiles set gender = 'sister', first_name = 'Amina' where id = '0d0e0000-0000-4000-8000-0000000000e1';
update public.profiles set gender = 'sister', first_name = 'Bisi' where id = '0d0e0000-0000-4000-8000-0000000000e2';

insert into public.spaces (id, slug, name) values
  ('0d0e0000-0000-4000-8000-0000000000a1', 'oux-wmt', 'Overdue'),
  ('0d0e0000-0000-4000-8000-0000000000a2', 'oux-paid', 'Paid');
insert into public.space_settings (space_id, miss_pledge_kobo) values ('0d0e0000-0000-4000-8000-0000000000a1', 500000);
insert into public.space_settings (space_id) values ('0d0e0000-0000-4000-8000-0000000000a2');
insert into public.memberships (space_id, user_id, role, created_at) values
  ('0d0e0000-0000-4000-8000-0000000000a1', '0d0e0000-0000-4000-8000-0000000000e1', 'member', '2027-03-10 06:00+00'),
  ('0d0e0000-0000-4000-8000-0000000000a1', '0d0e0000-0000-4000-8000-0000000000e2', 'member', '2027-03-10 06:00+00'),
  ('0d0e0000-0000-4000-8000-0000000000a2', '0d0e0000-0000-4000-8000-0000000000e1', 'member', '2027-03-10 06:00+00');
insert into public.buddy_families (id, space_id, name) values
  ('0d0e0000-0000-4000-8000-0000000000f1', '0d0e0000-0000-4000-8000-0000000000a1', 'Overdue family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('0d0e0000-0000-4000-8000-0000000000a1', '0d0e0000-0000-4000-8000-0000000000f1',
   '0d0e0000-0000-4000-8000-0000000000e1', '0d0e0000-0000-4000-8000-0000000000e2', 'buddy', '2027-03-01');

insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('0d0e0000-0000-4000-8000-0000000000b1', '0d0e0000-0000-4000-8000-0000000000a1', '0d0e0000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers'),
  ('0d0e0000-0000-4000-8000-0000000000b2', '0d0e0000-0000-4000-8000-0000000000a2', '0d0e0000-0000-4000-8000-0000000000e1', '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('0d0e0000-0000-4000-8000-0000000000c1', '0d0e0000-0000-4000-8000-0000000000a1', '0d0e0000-0000-4000-8000-0000000000e1', '0d0e0000-0000-4000-8000-0000000000b1', 'Fajr', '2027-03-10'),
  ('0d0e0000-0000-4000-8000-0000000000c2', '0d0e0000-0000-4000-8000-0000000000a2', '0d0e0000-0000-4000-8000-0000000000e1', '0d0e0000-0000-4000-8000-0000000000b2', 'Walk', '2027-03-10');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.tick(p_task text, p_day text) returns jsonb language sql as $$
  select public.set_task_done(p_task::uuid, p_day::date, true, gen_random_uuid(), null)
$$;
-- What blocks the tick, and what the card reads, as "day kind" lists.
create function pg_temp.server(p_space text, p_user text) returns text language sql security definer as $$
  select coalesce(string_agg(o.day || ' ' || o.kind || ' ' || o.id, ', ' order by o.due_at, o.id), 'nothing')
    from private.overdue_items(p_space::uuid, p_user::uuid, private.rules_now()) o $$;
create function pg_temp.card(p_space text) returns text language sql as $$
  select coalesce(string_agg(o.day || ' ' || case when o.kind = 'membership_fee' then 'donation' else o.kind end || ' ' || o.id, ', ' order by o.due_at, o.id), 'nothing')
    from public.my_overdue_items(p_space::uuid) o $$;

-- Who may call it.
select ok(not has_function_privilege('anon', 'public.my_overdue_items(uuid)', 'execute'), 'signed-out callers can''t call it');
select ok(has_function_privilege('authenticated', 'public.my_overdue_items(uuid)', 'execute'), 'members can');
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e3');
select throws_ok($$ select * from public.my_overdue_items('0d0e0000-0000-4000-8000-0000000000a1') $$, '42501', 'not_allowed', 'not in the Space: refused');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select * from public.my_overdue_items('0d0e0000-0000-4000-8000-0000000000a1') $$, '42501', 'not_signed_in', 'nobody signed in: refused');

-- u1 misses Wednesday the 10th: her note and her buddy u2's are due at 9am on the 11th (8am UTC).
select pg_temp.at('2027-03-10 22:05+00');
select private.close_member_day('0d0e0000-0000-4000-8000-0000000000a1', '0d0e0000-0000-4000-8000-0000000000e1', '2027-03-10');

-- Before the deadline: nothing blocks, nothing shows.
select pg_temp.at('2027-03-11 07:30+00');
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e1');
select is(pg_temp.card('0d0e0000-0000-4000-8000-0000000000a1'), 'nothing', 'before 9am: nothing is overdue');
select lives_ok($$ select pg_temp.tick('0d0e0000-0000-4000-8000-0000000000c1', '2027-03-11') $$, 'and she can tick');
reset role;

-- Past 9am: the tick is refused, and the card names the same item.
select pg_temp.at('2027-03-11 08:30+00');
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('0d0e0000-0000-4000-8000-0000000000c1', '2027-03-11') $$, 'P0001', 'ticking_blocked', 'past 9am her tick is refused');
select is(pg_temp.card('0d0e0000-0000-4000-8000-0000000000a1'), pg_temp.server('0d0e0000-0000-4000-8000-0000000000a1', '0d0e0000-0000-4000-8000-0000000000e1'), 'the card reads exactly the rows that refuse it');
select results_eq(
  $$ select kind, day, due_at, status, note, member_first_name, after_trial from public.my_overdue_items('0d0e0000-0000-4000-8000-0000000000a1') $$,
  $$ values ('reflection_note'::text, '2027-03-10'::date, '2027-03-11 08:00+00'::timestamptz, 'open'::text, null::text, null::text, null::boolean) $$,
  'it names her voice note for Wednesday, due 9am Thursday');
reset role;

-- Her buddy owes a note for Amina's day: the card has Amina's name.
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e2');
select is(pg_temp.card('0d0e0000-0000-4000-8000-0000000000a1'), pg_temp.server('0d0e0000-0000-4000-8000-0000000000a1', '0d0e0000-0000-4000-8000-0000000000e2'), 'her buddy: the same rows as the block');
select results_eq(
  $$ select kind, day, member_first_name from public.my_overdue_items('0d0e0000-0000-4000-8000-0000000000a1') $$,
  $$ values ('buddy_note'::text, '2027-03-10'::date, 'Amina'::text) $$,
  'her buddy''s card names whose day it was');
reset role;

-- The same Space as the tick: in her other Space nothing blocks, and the card there is empty.
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e1');
select is(pg_temp.card('0d0e0000-0000-4000-8000-0000000000a2'), 'nothing', 'her other Space: nothing overdue there');
select lives_ok($$ select pg_temp.tick('0d0e0000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'and she can tick there');
reset role;

-- Sent on WhatsApp and waiting for an admin: still blocking (AUD2-03), and the card can say it's waiting.
update public.miss_items set status = 'submitted', submitted_at = '2027-03-11 08:20+00', submitted_via = 'whatsapp'
 where member_id = '0d0e0000-0000-4000-8000-0000000000e1' and owner_id = member_id and kind = 'reflection_note';
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('0d0e0000-0000-4000-8000-0000000000c1', '2027-03-11') $$, 'P0001', 'ticking_blocked', 'a WhatsApp note waiting for a check still blocks');
select results_eq(
  $$ select kind, status, submitted_via from public.my_overdue_items('0d0e0000-0000-4000-8000-0000000000a1') $$,
  $$ values ('reflection_note'::text, 'submitted'::text, 'whatsapp'::text) $$,
  'and the card sees it is waiting for a check');
reset role;

-- Once an admin confirms it: nothing blocks, nothing shows.
update public.miss_items set status = 'confirmed', confirmed_at = '2027-03-11 08:25+00'
 where member_id = '0d0e0000-0000-4000-8000-0000000000e1' and owner_id = member_id and kind = 'reflection_note';
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e1');
select is(pg_temp.card('0d0e0000-0000-4000-8000-0000000000a1'), 'nothing', 'confirmed: the card is gone');
select lives_ok($$ select pg_temp.tick('0d0e0000-0000-4000-8000-0000000000c1', '2027-03-11') $$, 'and she can tick again');
reset role;

-- The fee past its grace, in the paid Space: a trial that ended unpaid.
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('0d0e0000-0000-4000-8000-0000000000d1', '0d0e0000-0000-4000-8000-0000000000a2', 'Monthly', 500000, 10);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, trial_ends_at, grace_ends_at) values
  ('0d0e0000-0000-4000-8000-0000000000d2', '0d0e0000-0000-4000-8000-0000000000a2', '0d0e0000-0000-4000-8000-0000000000e1',
   '0d0e0000-0000-4000-8000-0000000000d1', 'past_due', '2027-03-05 08:00+00', '2027-03-10 08:00+00');
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('0d0e0000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'P0001', 'ticking_blocked', 'the fee past its grace blocks the paid Space');
select is(pg_temp.card('0d0e0000-0000-4000-8000-0000000000a2'), pg_temp.server('0d0e0000-0000-4000-8000-0000000000a2', '0d0e0000-0000-4000-8000-0000000000e1'), 'the card reads the same fee row');
select results_eq(
  $$ select id, kind, due_at, note, amount_kobo, after_trial from public.my_overdue_items('0d0e0000-0000-4000-8000-0000000000a2') $$,
  $$ values ('0d0e0000-0000-4000-8000-0000000000d2'::uuid, 'membership_fee'::text, '2027-03-10 08:00+00'::timestamptz, null::text, 500000::bigint, true) $$,
  'it is named as the membership fee, with the plan''s price, after a trial');
select is(pg_temp.card('0d0e0000-0000-4000-8000-0000000000a1'), 'nothing', 'and the fee doesn''t show in her other Space');
reset role;

-- A paid month that lapsed: renew, not first payment.
update public.subscriptions set current_period_end = '2027-03-05 08:00+00' where id = '0d0e0000-0000-4000-8000-0000000000d2';
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e1');
select is((select after_trial from public.my_overdue_items('0d0e0000-0000-4000-8000-0000000000a2')), false, 'a lapsed paid month: not after a trial');
reset role;

-- Inside the grace: not overdue yet, nothing shows.
update public.subscriptions set grace_ends_at = '2027-03-12 08:00+00' where id = '0d0e0000-0000-4000-8000-0000000000d2';
select pg_temp.act_as('0d0e0000-0000-4000-8000-0000000000e1');
select is(pg_temp.card('0d0e0000-0000-4000-8000-0000000000a2'), 'nothing', 'inside the grace: nothing on the card');
select lives_ok($$ select pg_temp.tick('0d0e0000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'and the tick goes through');
reset role;

select * from finish();
rollback;
