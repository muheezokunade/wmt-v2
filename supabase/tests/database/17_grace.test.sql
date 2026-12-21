-- D-06: leave, pardons, comeback mode, pause. Done when: credits carry over to max 2; a member
-- cannot request their own pardon; with a panel of 5, 3 yes votes grant it and 2 do not; a
-- rejected request refunds nothing. Space G (WMT rules); m (Lagos) joined July 2026, b is her
-- buddy, r1..r5 are the pardon panel, a is an admin. Own rows only (F-09 restore test).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(30);

insert into auth.users (id, email)
select ('d6000000-0000-4000-8000-0000000000' || x)::uuid, 'd6-' || x || '@example.test'
  from unnest(array['e1', 'e2', 'c1', 'c2', 'c3', 'c4', 'c5', 'ea']) x;
-- e1 = m, e2 = b (buddy), c1..c5 = the panel, ea = admin
update public.profiles set gender = 'sister' where id::text like 'd6000000-%';
insert into public.spaces (id, slug, name) values ('d6000000-0000-4000-8000-0000000000a1', 'd6-grace', 'Grace');
insert into public.space_settings (space_id) values ('d6000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role, created_at)
select 'd6000000-0000-4000-8000-0000000000a1', id, case when id::text like '%ea' then 'admin'::public.space_role else 'member' end, '2026-07-05 09:00+00'
  from auth.users where id::text like 'd6000000-%';
insert into public.buddy_families (id, space_id, name) values ('d6000000-0000-4000-8000-0000000000f1', 'd6000000-0000-4000-8000-0000000000a1', 'Grace family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000f1',
   'd6000000-0000-4000-8000-0000000000e1', 'd6000000-0000-4000-8000-0000000000e2', 'buddy', '2026-07-05');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d6000000-0000-4000-8000-0000000000b1', 'd6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1', '2026-09-01', 'faith', 'Salah', 150, 'prayers');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select ('d6000000-0000-4000-8000-0000000000d' || n)::uuid, 'd6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1',
       'd6000000-0000-4000-8000-0000000000b1', 'Action ' || n, '2026-09-01'
  from generate_series(1, 4) n;
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values
  ('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e2', 25, 'test', 'd6-coins');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'd6000000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.coins(p_user text) returns integer language sql as $$
  select coins from public.member_stats where space_id = 'd6000000-0000-4000-8000-0000000000a1' and user_id = ('d6000000-0000-4000-8000-0000000000' || p_user)::uuid
$$;
create function pg_temp.day_status(p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = 'd6000000-0000-4000-8000-0000000000e1' and day = p_day::date
$$;

-- Leave: credits carry over, to a maximum of 2 -------------------------------------------------------
select pg_temp.at('2026-09-10 10:00+00');
select pg_temp.act_as('e1');
select is(public.my_leave('d6000000-0000-4000-8000-0000000000a1') ->> 'this_month', '2',
  'two unused months (July, August) carry to 2 in September, never more');
select is(public.book_leave('d6000000-0000-4000-8000-0000000000a1', '2026-09-15'), 1, 'she books one; one left');
select is(public.book_leave('d6000000-0000-4000-8000-0000000000a1', '2026-09-16'), 0, 'and the second');
select throws_ok($$ select public.book_leave('d6000000-0000-4000-8000-0000000000a1', '2026-09-17') $$, 'P0001', 'no_leave_left', 'no third');
select is(public.my_leave('d6000000-0000-4000-8000-0000000000a1') ->> 'next_month', '1', 'nothing carries from a used-up month: October has 1');
select throws_ok($$ select public.book_leave('d6000000-0000-4000-8000-0000000000a1', '2026-09-10') $$, 'P0001', 'book_ahead', 'booked a day ahead');
select throws_ok($$ select public.book_leave('d6000000-0000-4000-8000-0000000000a1', '2026-11-02') $$, 'P0001', 'too_far', 'only this month or next');
select lives_ok($$ select public.cancel_leave('d6000000-0000-4000-8000-0000000000a1', '2026-09-16') $$, 'cancelled before the day');
select is(public.my_leave('d6000000-0000-4000-8000-0000000000a1') ->> 'this_month', '1', 'which gives the credit back');

-- Pardons --------------------------------------------------------------------------------------------
reset role;
select pg_temp.at('2026-09-11 22:05+00');
select is(private.close_member_day('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1', '2026-09-11')::text,
  'missed', 'm misses the 11th');
select pg_temp.at('2026-09-12 10:00+00');
select pg_temp.act_as('e2');
select throws_ok($$ select public.request_pardon('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1', '2026-09-11') $$,
  'P0001', 'panel_too_small', 'there must be a panel of at least 3');
select pg_temp.act_as('ea');
select public.set_pardon_reviewer('d6000000-0000-4000-8000-0000000000a1', ('d6000000-0000-4000-8000-0000000000c' || n)::uuid, true)
  from generate_series(1, 5) n;
select pg_temp.act_as('e1');
select throws_ok($$ select public.request_pardon('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1', '2026-09-11') $$,
  'P0001', 'own_pardon', 'a member cannot request their own pardon');
select pg_temp.act_as('c1');
select throws_ok($$ select public.request_pardon('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1', '2026-09-11') $$,
  '42501', 'not_the_buddy', 'only her buddy can');
select pg_temp.act_as('e2');
select ok(public.request_pardon('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1', '2026-09-11') is not null,
  'her buddy stands in');
select is(pg_temp.coins('e2'), 15, 'for 10 coins');

-- Her buddy on the panel can't vote on her day.
select pg_temp.act_as('ea');
select public.set_pardon_reviewer('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e2', true);
select pg_temp.act_as('e2');
select throws_ok($$ select public.vote_pardon((select id from public.pardon_requests where day = '2026-09-11'
                                               and member_id = 'd6000000-0000-4000-8000-0000000000e1'), true) $$,
  'P0001', 'own_buddy', 'a reviewer cannot vote on their own buddy');
select pg_temp.act_as('ea');
select public.set_pardon_reviewer('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e2', false);

create function pg_temp.vote(p_reviewer text, p_day text, p_yes boolean) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act_as(p_reviewer);
  v := public.vote_pardon((select id from public.pardon_requests where day = p_day::date
                            and member_id = 'd6000000-0000-4000-8000-0000000000e1'), p_yes);
  reset role;
  return v;
end $$;
reset role;
select is(pg_temp.vote('c1', '2026-09-11', true), 'open', 'panel of 5: one yes');
select is(pg_temp.vote('c2', '2026-09-11', true), 'open', 'two yes votes do not grant it');
select is(pg_temp.vote('c3', '2026-09-11', true), 'granted', 'three yes votes do');
select is(pg_temp.day_status('2026-09-11'), 'pardoned', 'the day is pardoned');
select is(pg_temp.coins('e2'), 30, 'her buddy gets 10 back plus 5');
select is((select count(*)::int from public.miss_items where member_id = 'd6000000-0000-4000-8000-0000000000e1'
            and day = '2026-09-11' and status <> 'void'), 0, 'and the day''s missed-day items are voided');

-- A rejected request refunds nothing.
select pg_temp.at('2026-09-12 22:05+00');
select private.close_member_day('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1', '2026-09-12');
select pg_temp.at('2026-09-13 10:00+00');
select pg_temp.act_as('e2');
select public.request_pardon('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e1', '2026-09-12');
reset role;
select pg_temp.vote('c1', '2026-09-12', true);
select pg_temp.vote('c2', '2026-09-12', true);
select pg_temp.vote('c3', '2026-09-12', false);
select is(pg_temp.vote('c4', '2026-09-12', false), 'open', '2 yes and 2 no: still open');
select is(pg_temp.vote('c5', '2026-09-12', false), 'rejected', '3 no: rejected');
select is(pg_temp.coins('e2'), 20, 'a rejected request refunds nothing');

-- Pause (DEC-24) -----------------------------------------------------------------------------------------
-- (Her buddy note for the 12th is overdue, which would rightly block a pause: settle it first.)
update public.miss_items set status = 'confirmed', confirmed_at = '2026-09-13 07:00+00' where owner_id = 'd6000000-0000-4000-8000-0000000000e2';
-- PAUSE-REQUEST: a member asks and an admin approves; she can no longer book one herself.
select pg_temp.act_as('e2');
select throws_ok($$ select public.book_pause('d6000000-0000-4000-8000-0000000000a1', '2026-09-20', 10) $$, '42501',
  'permission denied for function book_pause', 'PAUSE-REQUEST: a member can no longer book a pause herself');
select public.request_pause('d6000000-0000-4000-8000-0000000000a1', '2026-09-20', '2026-09-29', true, '{}',
  'Travelling for my sister''s wedding.');
select is((select status from public.pause_requests), 'waiting', 'PAUSE-REQUEST: she asks for a 10-day pause instead');
select pg_temp.act_as('ea');
select public.decide_pause_request((select id from public.pause_requests where user_id = 'd6000000-0000-4000-8000-0000000000e2'), true);
select results_eq($$ select start_day, end_day from public.pauses where user_id = 'd6000000-0000-4000-8000-0000000000e2' and cancelled_at is null $$,
  $$ values ('2026-09-20'::date, '2026-09-29'::date) $$, 'PAUSE-REQUEST: an admin approves it: a 10-day pause');
reset role;
select pg_temp.at('2026-09-21 22:05+00');
select is(private.close_member_day('d6000000-0000-4000-8000-0000000000a1', 'd6000000-0000-4000-8000-0000000000e2', '2026-09-21')::text,
  'paused', 'a paused day is paused: no coins, the streak frozen');

-- Comeback mode -----------------------------------------------------------------------------------------
select pg_temp.act_as('e1');
select throws_ok($$ select public.start_comeback('d6000000-0000-4000-8000-0000000000a1',
                      array['d6000000-0000-4000-8000-0000000000d1', 'd6000000-0000-4000-8000-0000000000d2',
                            'd6000000-0000-4000-8000-0000000000d3', 'd6000000-0000-4000-8000-0000000000d4']::uuid[]) $$,
  'P0001', 'one_to_three', 'comeback mode: up to 3 focus actions');

select * from finish();
rollback;
