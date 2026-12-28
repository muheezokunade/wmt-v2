-- CHANGEOVER (Reviewer, #830 27 Dec 20:26): a pretend New Year. 30 December to 2 January under both rules, in one run, as it
-- will really happen: PRAYERS-APART goes in asleep (no date); the date is set with scripts/oneoff/prayers-apart-date.sql,
-- cleared with its way back and set again, and the evening notice goes at 19:00 on the 31st with
-- scripts/oneoff/prayers-apart-eve.sql. Two ways (Reviewer, c707): as planned now, the date at about 23:45 Lagos on
-- Wednesday 30 December, so that rules agreed on the 31st (Welcome's new words) are recorded under the new version
-- (CHANGEOVER_DATE_30=1, psql -v date_30=1); and the date at 18:30 on the 31st as first planned. Either way the 30th's and
-- the 31st's closes must come out exactly as with no date. The 31st closes under the old rule and the 1st under the new one, each to the
-- member's own date, in Lagos, London, Toronto and Auckland. Every tick goes through public.set_task_done, every close
-- through the same queue the Worker runs, every pause, rule and Slept off through the app's own calls.
--
-- For each member and day, what it should be is worked out here by its own arithmetic from the plan (the `plan` table and
-- pg_temp.should below), never by calling the functions it checks, and printed beside what the database says.
-- One transaction, rolled back. Made-up members in the "wmt" group the migrations create (the two scripts look for that
-- name), so it refuses to run where that group has any member: only on a throwaway database. Run by PRETEND_FILE=changeover scripts/pretend-day/run.sh.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
begin;
set local search_path = public, extensions;
do $$ begin
  if exists (select 1 from public.memberships m join public.spaces s on s.id = m.space_id where s.slug = 'wmt') then
    raise exception 'CHANGEOVER: the "wmt" group has members here; this runs only on a throwaway database';
  end if;
  if to_regproc('private.prayers_apart_judge') is null then
    raise exception 'CHANGEOVER: PRAYERS-APART (20270222997500) is not in this release';
  end if;
end $$;

create temp table seen (member text, what text, value text) on commit drop;
create temp table kinds (k text primary key, n int unique, tz text, gender text, about text) on commit drop;
insert into kinds values
  ('lagos',      1, 'Africa/Lagos',      'brother', 'three actions; all three and four prayers each day'),
  ('london',     2, 'Europe/London',     'brother', 'two of three actions and all five prayers each day'),
  ('toronto',    3, 'America/Toronto',   'brother', 'all three actions and four prayers each day: counts on the 31st, missed on the 1st'),
  ('auckland',   4, 'Pacific/Auckland',  'sister',  'three actions and four prayers on the 31st (closed before the date is set); everything on the 1st'),
  ('late',       5, 'Africa/Lagos',      'brother', 'ticks everything on the 31st at 9:30pm offline; it reaches us after midnight'),
  ('late_after', 6, 'Africa/Lagos',      'sister',  'three actions and three prayers on the 31st; a fourth prayer, ticked at 9pm offline, reaches us after the 1st has closed; the 31st''s voice note blocks the 1st meanwhile'),
  ('slept',      7, 'Africa/Lagos',      'brother', 'two actions on the 31st; reopens it with I slept off on the morning of the 1st and ticks the rest'),
  ('old_app',    8, 'Africa/Lagos',      'brother', 'yesterday''s app on the 1st: everything but Isha'),
  ('excused',    9, 'Africa/Lagos',      'sister',  'excused days from the 29th to the 3rd: her actions and Remember Allaah on the 31st; her actions alone on the 1st'),
  ('blocked',   10, 'Africa/Lagos',      'brother', 'missed the 30th and never sent its voice note: ticking is blocked on the 31st and the 1st'),
  ('returning', 11, 'Africa/Lagos',      'sister',  'paused from the 28th to the 31st; everything on the 1st'),
  ('new',       12, 'Africa/Lagos',      'sister',  'joins and accepts the rules on the 31st: the 1st is her first day; no actions yet, all five prayers'),
  ('paused_on', 14, 'Africa/Lagos',      'brother', 'paused from the 30th to the 3rd: told nothing on the evening or the morning'),
  ('admin',     13, 'Africa/Lagos',      'brother', 'an admin');

-- The plan: for each member and day, how many actions they have and how many of those and of the prayers end up ticked.
-- excused: on her excused days. paused, blocked: what the day is. first: the prayers' first day for them.
create temp table plan (k text, day date, own_n int, own_t int, pr_t int, excused boolean default false, paused boolean default false,
                        blocked boolean default false, first boolean default false, primary key (k, day)) on commit drop;
-- The one day the plan's numbers don't decide: late_after's 1st, blocked while the 31st counted as missed, is put right
-- (pardoned) once the late tick makes the 31st count, as SYNC-LATER does for any day a late tick unblocks.
insert into plan (k, day, own_n, own_t, pr_t, excused, paused, blocked, first) values
  ('lagos', '2026-12-31', 3, 3, 4, false, false, false, false), ('lagos', '2027-01-01', 3, 3, 4, false, false, false, false),
  ('london', '2026-12-31', 3, 2, 5, false, false, false, false), ('london', '2027-01-01', 3, 2, 5, false, false, false, false),
  ('toronto', '2026-12-31', 3, 3, 4, false, false, false, false), ('toronto', '2027-01-01', 3, 3, 4, false, false, false, false),
  ('auckland', '2026-12-31', 3, 3, 4, false, false, false, false), ('auckland', '2027-01-01', 3, 3, 5, false, false, false, false),
  ('late', '2026-12-31', 3, 3, 5, false, false, false, false), ('late', '2027-01-01', 3, 3, 5, false, false, false, false),
  ('late_after', '2026-12-31', 3, 3, 4, false, false, false, false), ('late_after', '2027-01-01', 3, 0, 0, false, false, true, false),
  ('slept', '2026-12-31', 3, 3, 5, false, false, false, false), ('slept', '2027-01-01', 3, 3, 5, false, false, false, false),
  ('old_app', '2026-12-31', 3, 3, 5, false, false, false, false), ('old_app', '2027-01-01', 3, 3, 4, false, false, false, false),
  ('excused', '2026-12-31', 3, 3, 5, true, false, false, false), ('excused', '2027-01-01', 3, 3, 0, true, false, false, false),
  ('blocked', '2026-12-31', 3, 0, 0, false, false, true, false), ('blocked', '2027-01-01', 3, 0, 0, false, false, true, false),
  ('returning', '2026-12-31', 3, 0, 0, false, true, false, false), ('returning', '2027-01-01', 3, 3, 5, false, false, false, false),
  ('new', '2027-01-01', 0, 0, 5, false, false, false, true),
  ('paused_on', '2026-12-31', 3, 0, 0, false, true, false, false), ('paused_on', '2027-01-01', 3, 0, 0, false, true, false, false);

-- What the day should be, by its own arithmetic (the rules as written in the plan and the runbook, not the code):
-- before 1 January every action and the five prayers are in the 80%; from it the five prayers are apart and compulsory,
-- the 80% is the member's own actions, and on excused days no prayer is due.
create function pg_temp.should(p plan) returns text language sql immutable as $$
  select case
    when p.paused then 'paused'
    when p.blocked then 'missed'
    when p.day < date '2027-01-01' then
      case when p.own_t + p.pr_t = p.own_n + 5 then 'perfect'
           when (p.own_t + p.pr_t) * 100 >= 80 * (p.own_n + 5) then 'met' else 'missed' end
      || ' ' || floor((p.own_t + p.pr_t) * 100.0 / (p.own_n + 5))::int || '%'
    else
      (case when not p.first and p.pr_t < (case when p.excused then 0 else 5 end) then 'missed'
            when p.own_n = 0 then case when p.pr_t = 5 or p.excused then 'perfect' else 'missed' end
            when p.own_t = p.own_n and (p.pr_t >= (case when p.excused then 0 else 5 end) or p.first) then 'perfect'
            when p.own_t * 100 >= 80 * p.own_n then 'met' else 'missed' end)
      || ' ' || case when p.own_n > 0 then floor(p.own_t * 100.0 / p.own_n)::int else 100 end || '%'
  end
$$;

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('fc000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.who(p_k text) returns uuid language sql as $$ select pg_temp.u(n) from kinds where k = p_k $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) is null $$;
create function pg_temp.note(p_k text, p_what text, p_value text) returns void language sql as $$ insert into seen values (p_k, p_what, coalesce(p_value, '-')) $$;
create function pg_temp.s() returns uuid language sql as $$ select id from public.spaces where slug = 'wmt' $$;
create function pg_temp.as_member(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.who(p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- Tick, as the app does: the first n of her own actions and the first m prayers, on that day. p_made: when the phone made
-- the tick (offline), else now. p_old: yesterday's app, which sends neither the phone's clock nor when it was made.
create function pg_temp.tick(p_k text, p_day date, p_own int, p_prayers int, p_made timestamptz default null, p_old boolean default false,
                             p_skip_own int default 0, p_skip_prayers int default 0)
returns text language plpgsql as $$
declare t record; v_out text := '';
begin
  for t in select x.id from (
             select x.id, x.builtin, row_number() over (partition by x.builtin is null
                      order by array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], x.builtin), x.title) as k
               from private.tasks_on(pg_temp.s(), pg_temp.who(p_k), p_day) x) x
            where (x.builtin is null and x.k > p_skip_own and x.k <= p_skip_own + p_own)
               or (x.builtin is not null and x.k > p_skip_prayers and x.k <= p_skip_prayers + p_prayers) loop
    begin
      perform pg_temp.as_member(p_k);
      if p_old then
        perform public.set_task_done(t.id, p_day, true, gen_random_uuid());
      else
        perform public.set_task_done(t.id, p_day, true, gen_random_uuid(), p_made, case when p_made is null then null else private.rules_now() end);
      end if;
      execute 'reset role';
    exception when others then
      execute 'reset role';
      v_out := v_out || case when v_out = '' then '' else ',' end || sqlerrm;
    end;
  end loop;
  return nullif(v_out, '');
end $$;
-- The 11pm close, as the Worker runs it, at a moment.
create function pg_temp.closes(p_ts text) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_ts);
  perform private.enqueue_day_closes(private.rules_now(), 60, 500, pg_temp.s());
  perform private.process_day_close_batch(private.rules_now(), 500, pg_temp.s());
end $$;
-- The notice sweep, as the minute job runs it. Notices carry the real clock, so each sweep notes who first has the morning
-- notice after it: that is the morning it went at.
create temp table morning (k text primary key, at text) on commit drop;
grant select, insert on morning to authenticated;
create function pg_temp.sweep(p_ts text, p_label text) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_ts);
  for i in 1..3 loop perform private.queue_due_notifications(); end loop;
  insert into morning select k.k, p_label from kinds k
   where exists (select 1 from public.notifications n where n.user_id = pg_temp.u(k.n) and n.dedupe_key = 'prayers-apart-day:2027-01-01')
  on conflict do nothing;
end $$;
create function pg_temp.day(p_k text, p_day date) returns text language sql as $$
  select status || case when status in ('perfect', 'met', 'missed') then ' ' || pct || '%' else '' end
    from public.day_results where space_id = pg_temp.s() and user_id = pg_temp.who(p_k) and day = p_day $$;
grant select on kinds, plan to authenticated;
grant select, insert on seen to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

-- 30 December, 8am Lagos: the group, its members, their actions and the week behind them. The update is in, asleep.
select pg_temp.at('2026-12-01 09:00+00');
insert into public.spaces (id, slug, name) select 'fc000000-0000-4000-8000-0000000000aa', 'wmt', 'Made-up WMT'
 where not exists (select 1 from public.spaces where slug = 'wmt');
insert into public.space_settings (space_id) select pg_temp.s() on conflict do nothing;
-- WMT's rules, as the pretend day has them (Reviewer, c694): built-in prayers, the voice note and the buddy note, the
-- donation, a blocked day missed, Slept off, notes on WhatsApp.
update public.space_settings set salah_built_in = true, miss_reflection_note = true, miss_buddy_note = true, miss_pledge_kobo = 500000,
       blocked_day_is_missed = true, slept_off = true, miss_notes_whatsapp = true, prayers_apart_from = null
 where space_id = pg_temp.s();
insert into auth.users (id, email) select pg_temp.u(n), 'changeover-' || n || '@example.test' from kinds where k <> 'new';
update public.profiles p set first_name = 'Member', gender = k.gender, time_zone = k.tz from kinds k where p.id = pg_temp.u(k.n);
insert into public.memberships (space_id, user_id, created_at, role)
select pg_temp.s(), pg_temp.u(n), '2026-12-01 09:00+00', (case when k = 'admin' then 'admin' else 'member' end)::public.space_role from kinds where k <> 'new';
update public.tasks set effective_from = '2026-12-02' where space_id = pg_temp.s() and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), pg_temp.s(), pg_temp.u(n), m::date, 'faith'::public.pillar, 'Goal', 30, 'days'
  from kinds cross join (values ('2026-12-01'), ('2027-01-01')) v (m) where k not in ('new', 'admin');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, excused)
