-- LONGER-EXCUSED (20270222997600). Made-up members; PRAYERS-APART from Wed 10 March 2027; rolled back.
--   s1: a sister in Spaces A and B (A first), five own actions.   s2: another sister.   b1: a brother.   a9: A's owner.
-- The longer choice's most days: 40 here, in this test only. Shipped, the setting is empty.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(31);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.u(t text) returns uuid language sql immutable as $$ select ('fe600000-0000-4000-8000-0000000000' || t)::uuid $$;
create function pg_temp.sp(t text) returns uuid language sql immutable as $$ select ('fe600000-0000-4000-8000-00000000' || t || 'a1')::uuid $$;
insert into auth.users (id, email) select pg_temp.u(t), 'le-' || t || '@example.test' from unnest(array['51','52','b1','a9']) t;
update public.profiles set first_name = 'Member', time_zone = 'Africa/Lagos', gender = case when id in (pg_temp.u('51'), pg_temp.u('52')) then 'sister' else 'brother' end
 where id in (select pg_temp.u(t) from unnest(array['51','52','b1','a9']) t);
insert into public.spaces (id, slug, name) values (pg_temp.sp('aa'), 'le-a', 'A'), (pg_temp.sp('bb'), 'le-b', 'B');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note)
values (pg_temp.sp('aa'), true, false, false, false), (pg_temp.sp('bb'), true, false, false, false);
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.sp('aa'), pg_temp.u(t), case t when 'a9' then 'owner' else 'member' end::public.space_role, '2027-01-01' from unnest(array['51','52','b1','a9']) t;
insert into public.memberships (space_id, user_id, role, created_at) values (pg_temp.sp('bb'), pg_temp.u('51'), 'member', '2027-01-15');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values (gen_random_uuid(), pg_temp.sp('aa'), pg_temp.u('51'), '2027-03-01', 'faith', 'Goal', 30, 'days');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select g.space_id, g.owner_id, g.id, 'Action ' || k, date '2027-03-01' from public.goals g cross join generate_series(1, 5) k where g.owner_id = pg_temp.u('51');
update public.tasks set effective_from = '2027-03-01' where builtin is not null and owner_id = pg_temp.u('51');
update public.space_settings set prayers_apart_from = '2027-03-10' where space_id in (pg_temp.sp('aa'), pg_temp.sp('bb'));

