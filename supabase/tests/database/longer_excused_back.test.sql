-- LONGER-EXCUSED, the Reviewer's four changes (#830, 27 Dec 18:51). Made-up members (5e0-*); rolled back.
--   1. Putting the days back never makes a day worse: 8 of 10 that counted stays counted, not 6 of 8 missed.
--   2. A missed day that turns round gets everything a late tick does: the days it blocked are put right (the buddy's too),
--      what was owed is cancelled, the member and the buddy hear it in the usual words, and nothing names excused days.
--   3. From the short choice she can extend into the longer one, counted from the day it started.
--   4. "They've finished" closes the put-back box for good.
-- e1 (a sister, buddy of e2) has 10 own actions; c9 and ca are set aside on excused days. Her period ran out on 8 March.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(43);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5e000000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.tick(p_task text, p_day text, p_made text) returns jsonb language sql as $$
  select public.set_task_done(pg_temp.id(p_task), p_day::date, true, gen_random_uuid(), p_made::timestamptz, private.rules_now()) $$;
create function pg_temp.close(p_user text, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.id('a1'), pg_temp.id(p_user), p_day::date)::text $$;
create function pg_temp.day(p_user text, p_day text) returns text language sql as $$
  select status::text || ' ' || pct from public.day_results where user_id = pg_temp.id(p_user) and day = p_day::date $$;
create function pg_temp.items(p_member text, p_day text) returns text language sql as $$
  select string_agg(kind || ':' || status, ',' order by kind::text) from public.miss_items where member_id = pg_temp.id(p_member) and day = p_day::date $$;
create function pg_temp.told(p_user text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = pg_temp.id(p_user) and title = 'A missed day was undone' $$;
-- Call as a member at a time: 'ok …' or the error's message.
create function pg_temp.try(p_user text, p_at text, p_sql text) returns text language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.at(p_at);
  begin
    perform pg_temp.act_as(p_user);
    execute p_sql into v;
    reset role;
    return 'ok ' || coalesce(v ->> 'ends_on', v::text, '');
  exception when others then
    reset role;
    return sqlerrm;
  end;
end $$;

insert into auth.users (id, email) select pg_temp.id(t), '5e0-' || t || '@example.test' from unnest(array['e1','e2','e3','e4','e5']) t;
update public.profiles set first_name = 'Member', time_zone = 'Africa/Lagos', gender = 'sister'
 where id in (select pg_temp.id(t) from unnest(array['e1','e2','e3','e4','e5']) t);
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5e0-back', 'Sample Circle');
insert into public.space_settings (space_id, miss_pledge_kobo, salah_built_in) values (pg_temp.id('a1'), 500000, false);
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.id('a1'), pg_temp.id(t), 'member', '2027-02-01 06:00+00' from unnest(array['e1','e2','e3','e4','e5']) t;
insert into public.buddy_families (id, space_id, name) values (pg_temp.id('f1'), pg_temp.id('a1'), 'Sample family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e1'), pg_temp.id('e2'), 'buddy', '2027-02-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.id('b1'), pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-01', 'health', 'Goal', 30, 'days'),
  (pg_temp.id('b2'), pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-01', 'health', 'Goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.id('c' || to_hex(k)), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Action ' || k, '2027-03-01'
  from generate_series(1, 10) k;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  (pg_temp.id('d0'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Walk', '2027-03-01');
update public.tasks set excused = true where id in (pg_temp.id('c9'), pg_temp.id('ca'));
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.id('e1'), '2027-03-01', '2027-03-08');   -- back on the 8th

-- 8 March: 8 of 10, both set-aside actions among them. 9 March: 7 of 10, the set-aside two not ticked. -----------------
select pg_temp.at('2027-03-08 21:00+00');
select pg_temp.act_as('e1');
select pg_temp.tick('c' || k, '2027-03-08', '2027-03-08 20:00+00') from unnest(array['1','2','3','4','5','6','9','a']) k;
reset role;
select pg_temp.act_as('e2');
select pg_temp.tick('d0', '2027-03-08', '2027-03-08 20:00+00');
reset role;
select pg_temp.at('2027-03-08 22:05+00');
select is(pg_temp.close('e1', '2027-03-08') || ' ' || pg_temp.day('e1', '2027-03-08'), 'met met 80', '(setup) her 8th counts: 8 of 10');
select pg_temp.close('e2', '2027-03-08');

select pg_temp.at('2027-03-09 21:00+00');
select pg_temp.act_as('e1');
select pg_temp.tick('c' || k, '2027-03-09', '2027-03-09 20:00+00') from generate_series(1, 7) k;
reset role;
select pg_temp.act_as('e2');
select pg_temp.tick('d0', '2027-03-09', '2027-03-09 20:00+00');
reset role;
select pg_temp.at('2027-03-09 22:05+00');
select is(pg_temp.close('e1', '2027-03-09') || ' ' || pg_temp.day('e1', '2027-03-09'), 'missed missed 70', '(setup) her 9th is missed: 7 of 10');
select is(pg_temp.close('e2', '2027-03-09'), 'perfect', '(setup) her buddy''s 9th is perfect');
select is(pg_temp.items('e1', '2027-03-09'), 'buddy_note:open,donation:open,reflection_note:open',
  '(setup) she owes a reflection and a donation; her buddy owes her a buddy note');

-- 10 March: nothing sent by 9am, so both are blocked all day. ----------------------------------------------------------
select pg_temp.at('2027-03-10 22:05+00');
select is(pg_temp.close('e1', '2027-03-10'), 'missed', '(setup) her 10th is missed, blocked');
select is(pg_temp.close('e2', '2027-03-10'), 'missed', '(setup) so is her buddy''s: the buddy note was overdue');

-- 11 March, 10:00 Lagos: she wasn't finished. She puts the days back, to the 14th. -------------------------------------
select is(pg_temp.try('e1', '2027-03-11 09:00+00', $$ select public.reopen_excused('2027-03-14') $$), 'ok 2027-03-14',
  'LEB-1: the days are put back');
-- 1. Never worse.
select is(pg_temp.day('e1', '2027-03-08'), 'met 80',
  'LEB-2: her 8th keeps its better result, 8 of 10 (80): set aside, it would be 6 of 8 (75) and missed');
-- 2. Everything a late tick does.
select is(pg_temp.day('e1', '2027-03-09'), 'met 87', 'LEB-3: her 9th counts now: 7 of 8');
select is(pg_temp.items('e1', '2027-03-09'), 'buddy_note:void,donation:void,reflection_note:void',
  'LEB-4: what was owed for it is cancelled, the buddy''s note too');
select is((select status::text from public.day_results where user_id = pg_temp.id('e1') and day = '2027-03-10'), 'pardoned',
  'LEB-5: her 10th, missed only because the 9th blocked it, is put right');
select is((select status::text from public.day_results where user_id = pg_temp.id('e2') and day = '2027-03-10'), 'pardoned',
  'LEB-6: so is her buddy''s 10th, blocked only by the note for her 9th');
select is(pg_temp.told('e1'), 1, 'LEB-7: she hears it in the usual words');
select is(pg_temp.told('e2'), 1, 'LEB-8: and so does her buddy');
select is((select count(*)::int from public.notifications where user_id in (pg_temp.id('e1'), pg_temp.id('e2'))
            and (title || body) ilike '%excus%'), 0, 'LEB-9: no notice names excused days');
select is((select count(*)::int from public.audit_log a where a.space_id = pg_temp.id('a1') and (a.action || a.details::text) ilike '%excus%'), 0,
  'LEB-10: nothing in the group''s log, which admins read, names excused days');
select is((select count(*)::int from public.audit_log where space_id = pg_temp.id('a1') and action = 'day.counted_late'
            and target_id = pg_temp.id('e1') and details ->> 'day' = '2027-03-09'), 1, 'LEB-11: the turned day is in the log once');

-- 3. From the short choice to the longer one (40 days, in this test only). ----------------------------------------------
update private.excused_settings set longest_days = 40;
select is(pg_temp.try('e3', '2027-03-01 09:00+00', $$ select public.start_excused('2027-03-10') $$), 'ok 2027-03-10', '(setup) the short choice');
select is(pg_temp.try('e3', '2027-03-03 09:00+00', $$ select public.extend_excused('2027-03-20') $$), 'bad_back_date',
  'LEB-12: the short choice still can''t go past 15 days');
select is(pg_temp.try('e3', '2027-03-03 09:00+00', $$ select public.extend_excused('2027-04-11', true) $$), 'bad_back_date',
  'LEB-13: the longer one counts from the day it started: not past 10 April');
select is(pg_temp.try('e3', '2027-03-03 09:00+00', $$ select public.extend_excused('2027-04-10', true) $$), 'ok 2027-04-10',
  'LEB-14: extended into the longer choice, to its 40th day');
select is((select long from public.excused_periods where user_id = pg_temp.id('e3')), true, 'LEB-15: and it is the longer one now');
update private.excused_settings set longest_days = null;
select is(pg_temp.try('e4', '2027-03-01 09:00+00', $$ select public.start_excused('2027-03-10') $$), 'ok 2027-03-10', '(setup) another short one');
select is(pg_temp.try('e4', '2027-03-03 09:00+00', $$ select public.extend_excused('2027-03-12', true) $$), 'no_longer_choice',
  'LEB-16: with no number set there is no longer choice to extend into');

-- 4. "They've finished" closes the box for good. -------------------------------------------------------------------------
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.id('e5'), '2027-03-01', '2027-03-08');
select is(pg_temp.try('e5', '2027-03-11 09:00+00', $$ select public.my_excused_options() -> 'reopen' $$),
  'ok {"long": false, "latest": "2027-03-16", "ended_on": "2027-03-08", "starts_on": "2027-03-01"}', '(setup) the put-back box shows');
select is(pg_temp.try('e5', '2027-03-11 09:00+00', $$ select to_jsonb(public.decline_reopen_excused()) $$), 'ok ""',
  'LEB-17: "They''ve finished"');
select is(pg_temp.try('e5', '2027-03-11 09:00+00', $$ select public.my_excused_options() -> 'reopen' $$), 'ok null',
  'LEB-18: the box is gone');
select is(pg_temp.try('e5', '2027-03-11 09:00+00', $$ select public.reopen_excused('2027-03-14') $$), 'not_reopenable',
  'LEB-19: and the days can''t be put back after it');

-- c684, 1: 15 days used, three days late, the number set: put back with the longer choice (Reviewer 19:58). --------------
-- A second group with no notes owed and no blocked days. e7 sets aside x1 on excused days; she ticks only x2.
insert into auth.users (id, email) values (pg_temp.id('e6'), '5e0-e6@example.test'), (pg_temp.id('e7'), '5e0-e7@example.test');
update public.profiles set first_name = 'Member', time_zone = 'Africa/Lagos', gender = 'sister' where id in (pg_temp.id('e6'), pg_temp.id('e7'));
insert into public.spaces (id, slug, name) values (pg_temp.id('a2'), '5e0-back-2', 'Second Circle');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note)
values (pg_temp.id('a2'), false, false, false, false);
insert into public.memberships (space_id, user_id, role, created_at)
values (pg_temp.id('a2'), pg_temp.id('e6'), 'member', '2027-02-01 06:00+00'), (pg_temp.id('a2'), pg_temp.id('e7'), 'member', '2027-02-01 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.id('b6'), pg_temp.id('a2'), pg_temp.id('e6'), '2027-03-01', 'health', 'Goal', 30, 'days'),
  (pg_temp.id('b7'), pg_temp.id('a2'), pg_temp.id('e7'), '2027-03-01', 'health', 'Goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from, excused) values
  (pg_temp.id('d6'), pg_temp.id('a2'), pg_temp.id('e6'), pg_temp.id('b6'), 'Walk', '2027-03-01', false),
  (pg_temp.id('d7'), pg_temp.id('a2'), pg_temp.id('e7'), pg_temp.id('b7'), 'Set aside', '2027-03-01', true),
  (pg_temp.id('d8'), pg_temp.id('a2'), pg_temp.id('e7'), pg_temp.id('b7'), 'Kept', '2027-03-01', false);
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.id('e7'), '2027-03-01', '2027-03-16');   -- all 15 days
create function pg_temp.close2(p_user text, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.id('a2'), pg_temp.id(p_user), p_day::date)::text $$;
create function pg_temp.st2(p_day text) returns text language sql as $$
  select status::text from public.day_results where space_id = pg_temp.id('a2') and user_id = pg_temp.id('e7') and day = p_day::date $$;
do $$
declare d text;
begin
  foreach d in array array['2027-03-16', '2027-03-17', '2027-03-18'] loop
    perform pg_temp.at(d || ' 21:00+00');
    perform pg_temp.act_as('e7');
    perform pg_temp.tick('d8', d, d || ' 20:00+00');
    reset role;
    perform pg_temp.at(d || ' 22:05+00');
    perform pg_temp.close2('e7', d);
  end loop;
end $$;
select is(pg_temp.st2('2027-03-16') || ',' || pg_temp.st2('2027-03-17') || ',' || pg_temp.st2('2027-03-18'), 'missed,missed,missed',
  '(setup) three days missed after her 15 days: one of two actions each day');
select is(pg_temp.try('e7', '2027-03-19 09:00+00', $$ select public.my_excused_options() -> 'reopen' $$), 'ok null',
  'LEB-24: with no number set, nothing can be put back after all 15 days, as now');
update private.excused_settings set longest_days = 40;
select is(pg_temp.try('e7', '2027-03-19 09:00+00', $$ select public.my_excused_options() -> 'reopen' $$),
  'ok {"long": false, "latest": "2027-03-16", "ended_on": "2027-03-16", "starts_on": "2027-03-01"}',
  'LEB-25: with the number set, the box shows: the short choice has run out, the longer one still reaches past today');
select is(pg_temp.try('e7', '2027-03-19 09:00+00', $$ select public.reopen_excused('2027-03-25') $$), 'bad_back_date',
  'LEB-26: the short choice can''t put them back');
select is(pg_temp.try('e7', '2027-03-19 09:00+00', $$ select public.reopen_excused('2027-04-11', true) $$), 'bad_back_date',
  'LEB-27: the longer one counts from the day they started: not past 10 April');
select is(pg_temp.try('e7', '2027-03-19 09:00+00', $$ select public.reopen_excused('2027-03-25', true) $$), 'ok 2027-03-25',
  'LEB-28: put back with the longer choice');
select is(pg_temp.st2('2027-03-16') || ',' || pg_temp.st2('2027-03-17') || ',' || pg_temp.st2('2027-03-18'), 'perfect,perfect,perfect',
  'LEB-29: and the three days close again: the set-aside action leaves, the one she ticked is all of it');
select is((select long::text || ' ' || reopened::text from public.excused_periods where user_id = pg_temp.id('e7')), 'true true',
  'LEB-30: it is the longer one now, and put back once');
update private.excused_settings set longest_days = null;

-- c684, 2: a late tick and excused days put back leave the same shape of row. -----------------------------------------
select pg_temp.at('2027-03-12 22:05+00');
select is(pg_temp.close2('e6', '2027-03-12'), 'missed', '(setup) e6''s 12th is missed: nothing reached us');
select pg_temp.at('2027-03-13 09:00+00');
select pg_temp.act_as('e6');
select pg_temp.tick('d6', '2027-03-12', '2027-03-12 20:00+00');
reset role;
create function pg_temp.shapes(p_user text) returns jsonb language sql as $$
  select jsonb_agg(distinct jsonb_build_object('action', a.action, 'table', a.target_table, 'actor', a.actor_id,
           'keys', (select jsonb_agg(k order by k) from jsonb_object_keys(a.details) k)))
    from public.audit_log a where a.target_id = pg_temp.id(p_user) and a.action like 'day.%' $$;
select is(pg_temp.shapes('e6'), pg_temp.shapes('e7'),
  'LEB-31: the late tick and the days put back leave the same shapes of row: same actions, table, actor and fields');
select is((select string_agg(distinct a.action, ',' order by a.action) from public.audit_log a where a.target_id = pg_temp.id('e7') and a.action like 'day.%'),
  'day.corrected,day.counted_late', 'LEB-32: the close''s own day.corrected, then day.counted_late, for both');

-- How long the box stays if she presses neither button (Reviewer 19:36): until the days can no longer be put back. That's
-- 7 days after they ended, or sooner once the period's most days have passed; then "Not praying these days?" is back.
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.id('e2'), '2027-03-05', '2027-03-08');
select is(pg_temp.try('e2', '2027-03-15 09:00+00', $$ select public.my_excused_options() -> 'reopen' -> 'ended_on' $$), 'ok "2027-03-08"',
  'LEB-20: 7 days after they ended, the box still shows');
select is(pg_temp.try('e2', '2027-03-16 09:00+00', $$ select public.my_excused_options() -> 'reopen' $$), 'ok null',
  'LEB-21: on the 8th day it gives way by itself');
select is(pg_temp.try('e4', '2027-03-12 09:00+00', $$ select public.my_excused_options() -> 'reopen' -> 'ended_on' $$), 'ok "2027-03-10"',
  'LEB-22: a short period that ended on the 10th can be put back on the 12th');
select is(pg_temp.try('e4', '2027-03-16 09:00+00', $$ select public.my_excused_options() -> 'reopen' $$), 'ok null',
  'LEB-23: and gives way sooner, once its 15 days from the start have passed');

select * from finish();
rollback;
