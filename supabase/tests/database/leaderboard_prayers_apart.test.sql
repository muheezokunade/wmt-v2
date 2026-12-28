-- 20270222998300 LEADERBOARD with PRAYERS-APART (Reviewer, #830): from the group's start date the board, Today and the close
-- read a day the same way. The open day's % is her own actions only; "finished" is all five prayers and every action; "one
-- more tick" counts her own actions only; nobody else learns that only a prayer is left, today or on a closed day.
-- Made-up people. The start date is Friday 1 January 2027; now is 6pm in Lagos that day.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(25);

create function pg_temp.u(n bigint) returns uuid language sql immutable as $$ select ('72000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
set local session_replication_role = replica;
insert into auth.users (id, email) select pg_temp.u(n), 'apart-board-' || n || '@example.test' from generate_series(1, 8) n;
insert into public.spaces (id, slug, name) values (pg_temp.u(101), 'apart-board', 'APART BOARD, disposable');
insert into public.space_settings (space_id) values (pg_temp.u(101));
update public.space_settings set salah_built_in = true, use_member_time_zone = true, daily_standard_pct = 80, prayers_apart_from = '2027-01-01'
 where space_id = pg_temp.u(101);
insert into public.profiles (id, first_name, gender, time_zone)
  select pg_temp.u(n), name, 'sister', 'Africa/Lagos' from (values
    (1, 'Amina'), (2, 'Bisi'), (3, 'Chioma'), (4, 'Dami'), (5, 'Efe'), (6, 'Funmi'), (7, 'Grace'), (8, 'Hauwa')) v(n, name)
  on conflict (id) do update set first_name = excluded.first_name, time_zone = excluded.time_zone;
insert into public.memberships (space_id, user_id, status, created_at)
  select pg_temp.u(101), pg_temp.u(n), 'active', '2026-11-01' from generate_series(1, 8) n on conflict do nothing;
-- Everyone has the five prayers since 1 December. Efe (5) and Funmi (6) have nothing of their own; the rest have two actions.
insert into public.tasks (id, space_id, owner_id, series_id, title, schedule, anchor, builtin, amount, effective_from)
  select pg_temp.u(1000 + n * 10 + i), pg_temp.u(101), pg_temp.u(n), pg_temp.u(1000 + n * 10 + i), initcap(p), 'daily', 'any_time', p::text, 1, '2026-12-01'
    from generate_series(1, 8) n, unnest(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) with ordinality x(p, i);
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select pg_temp.u(200 + n), pg_temp.u(101), pg_temp.u(n), '2027-01-01', 'health', 'Goal ' || n, 30, 'days' from generate_series(1, 8) n where n not in (5, 6);
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from)
  select pg_temp.u(k + n), pg_temp.u(101), pg_temp.u(n), pg_temp.u(200 + n), pg_temp.u(k + n), 'Action ' || k, 'daily', 'any_time', 1, '2027-01-01'
    from generate_series(1, 8) n, (values (300), (400)) v(k) where n not in (5, 6);
-- A closed day in December for each, so 1 January isn't anyone's first prayer day.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
  select pg_temp.u(101), pg_temp.u(n), '2026-12-30', 'met', 7, 6, 85 from generate_series(1, 8) n;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(7), '2026-12-29', '2027-01-04');
-- 1 January, by 6pm:
--   Amina: both actions, all five prayers.   Bisi: both actions, four prayers (Isha left).   Chioma: one action, five prayers.
--   Dami: no action, Fajr only.              Efe: nothing of her own, five prayers.          Funmi: nothing of her own, three prayers.
--   Grace: excused, both actions.            Hauwa: nothing ticked.
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.u(101), pg_temp.u(t), pg_temp.u(o), '2027-01-01', true, '2027-01-01 12:00+00', gen_random_uuid() from (
    select 300 + o as t, o from unnest(array[1, 2, 3, 7]) o
    union all select 400 + o, o from unnest(array[1, 2, 7]) o
    union all select 1000 + o * 10 + i, o from unnest(array[1, 3, 5]) o, generate_series(1, 5) i
    union all select 1000 + 2 * 10 + i, 2 from generate_series(1, 4) i
    union all select 1000 + 4 * 10 + 1, 4
    union all select 1000 + 6 * 10 + i, 6 from generate_series(1, 3) i) v;