create function pg_temp.as_user(t text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(t), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- Call as a member at a time: 'ok …' or the error's message.
create function pg_temp.try(t text, p_at text, p_sql text) returns text language plpgsql as $$
declare v jsonb;
begin
  perform set_config('wmt.test_now', p_at, true);
  begin
    perform pg_temp.as_user(t);
    execute p_sql into v;
    reset role;
    return 'ok ' || case when jsonb_typeof(v) = 'object' and v ? 'ends_on' and (select count(*) from jsonb_object_keys(v)) = 1
                         then v ->> 'ends_on' else coalesce(v::text, '') end;
  exception when others then
    return sqlerrm;
  end;
end $$;

-- 1. Shipped: no longer choice, and nothing to show for one -----------------------------------------------------------
select is(pg_temp.try('51', '2027-03-01 09:00+00', $$ select public.my_excused_options() $$) like '%"longest": null%', true,
  'LE-1: no number set: my_excused_options says longest is null, so no screen shows one');
select is(pg_temp.try('51', '2027-03-01 09:00+00', $$ select public.start_excused('2027-03-17', true) $$), 'no_longer_choice',
  'LE-2: no number set: the longer choice is refused');
select is(pg_temp.try('51', '2027-03-01 09:00+00', $$ select public.start_excused('2027-03-17') $$), 'bad_back_date',
  'LE-3: and 16 days the usual way is refused, as now');
select is(pg_temp.try('51', '2027-03-01 09:00+00', $$ select public.start_excused(p_back_on => '2027-03-08') $$), 'ok 2027-03-08',
  'LE-4: yesterday''s app, with p_back_on only: as before');

-- 2. Extend while it runs ---------------------------------------------------------------------------------------------
select is(pg_temp.try('51', '2027-03-03 09:00+00', $$ select public.extend_excused('2027-03-16') $$), 'ok 2027-03-16',
  'LE-5: extended to 15 days from its start, without ending it');
select is(pg_temp.try('51', '2027-03-03 09:00+00', $$ select public.extend_excused('2027-03-17') $$), 'bad_back_date',
  'LE-6: not past its most days');
select is(pg_temp.try('51', '2027-03-03 09:00+00', $$ select public.extend_excused('2027-03-10') $$), 'bad_back_date',
  'LE-7: an earlier end is ending, not extending');
select is(pg_temp.try('52', '2027-03-03 09:00+00', $$ select public.extend_excused('2027-03-10') $$), 'not_excused',
  'LE-8: with nothing running there''s nothing to extend');
select is((select count(*)::int from public.excused_periods where user_id = pg_temp.u('51')), 1, 'LE-9: still one period');
select is(pg_temp.try('51', '2027-03-04 09:00+00', $$ select '"ended"'::jsonb from (select public.end_excused()) x $$), 'ok "ended"', 'LE-9b: she ends it');

-- 3. The longer choice, with 40 days (test only) ----------------------------------------------------------------------
update private.excused_settings set longest_days = 40;
select is(pg_temp.try('52', '2027-03-01 09:00+00', $$ select public.start_excused('2027-04-10', true) $$), 'ok 2027-04-10',
  'LE-10: the longer choice: 40 days');
select is(pg_temp.try('52', '2027-03-01 09:00+00', $$ select public.extend_excused('2027-04-11') $$), 'bad_back_date',
  'LE-11: not past 40');
select is(pg_temp.try('b1', '2027-03-01 09:00+00', $$ select public.start_excused('2027-03-05', true) $$), 'sisters_only', 'LE-12: sisters only');
select is(pg_temp.try('b1', '2027-03-01 09:00+00', $$ select coalesce(public.my_excused_options()::text, 'null') $$), 'ok null',
  'LE-13: a brother gets nothing');
select is(pg_temp.try('52', '2027-03-02 09:00+00', $$ select public.my_excused_options() -> 'current' $$),
  'ok {"long": true, "latest": "2027-04-10", "ends_on": "2027-04-10", "starts_on": "2027-03-01"}', 'LE-14: her own period, with how far it can go');
update private.excused_settings set longest_days = null;
select is(pg_temp.try('52', '2027-03-02 09:00+00', $$ select public.extend_excused('2027-04-09') $$), 'bad_back_date',
  'LE-15: if the number is cleared, a longer period can''t be extended past 15 days');

-- 4. The reminder on the last day ------------------------------------------------------------------------------------
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('51'), '2027-03-10', '2027-03-12');
select set_config('wmt.test_now', '2027-03-11 16:30+00', true);   -- 5:30pm in Lagos
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('51') and dedupe_key like 'excused-ends:%'), 0, 'LE-16: not before 6pm');
select set_config('wmt.test_now', '2027-03-11 17:30+00', true);   -- 6:30pm in Lagos, the day before she's back
select private.queue_due_notifications();
select private.queue_due_notifications();
select results_eq($$ select space_id, title, body, urgent from public.notifications where user_id = pg_temp.u('51') and dedupe_key = 'excused-ends:2027-03-12' $$,
  $$ values (pg_temp.sp('aa'), 'A reminder for tomorrow', 'Open WMT to see it.', true) $$,
  'LE-17: on the last day, once, in her first Space only; nothing on a locked screen says what it is');
select set_config('wmt.test_now', '2027-03-10 17:30+00', true);
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('51') and dedupe_key like 'excused-ends:%'), 1, 'LE-18: not on other days');

