-- UNDO-MISS (Muheez, 22 Dec): an admin undoes a day that wrongly counted as missed. The day stops being missed (as a
-- granted pardon does), what it asked for is cancelled, and later days missed only because of it are undone with it.
-- Lagos, lock 11pm (22:00Z), notes due 9am the next day (08:00Z), donation 72 hours after the lock.
-- A and B are buddies; C is on their own, with an unpaid fee; O and P are admins; D's buddy Q is an admin too. Synthetic; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(46);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('undo-miss-' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(x), 'undo-' || x || '@example.test' from unnest(array['a','b','c','d','o','p','q','z']) x;
update public.profiles set time_zone = 'Africa/Lagos', first_name = initcap(split_part(email, '@', 1))
  from auth.users au where au.id = profiles.id and au.email like 'undo-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('space'), 'undo-miss', 'UNDO-MISS, disposable');
insert into public.space_settings (space_id, miss_pledge_kobo) values (pg_temp.u('space'), 500000);
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.u('space'), pg_temp.u(x), (case when x in ('o','p','q') then 'admin' else 'member' end)::public.space_role, '2027-03-01 06:00+00'
  from unnest(array['a','b','c','d','o','p','q']) x;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('family'), pg_temp.u('space'), 'Undo');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values (pg_temp.u('space'), pg_temp.u('family'), least(pg_temp.u('a'), pg_temp.u('b')), greatest(pg_temp.u('a'), pg_temp.u('b')), 'buddy', '2027-03-01'),
       (pg_temp.u('space'), pg_temp.u('family'), least(pg_temp.u('d'), pg_temp.u('q')), greatest(pg_temp.u('d'), pg_temp.u('q')), 'buddy', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.u('goal-' || x), pg_temp.u('space'), pg_temp.u(x), '2027-03-01', 'faith', 'Goal', 30, 'days' from unnest(array['a','b','c','d','o','q']) x;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.u('task-' || x), pg_temp.u('space'), pg_temp.u(x), pg_temp.u('goal-' || x), 'Read', '2027-03-09' from unnest(array['a','b','c','d','o','q']) x;

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.done(p text, p_day text) returns void language sql as $$
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  values (pg_temp.u('space'), pg_temp.u('task-' || p), pg_temp.u(p), p_day::date, true, (p_day || ' 07:00+00')::timestamptz, gen_random_uuid()) $$;
create function pg_temp.closes(p_day text, variadic p_who text[]) returns text language plpgsql as $$
declare x text; v text := '';
begin
  perform pg_temp.at(p_day || ' 22:01+00');
  foreach x in array p_who loop v := v || x || ' ' || private.close_member_day(pg_temp.u('space'), pg_temp.u(x), p_day::date) || ' '; end loop;
  return btrim(v);
end $$;
create function pg_temp.days(p text) returns text language sql security definer as $$
  select string_agg(to_char(day, 'DD') || ' ' || status, ', ' order by day) from public.day_results where user_id = pg_temp.u(p) $$;
create function pg_temp.owes(p text) returns integer language sql security definer as $$
  select count(*)::int from public.miss_items where owner_id = pg_temp.u(p) and status in ('open', 'submitted') $$;
create function pg_temp.streak(p text) returns integer language sql security definer as $$
  select streak from public.member_stats where user_id = pg_temp.u(p) $$;
create function pg_temp.undo(p text, p_day text, p_reason text default 'The app was down and ticks did not save.') returns jsonb language sql as $$
  select public.undo_missed_day(pg_temp.u('space'), pg_temp.u(p), p_day::date, p_reason) $$;

-- 9 March: A, B and C all have a good day. 10 March: A's tick never saved, and so did C's.
select pg_temp.at('2027-03-09 08:00+00');
select pg_temp.done('a', '2027-03-09'), pg_temp.done('b', '2027-03-09'), pg_temp.done('c', '2027-03-09');
select is(pg_temp.closes('2027-03-09', 'a', 'b', 'c'), 'a perfect b perfect c perfect', 'setup: a good day each');
select pg_temp.at('2027-03-10 08:00+00');
select pg_temp.done('b', '2027-03-10');
select is(pg_temp.closes('2027-03-10', 'a', 'b', 'c', 'o'), 'a missed b perfect c missed o missed', 'setup: A, C and the admin O miss the 10th');
-- Nobody sends the notes, so ticking is blocked and the next days are missed too: A's, and B's for the buddy note.
select pg_temp.at('2027-03-11 08:30+00');
select pg_temp.act_as('a');
select throws_ok($$ select public.set_task_done(pg_temp.u('task-a'), '2027-03-11', true, gen_random_uuid(), null) $$, 'P0001', 'ticking_blocked',
  'setup: A cannot tick on the 11th');
reset role;
-- C also has an unpaid fee past its grace from the 11th, and spent 50 coins to clear the 10th's donation.
insert into public.member_plans (id, space_id, name, amount_kobo) values (pg_temp.u('plan'), pg_temp.u('space'), 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, grace_ends_at)
values (pg_temp.u('space'), pg_temp.u('c'), pg_temp.u('plan'), 'past_due', '2027-02-06', '2027-03-06', '2027-03-06', '2027-03-11 10:00+00');
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values (pg_temp.u('space'), pg_temp.u('c'), 100, 'setup', 'setup-undo');
select pg_temp.act_as('c');
select lives_ok($$ select public.bail_out_miss_item((select id from public.miss_items where owner_id = pg_temp.u('c') and kind = 'donation')) $$, 'setup: C clears the donation with 50 coins');
reset role;
select is(pg_temp.closes('2027-03-11', 'a', 'b', 'c'), 'a missed b missed c missed', 'setup: the 11th is missed: blocked');
select is(pg_temp.closes('2027-03-12', 'a', 'b'), 'a missed b missed', 'setup: and the 12th, blocked by the 11th');
select is(pg_temp.streak('a'), 0, 'setup: A''s streak is gone');

-- Who can, and what they must give.
select pg_temp.at('2027-03-13 09:00+00');
select pg_temp.act_as('a');
select throws_ok($$ select pg_temp.undo('a', '2027-03-10') $$, '42501', 'not_allowed', 'UNDO-MISS-1: a member can''t undo a missed day');
select throws_ok($$ select public.missed_days_for_admin(pg_temp.u('space')) $$, '42501', 'not_allowed', 'UNDO-MISS-2: or see the admins'' list');
select pg_temp.act_as('o');
select throws_ok($$ select pg_temp.undo('a', '2027-03-10', 'too short') $$, '22023', 'reason_too_short', 'UNDO-MISS-3: an admin gives a reason');
select throws_ok($$ select pg_temp.undo('a', '2027-03-09') $$, 'P0001', 'not_missed', 'UNDO-MISS-4: only a missed day');
select throws_ok($$ select pg_temp.undo('o', '2027-03-10') $$, '42501', 'own_day', 'UNDO-MISS-5: nobody undoes their own; another admin does');
select throws_ok($$ select pg_temp.undo('z', '2027-03-10') $$, 'P0002', 'not_found', 'UNDO-MISS-6: only this Space''s members');
select is((select string_agg((d ->> 'day') || case when (d ->> 'blocked')::boolean then ' blocked' else '' end, ', ' order by d ->> 'day')
             from jsonb_array_elements(public.missed_days_for_admin(pg_temp.u('space')) -> 'missed') d where d -> 'member' ->> 'id' = pg_temp.u('a')::text),
  '2027-03-10, 2027-03-11 blocked, 2027-03-12 blocked', 'UNDO-MISS-7: the list shows each missed day, and which were blocked');

-- Undoing the 10th undoes everything that followed only from it.
select is((select string_agg((d ->> 'first_name') || ' ' || (d ->> 'day'), ', ' order by d ->> 'day', d ->> 'first_name')
             from jsonb_array_elements(pg_temp.undo('a', '2027-03-10') -> 'undone') d),
  'Undo-A 2027-03-10, Undo-A 2027-03-11, Undo-B 2027-03-11, Undo-A 2027-03-12, Undo-B 2027-03-12',
  'UNDO-MISS-8: the 10th, and the days A and the buddy B missed because of it');
reset role;
select is(pg_temp.days('a'), '09 perfect, 10 pardoned, 11 pardoned, 12 pardoned', 'UNDO-MISS-9: none of A''s days counts as missed');
select is(pg_temp.days('b'), '09 perfect, 10 perfect, 11 pardoned, 12 pardoned', 'UNDO-MISS-10: nor B''s, blocked by the buddy note');
select is(pg_temp.owes('a') + pg_temp.owes('b'), 0, 'UNDO-MISS-11: neither owes a voice note or a donation');
select is(pg_temp.streak('a')::text || ' ' || pg_temp.streak('b'), '1 2', 'UNDO-MISS-12: both streaks are back');
select is((select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = pg_temp.u('a') and key like 'day:%' and day between '2027-03-10' and '2027-03-12'), 0,
  'UNDO-MISS-13: an undone day itself earns no coins');
select pg_temp.act_as('a');
select lives_ok($$ select public.set_task_done(pg_temp.u('task-a'), '2027-03-13', true, gen_random_uuid(), null) $$, 'UNDO-MISS-14: A can tick again at once');
reset role;
select is((select string_agg(distinct title, ' | ') from public.notifications where user_id in (pg_temp.u('a'), pg_temp.u('b')) and dedupe_key like 'miss-undone:%'),
  'A missed day was undone', 'UNDO-MISS-15: they are told');
select is((select count(*)::int from public.notifications where space_id = pg_temp.u('space') and dedupe_key like 'miss-undone:%'), 2, 'UNDO-MISS-16: once each, however many days');
select is((select count(*)::int || ' ' || string_agg(details ->> 'reason', ' / ') from public.audit_log where action = 'missed_day.undone' and actor_id = pg_temp.u('o')),
  '5 The app was down and ticks did not save.', 'UNDO-MISS-17: every day is audit-logged, with why on the day the admin chose');
select is(pg_temp.closes('2027-03-13', 'a'), 'a perfect', 'setup: A''s next day is a good one');
select private.close_member_day(pg_temp.u('space'), pg_temp.u('a'), '2027-03-11');
select is(pg_temp.days('a') || ' · ' || pg_temp.streak('a'), '09 perfect, 10 pardoned, 11 pardoned, 12 pardoned, 13 perfect · 2', 'UNDO-MISS-18: closing a day again keeps it undone, and the streak grows');

-- A day that something else blocked too stays missed, and coins spent come back.
select pg_temp.act_as('p');
select is((select jsonb_array_length(pg_temp.undo('c', '2027-03-10') -> 'undone')), 1, 'UNDO-MISS-19: C''s 11th was blocked by the unpaid fee as well');
reset role;
select is(pg_temp.days('c'), '09 perfect, 10 pardoned, 11 missed', 'UNDO-MISS-20: so only the 10th is undone');
select is((select sum(amount)::int from public.coin_ledger where user_id = pg_temp.u('c') and key like 'bail:%'), 0, 'UNDO-MISS-21: the 50 coins are back');

-- Reviewer, 22 Dec: an admin's own day doesn't come undone through a buddy's. D missed the 10th; Q, D's buddy, is an admin.
select pg_temp.at('2027-03-10 08:00+00');
select pg_temp.done('q', '2027-03-10');
select is(pg_temp.closes('2027-03-10', 'd', 'q') || ' ' || pg_temp.closes('2027-03-11', 'd', 'q') || ' ' || pg_temp.closes('2027-03-12', 'd', 'q'),
  'd missed q perfect d missed q missed d missed q missed', 'setup: D''s 10th blocks both of them on the 11th and 12th');
select pg_temp.at('2027-03-13 09:00+00');
select pg_temp.act_as('q');
create temp table by_q as select pg_temp.undo('d', '2027-03-10', 'Her phone was lost that evening.') as j;
select is((select string_agg((d ->> 'first_name') || ' ' || (d ->> 'day'), ', ' order by d ->> 'day') from by_q, jsonb_array_elements(j -> 'undone') d),
  'Undo-D 2027-03-10, Undo-D 2027-03-11', 'UNDO-MISS-29: Q undoes D''s day, and the one it blocked');
select is((select j -> 'kept_own' from by_q), '["2027-03-11"]'::jsonb, 'UNDO-MISS-30: Q''s own day stays missed, and the answer says so');
reset role;
select is(pg_temp.days('q'), '10 perfect, 11 missed, 12 missed', 'UNDO-MISS-31: none of Q''s days changed');
select is(pg_temp.days('d'), '10 pardoned, 11 pardoned, 12 missed', 'UNDO-MISS-32: nor D''s 12th, which Q''s 11th still blocks');
select pg_temp.act_as('p');
select is((select string_agg((d ->> 'first_name') || ' ' || (d ->> 'day'), ', ' order by d ->> 'day', d ->> 'first_name') from jsonb_array_elements(pg_temp.undo('q', '2027-03-11') -> 'undone') d),
  'Undo-Q 2027-03-11, Undo-D 2027-03-12, Undo-Q 2027-03-12', 'UNDO-MISS-33: another admin undoes it, and the rest follows');
select is((select string_agg(distinct d ->> 'reason', ' / ') from jsonb_array_elements(public.missed_days_for_admin(pg_temp.u('space')) -> 'undone') d
            where d -> 'member' ->> 'id' = pg_temp.u('d')::text and (d ->> 'day') < '2027-03-12'), 'Her phone was lost that evening.', 'UNDO-MISS-34: admins read the reason, on the days that followed too');
reset role;

-- The pardon panel first; too old; twice.
insert into public.pardon_requests (space_id, member_id, day, requested_by, status) values (pg_temp.u('space'), pg_temp.u('o'), '2027-03-10', pg_temp.u('b'), 'open');
select pg_temp.act_as('p');
select throws_ok($$ select pg_temp.undo('o', '2027-03-10') $$, 'P0001', 'pardon_open', 'UNDO-MISS-22: a day the pardon panel is voting on waits for the panel');
select throws_ok($$ select pg_temp.undo('c', '2027-03-10') $$, 'P0001', 'not_missed', 'UNDO-MISS-23: a day is undone once');
select pg_temp.at('2027-04-20 09:00+00');
select throws_ok($$ select pg_temp.undo('c', '2027-03-11') $$, 'P0001', 'too_old', 'UNDO-MISS-24: not more than 31 days back');

-- Privacy (Reviewer, 22 Dec): what an admin wrote about someone stays with admins, never the member or the buddy.
select pg_temp.act_as('d');
select is((select count(*)::int from public.missed_day_undos), 0, 'UNDO-MISS-25: a member can''t read the table');
select ok(position('phone was lost' in public.export_my_data()::text) = 0, 'UNDO-MISS-35: D''s own download doesn''t hold the reason');
select is((select string_agg(k, ',' order by k) from jsonb_object_keys(public.export_my_data() -> 'missed_day_undos' -> 0) k), 'day,undone_at', 'UNDO-MISS-36: only the day, and when it was undone');
select pg_temp.act_as('b');
select ok(position('ticks did not save' in public.export_my_data()::text) = 0, 'UNDO-MISS-37: nor does the buddy B''s, about A');
select pg_temp.act_as('c');
select throws_ok($$ insert into public.missed_day_undos (space_id, user_id, day) values (pg_temp.u('space'), pg_temp.u('c'), '2027-03-11') $$,
  '42501', null, 'UNDO-MISS-26: nobody writes the table directly');
reset role;
select ok(not has_function_privilege('anon', 'public.undo_missed_day(uuid, uuid, date, text)', 'execute'), 'UNDO-MISS-27: signed-out visitors can''t call it');
select ok(position('missed_day_undos' in pg_get_functiondef('public.export_my_data()'::regprocedure)) > 0, 'UNDO-MISS-28: it is in Download my data');

select * from finish();
rollback;