set local session_replication_role = origin;
select set_config('wmt.test_now', '2027-01-01 17:00+00', true);

create function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create temp table g as select * from private.group_day(pg_temp.u(101), '2027-01-01');
create temp table j as select n, (private.prayers_apart_judge(pg_temp.u(101), pg_temp.u(n), '2027-01-01', false)).* from generate_series(1, 8) n;
create temp table got (who integer primary key, board jsonb, day jsonb);
grant all on got to authenticated;
do $$ begin for n in 1..8 loop
  perform pg_temp.act(pg_temp.u(n));
  insert into got values (n, public.leaderboard(pg_temp.u(101)), public.my_day(pg_temp.u(101)));
  execute 'reset role';
end loop; end $$;

-- The board and the close agree.
select results_eq($$ select g.user_id, g.pct from g order by 1 $$,
  $$ select pg_temp.u(n), pct from j order by 1 $$, 'APART-BOARD-1: the open day''s % is the close''s, for everyone');
select results_eq($$ select g.user_id, g.finished from g order by 1 $$,
  $$ select pg_temp.u(n), status = 'perfect' from j order by 1 $$, 'APART-BOARD-2: finished is the close''s perfect, for everyone');
select results_eq($$ select g.user_id, g.done, g.total from g order by 1 $$,
  $$ select pg_temp.u(n), done, total from j order by 1 $$, 'APART-BOARD-3: the open day''s count is her own actions, as the close counts them');
-- The board and Today agree.
select results_eq($$ select g.user_id, g.done, g.total from g order by 1 $$,
  $$ select pg_temp.u(who), (day -> 'prayers' ->> 'own_done')::integer, (day -> 'prayers' ->> 'own_total')::integer from got order by 1 $$,
  'APART-BOARD-4: the count behind "one more tick" is the one Today shows her');
select results_eq($$ select g.user_id from g where g.finished order by 1 $$,
  $$ select pg_temp.u(who) from got where (day -> 'prayers' ->> 'own_done') = (day -> 'prayers' ->> 'own_total')
                                           and (day -> 'prayers' ->> 'done')::integer = (day -> 'prayers' ->> 'due')::integer order by 1 $$,
  'APART-BOARD-5: finished on the board is everything done on Today');

-- What each is.
select is((select pct from g where user_id = pg_temp.u(2)), 100, 'APART-BOARD-6: Bisi''s % is her own actions: 100, with Isha left');
select is((select finished from g where user_id = pg_temp.u(2)), false, 'APART-BOARD-7: and she hasn''t finished');
select is((select pct from g where user_id = pg_temp.u(3)), 50, 'APART-BOARD-8: Chioma, one of two actions, five prayers: 50');
select is((select array[pct::text, started::text] from g where user_id = pg_temp.u(4)), array['0', 'true'], 'APART-BOARD-9: Dami, Fajr only: 0%, and she has started');
select is((select array[pct::text, finished::text] from g where user_id = pg_temp.u(5)), array['100', 'true'], 'APART-BOARD-10: Efe, nothing of her own, all five: 100 and finished');
select is((select array[pct::text, finished::text] from g where user_id = pg_temp.u(6)), array['0', 'false'], 'APART-BOARD-11: Funmi, nothing of her own, three prayers: 0');
select is((select array[pct::text, finished::text] from g where user_id = pg_temp.u(7)), array['100', 'true'], 'APART-BOARD-12: Grace, excused, both actions: finished (no prayer is due)');
select is((select array[pct::text, started::text] from g where user_id = pg_temp.u(8)), array['0', 'false'], 'APART-BOARD-13: Hauwa, nothing ticked: not started');