-- 5. Ran out, not finished: once, the end put back over the days just closed ------------------------------------------
-- The 12th and 13th close as missed: back by the period's end, she ticked her own actions and no prayer.
create function pg_temp.own_done(p_day date) returns void language sql as $$
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, (p_day + time '12:00') at time zone 'UTC', gen_random_uuid()
    from public.tasks t where t.owner_id = pg_temp.u('51') and t.builtin is null and t.space_id = pg_temp.sp('aa')
$$;
select set_config('wmt.test_now', '2027-03-12 12:00+00', true); select pg_temp.own_done('2027-03-12');
select set_config('wmt.test_now', '2027-03-13 12:00+00', true); select pg_temp.own_done('2027-03-13');
select set_config('wmt.test_now', '2027-03-14 06:00+00', true);
select private.close_member_day(pg_temp.sp('aa'), pg_temp.u('51'), d::date) from generate_series('2027-03-12'::date, '2027-03-13'::date, interval '1 day') d;
select is((select string_agg(status::text, ',' order by day) from public.day_results where user_id = pg_temp.u('51') and space_id = pg_temp.sp('aa') and day >= '2027-03-12'),
  'missed,missed', 'LE-19: the two days after they ran out closed as missed (prayers due)');
select is(pg_temp.try('51', '2027-03-14 09:00+00', $$ select public.my_excused_options() -> 'reopen' $$),
  'ok {"long": false, "latest": "2027-03-25", "ended_on": "2027-03-12", "starts_on": "2027-03-10"}', 'LE-20: her Today can offer to put the end back');
select is(pg_temp.try('51', '2027-03-14 09:00+00', $$ select public.reopen_excused('2027-03-26') $$), 'bad_back_date', 'LE-21: not past 15 days from its start');
select is(pg_temp.try('51', '2027-03-14 09:00+00', $$ select public.reopen_excused('2027-03-17') $$), 'ok 2027-03-17', 'LE-22: put back to the 17th');
select is((select string_agg(status::text, ',' order by day) from public.day_results where user_id = pg_temp.u('51') and space_id = pg_temp.sp('aa') and day >= '2027-03-12'),
  'perfect,perfect', 'LE-23: and the two days closed again, inside it: her own actions, no prayer due');
select is(pg_temp.try('51', '2027-03-14 09:00+00', $$ select public.reopen_excused('2027-03-18') $$), 'not_reopenable', 'LE-24: once only');
select is((select count(*)::int from public.audit_log where details::text like '%excus%'), 0, 'LE-25: nothing logged that says why');
-- Ended by her, or ran out more than 7 days ago: not offered.
insert into public.excused_periods (user_id, starts_on, ends_on, ended_early_on) values (pg_temp.u('52'), '2027-05-01', '2027-05-10', '2027-05-04');
select is(pg_temp.try('52', '2027-05-06 09:00+00', $$ select coalesce(public.my_excused_options() -> 'reopen', 'null') $$), 'ok null', 'LE-26: ended by her: not offered');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('52'), '2027-06-01', '2027-06-05');
select is(pg_temp.try('52', '2027-06-13 09:00+00', $$ select public.reopen_excused('2027-06-15') $$), 'not_reopenable', 'LE-27: ran out more than 7 days ago: not offered');

-- 6. Hers alone -------------------------------------------------------------------------------------------------------
select pg_temp.as_user('a9');
select is((select count(*)::int from public.excused_periods where user_id in (pg_temp.u('51'), pg_temp.u('52'))), 0, 'LE-28: the owner reads none of her periods');
reset role;
select pg_temp.as_user('52');
select is((select count(*)::int from public.excused_periods where user_id = pg_temp.u('51')), 0, 'LE-29: another sister reads none either');
reset role;
select is(has_table_privilege('authenticated', 'private.excused_settings', 'select'), false, 'LE-30: the setting is the server''s only');

select * from finish();
rollback;