select g.space_id, g.owner_id, g.id, 'Action ' || x, g.month, false from public.goals g cross join generate_series(1, 3) x where g.space_id = pg_temp.s();
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.u(n), d::date, 'met', 8, 7, 87, false, false
  from kinds cross join generate_series(date '2026-12-23', date '2026-12-30', interval '1 day') d
 where k not in ('new', 'admin') and not (k = 'blocked' and d = '2026-12-30') and not (k = 'returning' and d >= '2026-12-28')
   and not (k = 'paused_on' and d >= '2026-12-30')
   and not (:{?date_30} and k in ('lagos', 'london', 'toronto') and d = '2026-12-30');
-- Lagos and London are buddies in one family, with Toronto: what they see of each other after the 1st closes.
insert into public.buddy_families (id, space_id, name) values ('fc000000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.s(), 'fc000000-0000-4000-8000-0000000000f1', pg_temp.who(k), '2026-12-02' from unnest(array['lagos', 'london', 'toronto']) k;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values (pg_temp.s(), 'fc000000-0000-4000-8000-0000000000f1', pg_temp.who('lagos'), pg_temp.who('london'), 'buddy', '2026-12-02');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.who('excused'), '2026-12-29', '2027-01-04');
select pg_temp.at('2026-12-27 09:00+00');
select pg_temp.as_member('admin');
select public.admin_create_pause(pg_temp.s(), pg_temp.who('returning'), '2026-12-28', '2026-12-31', true, '{}', 'A made-up reason for these test days.') is null;
select public.admin_create_pause(pg_temp.s(), pg_temp.who('paused_on'), '2026-12-30', '2027-01-03', true, '{}', 'A made-up reason for these test days.') is null;
reset role;
select private.refresh_streak(pg_temp.s(), pg_temp.u(n)) is null from kinds where k not in ('new', 'admin');
\if :{?date_30}
-- The date at 23:45 Lagos on the 30th (Reviewer, c707). Lagos, London and Toronto tick three actions and four prayers on
-- the 30th, and their days close by the queue after it: the old rule, met 87% (the new one would miss them).
select pg_temp.at('2026-12-30 12:00+00');
select pg_temp.tick(k, '2026-12-30', 3, 4) is null from unnest(array['lagos', 'london', 'toronto']) k;
select pg_temp.at('2026-12-30 22:45+00');
\ir ../oneoff/prayers-apart-date.sql
select pg_temp.note('admin', 'date at 23:45 on the 30th', (select prayers_apart_from::text from public.space_settings where space_id = pg_temp.s()));
\endif
-- The 30th: blocked ticked nothing; his day closes as missed and asks for a voice note by 9am on the 31st.
select pg_temp.at('2026-12-30 23:30+00');
select private.close_member_day(pg_temp.s(), pg_temp.who('blocked'), '2026-12-30') is null;
\if :{?date_30}
select pg_temp.closes('2026-12-31 04:05+00');                                                   -- the 30th closes: Lagos, London, then Toronto
select pg_temp.note(k, '30th', pg_temp.day(k, '2026-12-30')) from unnest(array['lagos', 'london', 'toronto']) k;
\endif
select pg_temp.note('blocked', '30th', pg_temp.day('blocked', '2026-12-30'));

-- The 31st, at each member's own noon. Auckland's comes first (11pm on the 30th in UTC).
select pg_temp.at('2026-12-30 23:00+00');
select pg_temp.note('auckland', 'refused ticks 31st', pg_temp.tick('auckland', '2026-12-31', 3, 4));
select pg_temp.closes('2026-12-31 10:05+00');                                                   -- Auckland's 31st closes
select pg_temp.note('auckland', '31st at its close', pg_temp.day('auckland', '2026-12-31'));
select pg_temp.at('2026-12-31 11:00+00');                                                       -- noon in Lagos
select pg_temp.note(k, 'refused ticks 31st', pg_temp.tick(k, '2026-12-31', o, p)) from (values
  ('lagos', 3, 4), ('late_after', 3, 3), ('slept', 2, 0), ('old_app', 3, 5), ('excused', 3, 5), ('blocked', 3, 5), ('returning', 3, 5)) v (k, o, p);
-- The new member signs up and accepts the rules: her first day is tomorrow.
insert into auth.users (id, email) values (pg_temp.who('new'), 'changeover-12@example.test');
update public.profiles set first_name = 'Member', gender = 'sister', time_zone = 'Africa/Lagos' where id = pg_temp.who('new');
select private.join_membership(pg_temp.s(), pg_temp.who('new'), 'member', '{}'::jsonb, null, null) is null;
select pg_temp.as_member('new');
-- SHOWN (Reviewer, #830 28 Dec 12:59): Welcome on the 31st shows the new words (her first day is the 1st) and says so; a database
-- from before 997550's two-argument version is called as the app falls back to it (p_space alone).
create function pg_temp.agree() returns void language plpgsql as $$
begin
  if to_regprocedure('public.accept_covenant(uuid,text)') is not null then
    execute 'select public.accept_covenant($1, $2)' using pg_temp.s(), '2027-01';
  else
    execute 'select public.accept_covenant($1)' using pg_temp.s();
  end if;
end $$;
select pg_temp.agree();
reset role;
select pg_temp.note('new', 'rules version agreed on the 31st', (select string_agg(version, ',') from public.covenant_acceptances where user_id = pg_temp.who('new')));
select pg_temp.at('2026-12-31 12:00+00');
select pg_temp.note('london', 'refused ticks 31st', pg_temp.tick('london', '2026-12-31', 2, 5));
select pg_temp.at('2026-12-31 17:00+00');                                                       -- noon in Toronto
select pg_temp.note('toronto', 'refused ticks 31st', pg_temp.tick('toronto', '2026-12-31', 3, 4));

-- 18:30 Lagos: the date is set; 18:35 the way back; 18:40 set again; 19:00 the evening notice.
select pg_temp.at('2026-12-31 17:30+00');
\if :{?date_30}
\else
\ir ../oneoff/prayers-apart-date.sql
\endif
select pg_temp.note('admin', 'date at 18:30', (select prayers_apart_from::text from public.space_settings where space_id = pg_temp.s()));
select pg_temp.at('2026-12-31 17:35+00');
\ir ../oneoff/prayers-apart-date-back.sql
select pg_temp.note('admin', 'date at 18:35', coalesce((select prayers_apart_from::text from public.space_settings where space_id = pg_temp.s()), 'none'));
select pg_temp.at('2026-12-31 17:40+00');
\ir ../oneoff/prayers-apart-date.sql
select pg_temp.note('admin', 'date at 18:40', (select prayers_apart_from::text from public.space_settings where space_id = pg_temp.s()));
select pg_temp.at('2026-12-31 18:00+00');
\ir ../oneoff/prayers-apart-eve.sql
select pg_temp.note('admin', 'evening notices', (select count(*)::text from public.notifications where space_id = pg_temp.s() and dedupe_key = 'prayers-apart-eve:2026-12-31'));
select pg_temp.note('returning', 'evening notice', (select count(*)::text from public.notifications where user_id = pg_temp.who('returning') and dedupe_key = 'prayers-apart-eve:2026-12-31'));
-- Between 19:00 and midnight the date is set but hasn't come: Today still counts the prayers in the 80%.
select pg_temp.as_member('lagos');
select pg_temp.note('lagos', 'Today at 19:00, prayers block', coalesce((public.my_day(pg_temp.s()) -> 'prayers')::text, 'none'));
reset role;

select pg_temp.sweep('2026-12-31 18:30+00', '7:30am Auckland');                                -- 7:30am on the 1st in Auckland
select pg_temp.closes('2026-12-31 22:05+00');                                                   -- Lagos's 31st closes
select pg_temp.note('late_after', '31st at its close', pg_temp.day('late_after', '2026-12-31'));
select pg_temp.note('slept', '31st at its close', pg_temp.day('slept', '2026-12-31'));
select pg_temp.at('2026-12-31 23:00+00');                                                       -- noon on the 1st in Auckland
select pg_temp.note('auckland', 'refused ticks 1st', pg_temp.tick('auckland', '2027-01-01', 3, 5));
select pg_temp.closes('2026-12-31 23:05+00');                                                   -- London's 31st closes
-- 00:30 Lagos on the 1st: the late ticks for the 31st arrive, made at 9:30pm.
select pg_temp.at('2026-12-31 23:30+00');
select pg_temp.note('late', 'refused ticks 31st', pg_temp.tick('late', '2026-12-31', 3, 5, '2026-12-31 20:30+00'));
select pg_temp.closes('2027-01-01 04:05+00');                                                   -- Toronto's 31st closes

select pg_temp.sweep('2027-01-01 05:00+00', '6am Lagos');                                       -- 6am on the 1st in Lagos
select pg_temp.sweep('2027-01-01 06:00+00', '6am London');                                      -- 6am in London
-- 9am Lagos on the 1st: I slept off on the 31st, then the rest of the 31st.
select pg_temp.at('2027-01-01 07:30+00');
select pg_temp.as_member('slept');
select public.use_slept_off(pg_temp.s(), '2026-12-31') is null;
reset role;
select pg_temp.note('slept', 'refused ticks 31st (reopened)', pg_temp.tick('slept', '2026-12-31', 1, 5, null, false, 2, 0));
select pg_temp.closes('2027-01-01 10:05+00');                                                   -- Auckland's 1st closes

-- The 1st, at noon in Lagos and London, then Toronto. Yesterday's app sends its ticks the old way.
select pg_temp.at('2027-01-01 11:00+00');
select pg_temp.as_member('old_app');
select pg_temp.note('old_app', 'yesterday''s app sees Isha as', (select case when (t ->> 'must')::boolean then 'a MUST' else 'an action' end
                                                                   from jsonb_array_elements(public.my_day(pg_temp.s()) -> 'tasks') t where t ->> 'builtin' = 'isha'));
reset role;
select pg_temp.note('old_app', 'refused ticks 1st', pg_temp.tick('old_app', '2027-01-01', 3, 4, null, true));
select pg_temp.note(k, 'refused ticks 1st', pg_temp.tick(k, '2027-01-01', o, p)) from (values
  ('lagos', 3, 4), ('late', 3, 5), ('late_after', 3, 5), ('slept', 3, 5), ('excused', 3, 0), ('blocked', 3, 5), ('returning', 3, 5), ('new', 0, 5)) v (k, o, p);
select pg_temp.at('2027-01-01 12:00+00');
select pg_temp.note('london', 'refused ticks 1st', pg_temp.tick('london', '2027-01-01', 2, 5));
select pg_temp.sweep('2027-01-01 11:30+00', '6:30am Toronto');                                  -- 6:30am in Toronto
select pg_temp.at('2027-01-01 17:00+00');
select pg_temp.note('toronto', 'refused ticks 1st', pg_temp.tick('toronto', '2027-01-01', 3, 4));
create temp table before_close on commit drop as select id from public.notifications;   -- notices carry the real clock
select pg_temp.closes('2027-01-01 22:05+00');                                                   -- Lagos's 1st closes
select pg_temp.closes('2027-01-01 23:05+00');                                                   -- London's 1st closes
-- After Lagos's 1st closed missed for Isha: only she is told which prayer. Everything anyone else is sent or shown about her
-- day is searched for the five names and "prayer".
select pg_temp.as_member('lagos');
select pg_temp.note('lagos', 'her own page names', (select (p -> 'prayers' ->> 'left') || ' · ' || (p ->> 'reason') from public.missed_day_page(pg_temp.s(), '2027-01-01') p));
reset role;
create temp table others_see (who text, what text) on commit drop;
grant insert, select on others_see to authenticated;
-- Their own Today names their own prayers, so only what it says of her: her place in the family and the buddy card.
select pg_temp.as_member('london');   -- her buddy, in her family
insert into others_see select 'buddy''s Today, of her', coalesce((select m::text from jsonb_array_elements(d -> 'family' -> 'members') m where m ->> 'user_id' = pg_temp.who('lagos')::text), '')
                                                       || ' ' || coalesce((d -> 'buddy')::text, '') from (select public.my_day(pg_temp.s()) as d) x;
insert into others_see select 'buddy''s family page, of her', m::text from jsonb_array_elements(public.family_space(pg_temp.s()) -> 'members') m where m ->> 'user_id' = pg_temp.who('lagos')::text;
reset role;
select pg_temp.as_member('toronto');  -- her family
insert into others_see select 'family''s Today, of her', m::text from jsonb_array_elements(public.my_day(pg_temp.s()) -> 'family' -> 'members') m where m ->> 'user_id' = pg_temp.who('lagos')::text;
insert into others_see select 'family page, of her', m::text from jsonb_array_elements(public.family_space(pg_temp.s()) -> 'members') m where m ->> 'user_id' = pg_temp.who('lagos')::text;
reset role;
select pg_temp.as_member('admin');
insert into others_see select 'admin''s missed list', public.missed_days_for_admin(pg_temp.s())::text;
insert into others_see select 'admin''s page of her day', public.missed_day_page(pg_temp.s(), '2027-01-01', pg_temp.who('lagos'))::text;
reset role;
-- 01:30 Lagos on the 2nd, after the 1st has closed: late_after's fourth prayer for the 31st arrives, made at 9pm on the 31st.
select pg_temp.at('2027-01-02 00:30+00');
select pg_temp.note('late_after', 'refused ticks 31st (the late one)', pg_temp.tick('late_after', '2026-12-31', 0, 1, '2026-12-31 20:00+00', false, 0, 3));
-- The morning of the 2nd: her buddy is reminded of the note he owes her (due 9am).
select pg_temp.sweep('2027-01-02 05:00+00', '6am Lagos on the 2nd');
select pg_temp.sweep('2027-01-02 07:30+00', '8:30am Lagos on the 2nd');
-- Every notice sent since her close to her buddy, her family or an admin (but their own morning plan), and the buddy's
-- own item page for her.
insert into others_see select 'notice to ' || k.k, n.title || ' ' || coalesce(n.body, '')
  from public.notifications n join kinds k on pg_temp.u(k.n) = n.user_id
 where n.space_id = pg_temp.s() and k.k in ('london', 'toronto', 'admin') and n.id not in (select id from before_close)
   and n.dedupe_key not like 'morning:%';   -- their own morning plan names their own first action, a prayer for most
select pg_temp.as_member('london');
insert into others_see select 'buddy''s item page', row_to_json(i)::text from public.miss_items i where i.member_id = pg_temp.who('lagos') and i.kind = 'buddy_note';
insert into others_see select 'buddy''s overdue list', public.my_overdue_items(pg_temp.s())::text;
reset role;
select pg_temp.note('lagos', 'others told or shown a prayer', coalesce((select string_agg(distinct who, ', ') from others_see
  where what ~* '(fajr|dhuhr|asr|maghrib|isha|jumu|prayer)'), 'nobody'));
select pg_temp.note('lagos', 'what was searched', (select string_agg(w, ', ' order by w) from (select who || ' ' || count(*) as w from others_see group by who) x));
select pg_temp.note('london', 'owes a buddy note for her 1st', (select count(*)::text from public.miss_items where member_id = pg_temp.who('lagos') and kind = 'buddy_note' and day = '2027-01-01'));
-- The 4th, the first morning paused_on is back (Reviewer, c695): told once, that morning; nobody else.
select pg_temp.sweep('2027-01-03 05:00+00', '6am Lagos on the 3rd');
select pg_temp.sweep('2027-01-04 05:00+00', '6am Lagos on the 4th');
select pg_temp.sweep('2027-01-05 05:00+00', '6am Lagos on the 5th');
select pg_temp.note('paused_on', 'told when back', (select string_agg(dedupe_key || ' · ' || title, ' | ') from public.notifications
  where user_id = pg_temp.who('paused_on') and dedupe_key like 'prayers-apart-day:%'));
select pg_temp.note('admin', 'told "now", anyone', (select string_agg(k.k, ',' order by k.k) from public.notifications n join kinds k on pg_temp.u(k.n) = n.user_id
  where n.space_id = pg_temp.s() and n.title = 'Your five prayers stand on their own now'));
select pg_temp.closes('2027-01-02 04:05+00');                                                   -- Toronto's 1st closes

-- What we saw.
-- The morning of the 1st: the notice once each, at their own morning, and the morning plan still.
insert into seen select k, 'morning notice', (select count(*)::text from public.notifications n where n.user_id = pg_temp.who(k) and n.dedupe_key = 'prayers-apart-day:2027-01-01')
                                             || ' at ' || coalesce((select at from morning m where m.k = kinds.k), '-')
  from kinds where k not in ('admin');
-- Reviewer, c702: the start date's notice carries the plan, urgent, and "Your day is ready" isn't sent; on excused days both
-- stay as before. A new member whose first day is the 1st gets only "start today", carrying the plan.
insert into seen select k, 'morning plan',
       case when exists (select 1 from public.notifications n where n.user_id = pg_temp.who(k) and n.dedupe_key in ('prayers-apart-day:2027-01-01', 'prayers-first:2027-01-01')
                           and n.body like '%today. First up:%') then 'in the notice' else 'not in it' end
       || coalesce(' (urgent ' || (select n.urgent::text from public.notifications n where n.user_id = pg_temp.who(k) and n.dedupe_key = 'prayers-apart-day:2027-01-01') || ')', '')
       || ' · Your day is ready: ' || (select count(*)::text from public.notifications n where n.user_id = pg_temp.who(k) and n.dedupe_key = 'morning:2027-01-01')
  from kinds where k in ('lagos', 'london', 'toronto', 'auckland', 'excused', 'new');
insert into seen select 'paused_on', 'evening notice', (select count(*)::text from public.notifications where user_id = pg_temp.who('paused_on') and dedupe_key = 'prayers-apart-eve:2026-12-31');
select '# ' || member || ' · ' || what || ': ' || value from seen order by member, what;

-- The checks: every planned day against its own arithmetic, then the moments in between.
create temp table want (member text, what text, value text, rule text) on commit drop;
insert into want
select p.k, to_char(p.day, 'FMDDth Mon'), pg_temp.should(p),
       case when p.day < '2027-01-01' then 'The old rule (prayers in the 80%)' else 'The new rule (prayers apart, the 80% own actions)' end
       || case when p.excused then ', on excused days' when p.paused then ', paused' when p.blocked then ', blocked by something overdue' when p.first then ', the prayers'' first day' else '' end
  from plan p;
insert into seen select p.k, to_char(p.day, 'FMDDth Mon'), coalesce(case when p.blocked then split_part(pg_temp.day(p.k, p.day), ' ', 1) else pg_temp.day(p.k, p.day) end, '(nothing)') from plan p;
update want set value = 'missed' where (member, what) in (select k, to_char(day, 'FMDDth Mon') from plan where blocked);
update want set value = 'pardoned', rule = 'Blocked by the 31st''s voice note; once the late tick makes the 31st count, the day it blocked is put right (SYNC-LATER)'
 where member = 'late_after' and what = '1st Jan';
update seen set value = (select status::text from public.day_results where space_id = pg_temp.s() and user_id = pg_temp.who('late_after') and day = '2027-01-01')
 where member = 'late_after' and what = '1st Jan';
insert into want values
  ('blocked', '30th', 'missed 0%', 'Nothing ticked on the 30th: missed, a voice note owed by 9am on the 31st.'),
  ('new', 'rules version agreed on the 31st', case when :{?date_30} then '2027-01' else '2026-12' end,
   case when :{?date_30} then 'The date set on the 30th: Welcome''s new words on the 31st are recorded under the new version (Reviewer, c707).'
        else 'Without the date yet, the 31st''s agreement is recorded under the old version: why the date is set on the 30th.' end),
  ('auckland', '31st at its close', 'met 87%', 'Auckland''s 31st closes at 10:00 UTC, before the date is set: the old rule, 7 of 8 (the new one would miss it).'),
  ('admin', 'date at 18:30', '2027-01-01', 'prayers-apart-date.sql sets 1 January.'),
  ('admin', 'date at 18:35', 'none', 'Its way back clears it before 1 January has closed anywhere.'),
  ('admin', 'date at 18:40', '2027-01-01', 'And it can be set again.'),
  ('admin', 'evening notices', '13', 'Everyone active is told once (twelve members and the admin), but the one paused over 1 January.'),
  ('paused_on', 'evening notice', '0', 'Paused over 1 January: told when he comes back (the 4th), not now.'),
  ('lagos', 'her own page names', '["isha"] · prayer', 'Her own missed-day page names the prayer left.'),
  ('lagos', 'others told or shown a prayer', 'nobody', 'Nothing sent or shown to her buddy, her family or an admin names a prayer or says "prayer".'),
  ('paused_on', 'told when back', 'prayers-apart-day:2027-01-04 · Your five prayers stand on their own now', 'Back on the 4th: told once, that morning (not the 3rd, not again the 5th).'),
  ('admin', 'told "now", anyone', 'paused_on', 'Nobody else is told as if back from a pause.'),
  ('london', 'owes a buddy note for her 1st', '1', 'The buddy note is on, as in WMT: her buddy owes one for her missed 1st.'),
  ('returning', 'evening notice', '1', 'Her pause ends on the 31st, so she is told.'),
  ('lagos', 'Today at 19:00, prayers block', 'null', 'The date is set but hasn''t come: Today counts as before.'),
  ('late_after', '31st at its close', 'missed 75%', 'At its close, 6 of 8 under the old rule.'),
  ('slept', '31st at its close', 'missed 25%', 'At its close, 2 of 8.'),
  ('old_app', 'yesterday''s app sees Isha as', 'a MUST', 'Yesterday''s app is sent an unticked compulsory prayer as a MUST, so it can''t say she''s on track.'),
  ('blocked', 'refused ticks 31st', 'ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked', 'Ticking is blocked by the voice note owed from the 30th.');
insert into want select k, 'refused ticks ' || w, '-', 'Ticks before the lock, or within the sync window, always count.'
  from (values ('lagos', '31st'), ('lagos', '1st'), ('london', '31st'), ('london', '1st'), ('toronto', '1st'), ('auckland', '31st'), ('auckland', '1st'),
               ('late', '31st'), ('late', '1st'), ('late_after', '31st'), ('late_after', '1st'), ('slept', '31st'), ('slept', '31st (reopened)'), ('slept', '1st'),
               ('old_app', '31st'), ('old_app', '1st'), ('excused', '31st'), ('excused', '1st'), ('returning', '1st'), ('new', '1st'), ('toronto', '31st')) v (k, w);
insert into want values ('late_after', 'refused ticks 31st (the late one)', '-', 'A tick made before the lock reaches us within the 14 days: it counts.');
-- Each at their own morning (5:30 to 9am where they are), once; nobody paused over the 1st.
insert into want select k, 'morning notice', '1 at ' || t, 'The morning of the start date, once, at their own morning'
  from (values ('lagos', '6am Lagos'), ('london', '6am London'), ('toronto', '6:30am Toronto'), ('auckland', '7:30am Auckland'), ('late', '6am Lagos'),
               ('late_after', '6am Lagos'), ('slept', '6am Lagos'), ('old_app', '6am Lagos'), ('excused', '6am Lagos'), ('blocked', '6am Lagos'),
               ('returning', '6am Lagos')) v (k, t);
\if :{?date_30}
insert into want values ('admin', 'date at 23:45 on the 30th', '2027-01-01', 'prayers-apart-date.sql sets 1 January on the 30th.');
insert into want select k, '30th', 'met 87%', 'The 30th closes after the date is set: the old rule, 7 of 8, exactly as with no date.' from unnest(array['lagos', 'london', 'toronto']) k;
\endif
insert into want values ('paused_on', 'morning notice', '0 at -', 'Paused over the 1st: no notice.'),
  ('new', 'morning notice', '0 at -', 'Her first day is the 1st: never "stand on their own", only "start today" (Reviewer, c702).');
insert into want select k, 'morning plan', 'in the notice (urgent true) · Your day is ready: 0', 'The start date''s notice carries the plan, urgent; no "Your day is ready" (Reviewer, c702).'
  from unnest(array['lagos', 'london', 'toronto', 'auckland']) k;
insert into want values ('excused', 'morning plan', 'not in it (urgent false) · Your day is ready: 1', 'On excused days both stay as before, so the words give nothing away.'),
  ('new', 'morning plan', 'in the notice · Your day is ready: 0', 'Her "start today" carries the plan; no "Your day is ready".');
insert into want select 'paused_on', d, 'paused', 'Paused over both days' from unnest(array['31st Dec', '1st Jan']) d
 where false;   -- (the plan already has these two)
update want set value = 'ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked',
       rule = 'The 31st''s voice note is overdue from 9am on the 1st, so ticking is blocked (it was never sent).'
 where member = 'late_after' and what = 'refused ticks 1st';

select '1..' || count(*) from want;
select case when s.value is not distinct from w.value then 'ok ' || row_number() over (order by w.member, w.what) || ' - ' || w.member || ' · ' || w.what || ': ' || w.value || '  (' || w.rule || ')'
            else 'not ok ' || row_number() over (order by w.member, w.what) || ' - ' || w.member || ' · ' || w.what || E'\n#   rule: ' || w.rule
                 || E'\n#   got:  ' || coalesce(s.value, '(nothing)') || E'\n#   want: ' || w.value end
  from want w left join seen s on s.member = w.member and s.what = w.what
 order by w.member, w.what;

-- FIRST-CLOSES (prayers-apart-first-closes.test.sh): the read-only check, on the closes this run made. fc_spoil first
-- changes one stored day, to show the check finds it.
\if :{?first_closes}
\if :{?fc_spoil}
update public.day_results set status = 'met' where space_id = pg_temp.s() and user_id = pg_temp.who('lagos') and day = '2027-01-01';
update private.day_prayers set done = done - 1 where space_id = pg_temp.s() and user_id = pg_temp.who('london') and day = '2027-01-01';
\endif
\set fc_list 1
\ir ../oneoff/prayers-apart-first-closes-body.sql
\endif
rollback;