-- What the board says.
select is((select board ->> 'finished' from got where who = 1), '3', 'APART-BOARD-14: three have finished (Amina, Efe, Grace), not Bisi with a prayer left');
select is((select board ->> 'started' from got where who = 1), '7', 'APART-BOARD-15: seven have started, a prayer counting as a start');
select is((select board -> 'me' from got where who = 2), '{"place": 1, "value": 100}'::jsonb,
  'APART-BOARD-16: Bisi is told no "next": one more tick would only be a prayer');
select is((select board -> 'me' from got where who = 3), '{"next": 100, "place": 5, "value": 50, "passes": 0}'::jsonb,
  'APART-BOARD-17: Chioma''s next tick takes her own actions to 100');
select is((select board -> 'me' ->> 'next' from got where who = 6), null, 'APART-BOARD-18: Funmi, nothing of her own: no "next" from a prayer');
select ok(not exists (select 1 from got, jsonb_each(board) e where e.key in ('rows', 'dots') and e.value::text ~ 'Isha|prayer|fajr'),
  'APART-BOARD-19: no board names a prayer');

-- The next day: 1 January has closed. Bisi's day was missed for Isha, at 100% of her own actions; Dami's for an own MUST
-- action (50%); Chioma's for being under (50%).
set local session_replication_role = replica;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed)
  select pg_temp.u(101), pg_temp.u(o), '2027-01-01', status::public.day_status, 2, 2, pct, mm from (values
    (1, 'perfect', 100, false), (2, 'missed', 100, true), (3, 'missed', 50, false), (4, 'missed', 50, true)) v(o, status, pct, mm);
set local session_replication_role = origin;
select set_config('wmt.test_now', '2027-01-02 17:00+00', true);
select pg_temp.act(pg_temp.u(1));
create temp table closed as select public.leaderboard(pg_temp.u(101), p_day => '2027-01-01') as b, public.leaderboard(pg_temp.u(101), 'today', 'week') as w,
  public.leaderboard(pg_temp.u(101), 'misses', 'day', '2027-01-01') as m;
reset role;
select is((select array_agg(r ->> 'name' order by r ->> 'name') from closed, jsonb_array_elements(b -> 'rows') r), array['Amina', 'Chioma'],
  'APART-BOARD-20: on the closed day, Bisi''s 100% isn''t shown: it would say only a prayer was left');
select is((select array_agg((r ->> 'name') || ' ' || (r ->> 'value') order by r ->> 'name') from closed, jsonb_array_elements(w -> 'rows') r
            where r ->> 'name' in ('Amina', 'Bisi')), array['Amina 90', 'Bisi 80'],
  'APART-BOARD-21: nor averaged into her week: her 30 December alone (85, so 80), where Amina''s two days make 90');
select ok((select bool_or(r ->> 'name' = 'Bisi') from closed, jsonb_array_elements(m -> 'rows') r),
  'APART-BOARD-22: the day still counts as missed on the misses list, with no reason');
-- Reviewer, c715: an absence must never point to a prayer. A day missed for an own MUST action comes out exactly the same.
create function pg_temp.line(p_board jsonb, p_name text) returns jsonb language sql as $$
  select coalesce((select r - 'name' from jsonb_array_elements(p_board -> 'rows') r where r ->> 'name' = p_name), 'null'::jsonb) $$;
select is((select array[pg_temp.line(b, 'Dami'), pg_temp.line(w, 'Dami'), pg_temp.line(m, 'Dami')] from closed),
          (select array[pg_temp.line(b, 'Bisi'), pg_temp.line(w, 'Bisi'), pg_temp.line(m, 'Bisi')] from closed),
  'APART-BOARD-23: Dami (an own MUST) and Bisi (Isha) read the same on the day, the week and the misses list');
select is((select pg_temp.line(b, 'Dami') from closed), 'null'::jsonb, 'APART-BOARD-24: neither has a % on the day');
select is((select pg_temp.line(b, 'Chioma') ->> 'value' from closed), '50', 'APART-BOARD-25: a day missed for being under keeps its %, as before');

select * from finish();
rollback;
