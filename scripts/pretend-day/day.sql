-- PRETEND-DAY (Reviewer, #830 27 Dec 06:34 and 07:12): one full made-up day before every release. Made-up members, one of
-- each kind, go from before Fajr on Wed 13 Jan 2027 (Lagos) to 9:05am the next day, on the release's own database,
-- through the same calls the app and the Workers make. What each one sees and owes is checked against answers written
-- from the rules (the `want` table at the bottom, each with its rule). One transaction, rolled back.
-- Run by scripts/pretend-day/run.sh, which reads the TAP lines it prints. psql variable no_skips=1 turns the skips off.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
\if :{?no_skips}
\else
  \set no_skips 0
\endif
\if :{?apart}
\else
  \set apart 0
\endif
begin;
set local search_path = public, extensions;
select set_config('pretend.no_skips', :'no_skips', true) is null;
select set_config('pretend.apart', :'apart', true) is null;

create temp table seen (member text, what text, value text) on commit drop;
create temp table told_before (id uuid) on commit drop;
create temp table kinds (k text primary key, n int unique, gender text, about text) on commit drop;
insert into kinds values
  ('ordinary', 1, 'brother', 'three actions and the prayers, everything ticked; the buddy of misses_with_buddy'),
  ('misses_with_buddy', 2, 'brother', 'ticks one action, no prayers; their buddy is ordinary'),
  ('prayers_first_day', 3, 'brother', 'the prayers count from today; their own actions all ticked, no prayer'),
  ('some_paused', 4, 'sister', 'one of three actions paused; the rest and the prayers ticked'),
  ('every_action_paused', 5, 'brother', 'all three actions paused; nothing ticked'),
  ('fully_paused', 6, 'sister', 'a pause of everything; nothing ticked'),
  ('excused', 7, 'sister', 'on her excused days: one action skipped then, the rest and Remember Allaah ticked'),
  ('no_buddy', 8, 'brother', 'no family, no buddy; ticks one action'),
  ('solo', 9, 'brother', 'made solo by an admin, no buddy (Monday''s update); ticks one action'),
  ('late_ticks', 10, 'brother', 'ticks everything at 10:30pm offline; it reaches us at 11:30pm, after the close'),
  ('tick_off_and_back', 11, 'sister', 'ticks everything, switches one off and on again'),
  ('fee_due', 12, 'brother', 'the membership fee is past due and its grace has ended'),
  ('new_today', 13, 'sister', 'signs up and accepts the rules today'),
  ('missed_must', 14, 'brother', 'ten to tick, nine ticked, the one left is a MUST'),
  ('ended_as_mistake', 15, 'sister', 'paused 11 to 15 Jan, ticked on the 11th and 12th; an admin ends it as a mistake at 8:30am'),
  ('returning', 16, 'brother', 'paused 5 to 12 Jan, back today; ticks everything'),
  ('phone_tick_next_morning', 17, 'brother', 'ticks everything at 10:30pm; the phone sends it at 9am the next day'),
  ('admin', 18, 'brother', 'an admin who ends a pause'),
  ('solo_buddy_a', 19, 'brother', 'solo, with a solo buddy outside any family (Monday''s update); ticks one action'),
  ('solo_buddy_b', 20, 'brother', 'solo, the buddy of solo_buddy_a; ticks everything'),
  ('no_fee', 21, 'sister', 'pays no fee (the owner''s choice, Monday''s update); a fee date passes; ticks everything'),
  ('solo_no_fee', 22, 'sister', 'solo and pays no fee (Monday''s update); ticks everything'),
  ('fee_last_day', 23, 'brother', 'the fee''s last day is today, unpaid (FEE-DEADLINE, Monday''s update); ticks everything'),
  ('owner', 24, 'sister', 'the group''s owner, who chooses who pays no fee'),
  ('prayer_left', 25, 'brother', 'ticks all three actions and four prayers; Isha left (PRAYERS-APART)'),
  ('only_prayers', 26, 'sister', 'no actions of her own; ticks the five prayers (PRAYERS-APART)'),
  ('excused_nothing', 27, 'sister', 'on her excused days with no action of her own: nothing to tick (PRAYERS-APART)');

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('fd000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.who(p_k text) returns uuid language sql as $$ select pg_temp.u(n) from kinds where k = p_k $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'fd000000-0000-4000-8000-0000000000aa'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) is null $$;
create function pg_temp.note(p_k text, p_what text, p_value text) returns void language sql as $$ insert into seen values (p_k, p_what, coalesce(p_value, '-')) $$;
create function pg_temp.has(p_fn text, p_marker text) returns boolean language sql as $$
  select coalesce((select position(p_marker in pg_get_functiondef(p.oid)) > 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname || '.' || p.proname = p_fn limit 1), false) $$;
create function pg_temp.members() returns setof kinds language sql as $$ select * from kinds where k not in ('admin', 'owner') $$;
-- Monday's update (920000 SOLO, 930000 NO-FEE, 940000 FEE-DEADLINE): its kinds are set up through its own calls where the
-- release has them; where it doesn't, they're ordinary members and their checks are skipped with the reason.
create function pg_temp.solo_in() returns boolean language sql as $$ select to_regproc('public.set_member_solo') is not null $$;
create function pg_temp.no_fee_in() returns boolean language sql as $$ select to_regproc('public.set_fee_free') is not null $$;
create function pg_temp.deadline_in() returns boolean language sql as $$ select to_regproc('private.fee_deadline') is not null $$;
-- PRAYERS-APART (20270222997500): asleep by default, as it goes live (no date set), and then every answer is as before.
-- With psql variable apart=1 (PRETEND_APART=1) and the update in, the group's prayers stand apart from 12 January (the day
-- before), as WMT's do from 1 January; without either, its kinds are skipped.
create function pg_temp.apart_in() returns boolean language sql as $$
  select to_regproc('private.prayers_apart_judge') is not null and current_setting('pretend.apart') = '1' $$;

-- The group: WMT's rules (built-in prayers, 80% by 11pm, voice notes by 9am, a donation, ticking paused by anything overdue).
select pg_temp.at('2026-12-01 09:00+00');
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'pretend-day', 'Pretend day');
insert into public.space_settings (space_id, salah_built_in, miss_reflection_note, miss_buddy_note, miss_pledge_kobo, blocked_day_is_missed, miss_notes_whatsapp)
values (pg_temp.s(), true, true, true, 500000, true, true);
do $$ begin
  if pg_temp.apart_in() then
    execute 'update public.space_settings set prayers_apart_from = date ''2027-01-12'' where space_id = $1' using pg_temp.s();
  end if;
end $$;
insert into auth.users (id, email) select pg_temp.u(n), 'pretend-' || n || '@example.test' from kinds where k <> 'new_today';
update public.profiles p set first_name = 'Member', gender = k.gender, time_zone = 'Africa/Lagos' from kinds k where p.id = pg_temp.u(k.n);
insert into public.memberships (space_id, user_id, created_at, role)
select pg_temp.s(), pg_temp.u(n), '2026-12-01 09:00+00', (case when k in ('admin', 'owner') then k else 'member' end)::public.space_role
  from kinds where k <> 'new_today';
-- They were told on the morning of the 12th (the start date's notice), so nobody is told again on the 13th as if back
-- from a pause (Reviewer, c695).
do $$ begin
  if pg_temp.apart_in() then
    execute 'insert into private.prayers_apart_told (space_id, user_id, told_on) select $1, user_id, date ''2027-01-12'' from public.memberships where space_id = $1'
      using pg_temp.s();
  end if;
end $$;
update public.tasks set effective_from = case when owner_id = pg_temp.who('prayers_first_day') then date '2027-01-13' else date '2026-12-02' end
 where space_id = pg_temp.s() and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), pg_temp.s(), pg_temp.u(n), date '2027-01-01', 'faith'::public.pillar, 'Goal', 30, 'days' from kinds
 where k not in ('new_today', 'admin', 'owner', 'only_prayers', 'excused_nothing');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, excused, must)
select g.space_id, g.owner_id, g.id, 'Action ' || x, date '2027-01-01', g.owner_id = pg_temp.who('excused') and x = 1,
       g.owner_id = pg_temp.who('missed_must') and x = 1
  from public.goals g cross join lateral generate_series(1, case when g.owner_id = pg_temp.who('missed_must') then 5 else 3 end) x
 where g.space_id = pg_temp.s();
-- Families: ordinary and misses_with_buddy are buddies; everyone else but no_buddy and the solo kinds is in the family.
insert into public.buddy_families (id, space_id, name) values ('fd000000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.s(), 'fd000000-0000-4000-8000-0000000000f1', pg_temp.u(n), '2026-12-02' from kinds where k not in ('no_buddy', 'solo', 'solo_buddy_a', 'solo_buddy_b', 'solo_no_fee', 'new_today', 'admin', 'owner');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values (pg_temp.s(), 'fd000000-0000-4000-8000-0000000000f1', pg_temp.who('ordinary'), pg_temp.who('misses_with_buddy'), 'buddy', '2026-12-02');
-- History: 1 to 12 Jan, counted days behind everyone (paused days where a pause covered them).
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.u(n), d::date,
       case when (k = 'ended_as_mistake' and d >= '2027-01-11') or (k = 'returning' and d >= '2027-01-05') or (k = 'fully_paused' and d >= '2027-01-12')
            then 'paused' else 'met' end::public.day_status,
       8, 7, 87, false, false
  from kinds cross join generate_series(date '2027-01-06', date '2027-01-12', interval '1 day') d where k not in ('new_today', 'admin', 'owner');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.who('returning'), d::date, 'met', 8, 7, 87, false, false
  from generate_series(date '2027-01-01', date '2027-01-04', interval '1 day') d;
select private.refresh_streak(pg_temp.s(), pg_temp.u(n)) is null from kinds where k not in ('new_today', 'admin', 'owner');
-- Pauses, through the app's own calls (Reviewer, 07:17: yesterday's fault came in by inserting rows): a member's request
-- of some actions that an admin approves; an admin's pause of everything; one made on the 10th that an admin will end as a
-- mistake; and one that ended yesterday.
create function pg_temp.as_user(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.who(p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.ask_some(p_k text, p_all boolean) returns void language plpgsql as $$
declare v_req uuid;
begin
  perform pg_temp.at('2027-01-10 09:00+00');
  perform pg_temp.as_user(p_k);
  v_req := public.request_pause(pg_temp.s(), '2027-01-11', '2027-01-15', false,
             array(select t.id from public.tasks t where t.owner_id = pg_temp.who(p_k) and t.builtin is null and (p_all or t.title = 'Action 1')),
             'A made-up reason for these test days, long enough.', null);
  execute 'reset role';
  perform pg_temp.as_user('admin');
  perform public.decide_pause_request(v_req, true, null);
  execute 'reset role';
end $$;
create function pg_temp.admin_pause(p_k text, p_made text, p_start date, p_end date) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_made);
  perform pg_temp.as_user('admin');
  perform public.admin_create_pause(pg_temp.s(), pg_temp.who(p_k), p_start, p_end, true, '{}', 'Raised on WhatsApp: a made-up emergency.');
  execute 'reset role';
end $$;
grant select on kinds to authenticated;
grant execute on all functions in schema pg_temp to authenticated;
select pg_temp.ask_some('some_paused', false);
select pg_temp.ask_some('every_action_paused', true);
select pg_temp.admin_pause('returning', '2027-01-05 08:00+00', '2027-01-05', '2027-01-12');
select pg_temp.admin_pause('ended_as_mistake', '2027-01-10 09:00+00', '2027-01-11', '2027-01-15');
select pg_temp.admin_pause('fully_paused', '2027-01-12 08:00+00', '2027-01-12', '2027-01-14');
-- She carried on ticking on the 11th and 12th, as if she weren't paused.
create function pg_temp.ticked_then(p_k text, p_day date) returns void language plpgsql as $$
begin
  perform pg_temp.at((p_day + time '11:00')::text || '+00');
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.s(), t.id, t.owner_id, p_day, true, now(), gen_random_uuid()
    from private.tasks_on(pg_temp.s(), pg_temp.who(p_k), p_day) t;
end $$;
select pg_temp.ticked_then('ended_as_mistake', '2027-01-11');
select pg_temp.ticked_then('ended_as_mistake', '2027-01-12');
-- Excused days, 12 to 15 January. A fee past due, its grace ended yesterday.
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.who('excused'), '2027-01-12', '2027-01-16'),
  (pg_temp.who('excused_nothing'), '2027-01-12', '2027-01-16');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('fd000000-0000-4000-8000-0000000000ab', pg_temp.s(), 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, grace_ends_at)
values (pg_temp.s(), pg_temp.who('fee_due'), 'fd000000-0000-4000-8000-0000000000ab', 'past_due', '2026-12-10 10:00+00', '2027-01-10 10:00+00',
        '2027-01-10 10:00+00', '2027-01-12 10:00+00');

-- Monday's update, through its own calls (an admin and the owner, on 1 December).
create function pg_temp.as_staff(p_k text, p_sql text, variadic p_args uuid[] default '{}') returns void language plpgsql as $$
begin
  perform pg_temp.as_user(p_k);
  execute p_sql using p_args[1], p_args[2], p_args[3];
  execute 'reset role';
end $$;
select pg_temp.at('2026-12-01 10:00+00');
select pg_temp.as_staff('admin', 'select public.set_member_solo($1, $2, true)', pg_temp.s(), pg_temp.who(k))
  from kinds where pg_temp.solo_in() and k in ('solo', 'solo_buddy_a', 'solo_buddy_b', 'solo_no_fee');
select pg_temp.at('2026-12-02 10:00+00');
select pg_temp.as_staff('admin', 'select public.pair_buddies($1, $2, $3)', pg_temp.s(), pg_temp.who('solo_buddy_a'), pg_temp.who('solo_buddy_b'))
 where pg_temp.solo_in();
select pg_temp.as_staff('owner', 'select public.set_fee_free($1, $2, true, ''Helps run the group''''s classes.'')', pg_temp.s(), pg_temp.who(k))
  from kinds where pg_temp.no_fee_in() and k in ('no_fee', 'solo_no_fee');
-- No fee: a fee falls due and its grace ends, as it does for fee_due (NO-FEE leaves a new one out, so none starts).
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, grace_ends_at)
select pg_temp.s(), pg_temp.who(k), 'fd000000-0000-4000-8000-0000000000ab', 'past_due', '2026-12-10 10:00+00', '2027-01-10 10:00+00',
       '2027-01-10 10:00+00', '2027-01-12 10:00+00'
  from kinds where k in ('no_fee', 'solo_no_fee');
-- The fee's last day: due on 8 January, so the last moment to pay is 11pm today, the 13th (FEE-DEADLINE).
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, grace_ends_at)
values (pg_temp.s(), pg_temp.who('fee_last_day'), 'fd000000-0000-4000-8000-0000000000ab', 'past_due', '2026-12-07 23:00+00', '2027-01-07 23:00+00',
        '2027-01-07 23:00+00', '2027-01-13 22:00+00');
do $$ begin
  if pg_temp.deadline_in() then   -- the column comes with FEE-DEADLINE
    execute 'update public.subscriptions set unpaid_since = $1 where space_id = $2 and user_id = $3'
      using timestamptz '2027-01-07 23:00+00', pg_temp.s(), pg_temp.who('fee_last_day');
  end if;
end $$;

-- As a member, through the app's own calls.
create function pg_temp.as_member(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.who(p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.tick(p_k text, p_titles text[], p_done boolean default true, p_ticked_at timestamptz default null, p_day date default '2027-01-13')
returns text language plpgsql as $$
declare t record; v_out text := '';
begin
  for t in select x.id, x.title from private.tasks_on(pg_temp.s(), pg_temp.who(p_k), p_day) x
            where x.title = any (p_titles) or (x.builtin is not null and 'prayers' = any (p_titles)) or 'everything' = any (p_titles) loop
    begin
      perform pg_temp.as_member(p_k);
      perform public.set_task_done(t.id, p_day, p_done, gen_random_uuid(), p_ticked_at);
      execute 'reset role';
    exception when others then
      execute 'reset role';
      v_out := v_out || case when v_out = '' then '' else ',' end || sqlerrm;
    end;
  end loop;
  return nullif(v_out, '');
end $$;
create function pg_temp.look(p_k text, p_step text) returns void language plpgsql as $$
declare d jsonb;
begin
  perform pg_temp.as_member(p_k);
  d := public.my_day(pg_temp.s());
  execute 'reset role';
  perform pg_temp.note(p_k, p_step || ' list', jsonb_array_length(d -> 'tasks') || ' to tick, ' || jsonb_array_length(coalesce(d -> 'set_aside', '[]')) || ' set aside'
    || case when (d ->> 'prayers_first')::boolean then ', first day of prayers' else '' end
    || case when d ->> 'day_off' is not null then ', day off: ' || (d ->> 'day_off') else '' end);
end $$;
create function pg_temp.sweep(p_ts text) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_ts);
  for i in 1..3 loop perform private.queue_due_notifications(); end loop;
end $$;
create function pg_temp.told(p_k text) returns text language sql as $$
  select string_agg(title, ' | ' order by title) from public.notifications
   where space_id = pg_temp.s() and user_id = pg_temp.who(p_k) and id not in (select id from told_before) $$;
create function pg_temp.day(p_k text, p_day date default '2027-01-13') returns text language sql as $$
  select status || ' ' || coalesce(pct, 0) || '%' from public.day_results where space_id = pg_temp.s() and user_id = pg_temp.who(p_k) and day = p_day $$;
create function pg_temp.owes(p_k text) returns text language sql as $$
  select string_agg(kind::text || case when status = 'open' then '' else ' (' || status || ')' end, ',' order by kind::text) from public.miss_items
   where space_id = pg_temp.s() and owner_id = pg_temp.who(p_k) and status <> 'void' $$;

-- The calls made as a member may read these.
grant select on kinds to authenticated;
grant select, insert on seen to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

-- What they were told on earlier days (the pauses being made) isn't part of today.
insert into told_before select id from public.notifications where space_id = pg_temp.s();

-- 4:30am: before Fajr. New today signs up and accepts the rules.
select pg_temp.at('2027-01-13 03:30+00');
insert into auth.users (id, email) values (pg_temp.who('new_today'), 'pretend-13@example.test');
update public.profiles set first_name = 'Member', gender = 'sister', time_zone = 'Africa/Lagos' where id = pg_temp.who('new_today');
select private.join_membership(pg_temp.s(), pg_temp.who('new_today'), 'member', '{}'::jsonb, null, null) is null;
select pg_temp.as_member('new_today');
select public.accept_covenant(pg_temp.s()) is null;
reset role;
select pg_temp.look(k, '04:30') from pg_temp.members();

-- 7am: the morning sweep. 8:30am: an admin ends a pause as a mistake. Noon: the ticks.
select pg_temp.sweep('2027-01-13 06:00+00');
select pg_temp.at('2027-01-13 07:30+00');
create function pg_temp.end_as_mistake(p_k text) returns text language plpgsql as $$
declare v_req uuid := (select id from public.pause_requests where user_id = pg_temp.who(p_k)); v text;
begin
  if to_regproc('public.admin_end_pause_preview') is null then return null; end if;   -- not in this release
  perform pg_temp.as_member('admin');
  execute 'select public.admin_end_pause($1, true, $2)::text' into v using v_req, 'Meant for another member.';
  execute 'reset role';
  return v;
end $$;
select pg_temp.note('ended_as_mistake', 'ended', pg_temp.end_as_mistake('ended_as_mistake'));
select pg_temp.at('2027-01-13 11:00+00');
select pg_temp.note('ordinary', 'refused ticks', pg_temp.tick('ordinary', array['everything']));
select pg_temp.note('misses_with_buddy', 'refused ticks', pg_temp.tick('misses_with_buddy', array['Action 1']));
select pg_temp.note('prayers_first_day', 'refused ticks', pg_temp.tick('prayers_first_day', array['Action 1', 'Action 2', 'Action 3']));
select pg_temp.note('some_paused', 'refused ticks', pg_temp.tick('some_paused', array['everything']));
select pg_temp.note('excused', 'refused ticks', pg_temp.tick('excused', array['everything']));
select pg_temp.note('no_buddy', 'refused ticks', pg_temp.tick('no_buddy', array['Action 1']));
select pg_temp.note('tick_off_and_back', 'refused ticks', pg_temp.tick('tick_off_and_back', array['everything']));
select pg_temp.note('tick_off_and_back', 'refused ticks again', coalesce(pg_temp.tick('tick_off_and_back', array['Action 2'], false), '')
                                                                 || coalesce(pg_temp.tick('tick_off_and_back', array['Action 2'], true), ''));
select pg_temp.note('fee_due', 'refused ticks', pg_temp.tick('fee_due', array['Action 1', 'Action 2', 'Action 3', 'prayers']));
select pg_temp.note('missed_must', 'refused ticks', pg_temp.tick('missed_must', array['Action 2', 'Action 3', 'Action 4', 'Action 5', 'prayers']));
select pg_temp.note('returning', 'refused ticks', pg_temp.tick('returning', array['everything']));
select pg_temp.note('solo', 'refused ticks', pg_temp.tick('solo', array['Action 1']));
select pg_temp.note('solo_buddy_a', 'refused ticks', pg_temp.tick('solo_buddy_a', array['Action 1']));
select pg_temp.note(k, 'refused ticks', pg_temp.tick(k, array['everything'])) from kinds where k in ('solo_buddy_b', 'no_fee', 'solo_no_fee', 'fee_last_day');
select pg_temp.note('prayer_left', 'refused ticks', pg_temp.tick('prayer_left', array['Action 1', 'Action 2', 'Action 3', 'Fajr', 'Dhuhr', 'Asr', 'Maghrib']));
select pg_temp.note('only_prayers', 'refused ticks', pg_temp.tick('only_prayers', array['prayers']));
select pg_temp.look(k, '12:00') from pg_temp.members();
-- PRAYERS-APART: what her family sees of prayer_left at noon (her own actions are all done; Isha isn't due yet).
create function pg_temp.family_sees(p_k text, p_of text) returns text language plpgsql as $$
declare d jsonb;
begin
  perform pg_temp.as_member(p_k);
  d := public.my_day(pg_temp.s());
  execute 'reset role';
  return (select coalesce(m ->> 'pct', '-') || '%, MUSTs left: ' || coalesce(m ->> 'must_left', '-')
            from jsonb_array_elements(d -> 'family' -> 'members') m where m ->> 'user_id' = pg_temp.who(p_of)::text);
end $$;
select pg_temp.note('prayer_left', '12:00 family sees', pg_temp.family_sees('ordinary', 'prayer_left'));
-- 12:00: what each solo buddy sees of the other, and whether Today names a family (SOLO's my_buddy, where it's in the release).
create function pg_temp.buddy_seen(p_k text) returns text language plpgsql as $$
declare b jsonb; d jsonb;
begin
  if to_regproc('public.my_buddy') is null then return null; end if;
  perform pg_temp.as_member(p_k);
  execute 'select public.my_buddy($1)' into b using pg_temp.s();
  d := public.my_day(pg_temp.s());
  execute 'reset role';
  return 'buddy at ' || coalesce(b -> 'buddy' ->> 'pct', '-') || '%, family: '
      || coalesce(b -> 'buddy' ->> 'family_name', nullif(d -> 'family', 'null'::jsonb)::text, '-');
end $$;
select pg_temp.note(k, '12:00 buddy', pg_temp.buddy_seen(k)) from kinds where k in ('solo_buddy_a', 'solo_buddy_b');
select pg_temp.sweep('2027-01-13 19:30+00');
select pg_temp.sweep('2027-01-13 21:15+00');

-- 11:05pm: the close runs, as the Worker runs it. 11:30pm: the late ticks (made at 10:30pm) arrive.
select pg_temp.at('2027-01-13 22:05+00');
select private.enqueue_day_closes(private.rules_now(), 60, 500, pg_temp.s()) is null;
select private.process_day_close_batch(private.rules_now(), 500, pg_temp.s()) is null;
select pg_temp.at('2027-01-13 22:30+00');
select pg_temp.note('late_ticks', 'refused ticks', pg_temp.tick('late_ticks', array['everything'], true, '2027-01-13 21:30+00'));

-- Just after midnight: how the 13th closed, what each one owes, and what they were told on the 13th.
select pg_temp.at('2027-01-13 23:10+00');
select pg_temp.note(k, 'day', pg_temp.day(k)) from pg_temp.members();
select pg_temp.note(k, 'owes', pg_temp.owes(k)) from pg_temp.members();
select pg_temp.note(k, 'streak', (select streak::text from public.member_stats where space_id = pg_temp.s() and user_id = pg_temp.u(n))) from pg_temp.members();
select pg_temp.note(k, 'told', pg_temp.told(k)) from pg_temp.members();
select pg_temp.note('prayer_left', 'last call', (select body from public.notifications where space_id = pg_temp.s()
                                                  and user_id = pg_temp.who('prayer_left') and dedupe_key = 'lastcall:2027-01-13'));
-- What an admin sees of her missed day: one form for anything compulsory, with no %, counts, list or prayer.
create function pg_temp.admin_sees(p_k text) returns text language plpgsql as $$
declare p jsonb;
begin
  perform pg_temp.as_member('admin');
  p := public.missed_day_page(pg_temp.s(), '2027-01-13', pg_temp.who(p_k));
  execute 'reset role';
  return (p ->> 'reason') || ', shown: '
      || coalesce((select string_agg(k, ',' order by k) from jsonb_object_keys(p) k where k in ('pct', 'done', 'total', 'tasks', 'prayers')), 'none');
end $$;
select pg_temp.note('prayer_left', 'admin sees', pg_temp.admin_sees('prayer_left'));
select pg_temp.note('ended_as_mistake', '11th and 12th', pg_temp.day('ended_as_mistake', '2027-01-11') || ', ' || pg_temp.day('ended_as_mistake', '2027-01-12'));
insert into told_before select id from public.notifications where space_id = pg_temp.s();

-- The next day. 7am: the sweep. 8am: a tick before the notes are due. 9am: the phone's tick from last night arrives.
-- 9:05am: notes not sent are overdue, so ticking pauses; sending the buddy's note on WhatsApp clears it.
select pg_temp.sweep('2027-01-14 06:00+00');
select pg_temp.note(k, 'next 07:00 told', pg_temp.told(k)) from pg_temp.members();
select pg_temp.at('2027-01-14 07:00+00');
select pg_temp.note('ordinary', 'next 08:00 refused ticks', pg_temp.tick('ordinary', array['Action 1'], true, null, '2027-01-14'));
select pg_temp.note('fee_last_day', 'next 08:00 refused ticks', pg_temp.tick('fee_last_day', array['Action 1'], true, null, '2027-01-14'));
select pg_temp.note('no_fee', 'next 08:00 refused ticks', pg_temp.tick('no_fee', array['Action 1'], true, null, '2027-01-14'));
select pg_temp.at('2027-01-14 08:00+00');
select pg_temp.note('phone_tick_next_morning', 'refused ticks', pg_temp.tick('phone_tick_next_morning', array['everything'], true, '2027-01-13 21:30+00'));
select pg_temp.note('phone_tick_next_morning', 'next 09:00 day', pg_temp.day('phone_tick_next_morning'));
select pg_temp.note('phone_tick_next_morning', 'next 09:00 owes', pg_temp.owes('phone_tick_next_morning'));
select pg_temp.at('2027-01-14 08:05+00');
select pg_temp.note('ordinary', 'next 09:05 refused ticks', pg_temp.tick('ordinary', array['Action 2'], true, null, '2027-01-14'));
select pg_temp.note('misses_with_buddy', 'next 09:05 refused ticks', pg_temp.tick('misses_with_buddy', array['Action 1'], true, null, '2027-01-14'));
select pg_temp.as_member('ordinary');
select public.submit_miss_item_whatsapp((select id from public.miss_items where owner_id = pg_temp.who('ordinary') and kind = 'buddy_note')) is null;
reset role;
select pg_temp.note('ordinary', 'next 09:05 after sending, refused ticks', pg_temp.tick('ordinary', array['Action 2'], true, null, '2027-01-14'));
select pg_temp.note('ordinary', 'next owes', pg_temp.owes('ordinary'));

-- What we saw, for the log.
select '# ' || member || ' · ' || what || ': ' || value from seen order by member, what;

-- The answers, written from the rules (Reviewer, 07:12: "not from what the code gives"). Each row has its rule.
create temp table want (member text, what text, value text, rule text) on commit drop;
insert into want values
  ('ordinary', '04:30 list', '8 to tick, 0 set aside', 'Three actions and the five prayers are on Today.'),
  ('ordinary', 'refused ticks', '-', 'Ticks before the lock always count.'),
  ('ordinary', 'day', 'perfect 100%', 'Everything ticked is a perfect day.'),
  ('ordinary', 'owes', 'buddy_note', 'The buddy of someone who missed owes them a voice note.'),
  ('ordinary', 'streak', '8', 'Seven counted days, then a perfect one: the streak grows by one.'),
  ('ordinary', 'told', 'Your day is ready', 'One morning plan; everything is done by noon, so no nudge and no last call.'),
  ('ordinary', 'next 08:00 refused ticks', '-', 'Before 9am the buddy''s note isn''t overdue, so ticking goes on.'),
  ('ordinary', 'next 09:05 refused ticks', 'ticking_blocked', 'After 9am an unsent voice note is overdue, and anything overdue pauses ticking.'),
  ('ordinary', 'next 09:05 after sending, refused ticks', '-', 'Sending the note clears it: ticking goes on at once.'),
  ('ordinary', 'next owes', 'buddy_note (submitted)', 'A note sent on WhatsApp waits for an admin, and isn''t overdue.'),
  ('misses_with_buddy', 'day', 'missed 12%', 'One of eight is under 80%: a missed day.'),
  ('misses_with_buddy', 'owes', 'donation,reflection_note', 'A missed day asks for a voice note and the group''s donation.'),
  ('misses_with_buddy', 'streak', '0', 'A missed day takes the streak back to nothing.'),
  ('misses_with_buddy', 'told', 'One hour to the lock | Still time today | Your day is ready', 'Under 50% at 8:30pm: a nudge; under 80% in the last hour: the last call.'),
  ('misses_with_buddy', 'next 09:05 refused ticks', 'ticking_blocked', 'Their own voice note is overdue after 9am, so ticking pauses.'),
  ('prayers_first_day', '04:30 list', '8 to tick, 0 set aside, first day of prayers', 'The prayers are on Today from their first day, and Today says so.'),
  ('prayers_first_day', 'day', 'perfect 100%', 'On the prayers'' first day, unticked prayers can''t make it missed: their own actions are all done.'),
  ('prayers_first_day', 'owes', '-', 'Not missed, so nothing owed.'),
  ('prayers_first_day', 'streak', '8', 'It counts like any perfect day.'),
  ('prayers_first_day', 'told', 'Your day is ready | Your five daily prayers count from today', 'One notice that morning; in the evening the notices count only their own actions, all done, so none is sent.'),
  ('some_paused', '04:30 list', '7 to tick, 1 set aside', 'The paused action is set aside; the prayers and the other two count.'),
  ('some_paused', 'day', 'perfect 100%', 'Everything that counts is ticked.'),
  ('some_paused', 'owes', '-', 'Not missed, so nothing owed.'),
  ('every_action_paused', '04:30 list', '0 to tick, 8 set aside', 'Every action paused pauses the five prayers too.'),
  ('every_action_paused', 'day', 'no_tasks 0%', 'Nothing counts, so nothing can be missed.'),
  ('every_action_paused', 'owes', '-', 'Nothing counted, nothing owed.'),
  ('every_action_paused', 'streak', '7', 'A day with nothing to count neither grows nor breaks the streak.'),
  ('every_action_paused', 'told', '-', 'Nothing to tick, so no reminders.'),
  ('fully_paused', '04:30 list', '8 to tick, 0 set aside, day off: paused', 'A pause of everything: Today says it''s paused.'),
  ('fully_paused', 'day', 'paused 0%', 'A paused day.'),
  ('fully_paused', 'owes', '-', 'Nothing owed for a paused day.'),
  ('fully_paused', 'streak', '6', 'Paused days neither grow nor break the streak (six counted before the pause).'),
  ('fully_paused', 'told', '-', 'A paused day gets no reminders.'),
  ('excused', '04:30 list', '7 to tick, 1 set aside', 'On her excused days, the action marked for it is set aside; the prayers stay, as Remember Allaah.'),
  ('excused', 'day', 'perfect 100%', 'Everything that counts is ticked.'),
  ('excused', 'owes', '-', 'Not missed, so nothing owed.'),
  ('no_buddy', 'day', 'missed 12%', 'One of eight is under 80%.'),
  ('no_buddy', 'owes', 'donation,reflection_note', 'With no buddy, nobody owes them a buddy''s note; their own two stay.'),
  ('late_ticks', 'refused ticks', '-', 'A tick made before the lock that reaches us within 2 hours counts.'),
  ('late_ticks', 'day', 'perfect 100%', 'The day is put right with the late ticks.'),
  ('late_ticks', 'owes', '-', 'Once it counts, nothing is owed.'),
  ('late_ticks', 'streak', '8', 'It counts like any perfect day.'),
  ('phone_tick_next_morning', 'refused ticks', '-', 'SYNC-LATER: a tick made before the lock that reaches us within 14 days counts.'),
  ('phone_tick_next_morning', 'day', 'missed 0%', 'Before the phone sends its ticks, nothing was ticked: the day closes as missed.'),
  ('phone_tick_next_morning', 'next 09:00 day', 'perfect 100%', 'The missed day is put right.'),
  ('phone_tick_next_morning', 'next 09:00 owes', '-', 'What the missed day asked for goes.'),
  ('tick_off_and_back', 'refused ticks again', '', 'Switching a tick off and on again is allowed before the lock.'),
  ('tick_off_and_back', 'day', 'perfect 100%', 'The last state counts: everything ticked.'),
  ('tick_off_and_back', 'streak', '8', 'It counts like any perfect day.'),
  ('fee_due', 'refused ticks', 'ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked', 'A fee past its grace pauses ticking.'),
  ('fee_due', 'day', 'missed 0%', 'A day on which ticking was paused at the lock is missed (DEC-21).'),
  ('fee_due', 'owes', '-', 'When only the fee paused ticking, the day asks for nothing more (PAUSED-DAYS).'),
  ('fee_due', 'streak', '0', 'A missed day takes the streak back to nothing, even one only the fee paused (the rule today).'),
  ('fee_due', 'told', 'Ticking is paused | Ticking is still paused', 'They''re told why, morning and evening, instead of the usual reminders.'),
  ('new_today', '04:30 list', '0 to tick, 0 set aside', 'Day 1 is the day after the rules are accepted.'),
  ('new_today', 'day', '-', 'Nothing of theirs closes today.'),
  ('new_today', 'owes', '-', 'Nothing owed before Day 1.'),
  ('missed_must', 'day', 'missed 90%', 'A MUST left undone makes the day missed, even at 90%.'),
  ('missed_must', 'owes', 'donation,reflection_note', 'A missed day asks for a voice note and the donation.'),
  ('ended_as_mistake', 'ended', '{"kept": 0, "counted": 2, "started": true}', 'Ended as a mistake: the past days are closed again from what she ticked.'),
  ('ended_as_mistake', '11th and 12th', 'perfect 100%, perfect 100%', 'She ticked everything on both days, so both count.'),
  ('ended_as_mistake', 'day', 'paused 0%', 'Made on an earlier day, so today stays paused.'),
  ('ended_as_mistake', 'owes', '-', 'Nobody owes anything because of an admin''s mistake.'),
  ('ended_as_mistake', 'streak', '7', 'Five counted days, then the two days that now count; today''s pause neither grows nor breaks it.'),
  ('returning', '04:30 list', '8 to tick, 0 set aside', 'The day after a pause ends, everything is back.'),
  ('returning', 'day', 'perfect 100%', 'Everything ticked.'),
  ('returning', 'streak', '5', 'The pause froze the streak at four; it carries on.'),
  ('solo', 'refused ticks', '-', 'Ticks before the lock always count.'),
  ('solo', 'day', 'missed 12%', 'One of eight is under 80%: a missed day.'),
  ('solo', 'owes', 'donation,reflection_note', 'Solo with no buddy: a missed day asks for their own two only, nobody owes them a note.'),
  ('solo_buddy_a', '12:00 buddy', 'buddy at 100%, family: -', 'Solo buddies see each other''s day, and nothing names a family.'),
  ('solo_buddy_a', 'day', 'missed 12%', 'One of eight is under 80%: a missed day.'),
  ('solo_buddy_a', 'owes', 'donation,reflection_note', 'A missed day asks for their own voice note and the donation.'),
  ('solo_buddy_b', '12:00 buddy', 'buddy at 12%, family: -', 'Solo buddies see each other''s day, and nothing names a family.'),
  ('solo_buddy_b', 'day', 'perfect 100%', 'Everything ticked is a perfect day.'),
  ('solo_buddy_b', 'owes', 'buddy_note', 'The buddy of someone who missed owes them a voice note, family or not.'),
  ('no_fee', 'refused ticks', '-', 'Someone who pays no fee: the fee''s date passing never pauses ticking.'),
  ('no_fee', 'day', 'perfect 100%', 'The day closes as usual.'),
  ('no_fee', 'owes', '-', 'Not missed, so nothing owed.'),
  ('no_fee', 'told', 'Your day is ready', 'No fee notice and no "Ticking is paused": the usual morning plan only.'),
  ('no_fee', 'next 08:00 refused ticks', '-', 'Still nothing overdue the next day.'),
  ('solo_no_fee', 'refused ticks', '-', 'Solo and pays no fee: ticking goes on.'),
  ('solo_no_fee', 'day', 'perfect 100%', 'The day closes as usual.'),
  ('solo_no_fee', 'owes', '-', 'Not missed, so nothing owed.'),
  ('solo_no_fee', 'told', 'Your day is ready', 'No fee notice and no "Ticking is paused".'),
  ('fee_last_day', 'refused ticks', '-', 'On the fee''s last day, ticks count until 11pm.'),
  ('fee_last_day', 'day', 'perfect 100%', 'That day closes from what was ticked.'),
  ('fee_last_day', 'owes', '-', 'Not missed, so nothing owed.'),
  ('fee_last_day', 'next 08:00 refused ticks', 'ticking_blocked', 'After 11pm the fee is overdue, so ticking pauses.'),
  ('prayer_left', 'refused ticks', '-', 'Ticks before the lock always count.'),
  ('prayer_left', '12:00 family sees', '100%, MUSTs left: -', 'PRAYERS-APART: family sees her own actions only, and nothing of a prayer.'),
  ('prayer_left', 'day', 'missed 100%', 'PRAYERS-APART: one due prayer left makes the day missed, even with every own action done.'),
  ('prayer_left', 'owes', 'donation,reflection_note', 'A missed day asks for a voice note and the donation, whatever the reason.'),
  ('prayer_left', 'streak', '0', 'A missed day takes the streak back to nothing.'),
  ('prayer_left', 'told', 'One hour to the lock | Your day is ready', 'Own actions done by noon, so no nudge; Isha unticked in the last hour, so the last call.'),
  ('prayer_left', 'last call', 'Isha still unticked.', 'The last call names the prayer still unticked, to her alone.'),
  ('prayer_left', 'admin sees', 'must, shown: done,pct,tasks,total', 'An admin reads it as a MUST left, with her own actions and never a prayer (the one "compulsory" form comes with 20270222997590).'),
  ('only_prayers', 'refused ticks', '-', 'Ticks before the lock always count.'),
  ('only_prayers', '04:30 list', '5 to tick, 0 set aside', 'No actions of her own: the five prayers are her day.'),
  ('only_prayers', 'day', 'perfect 100%', 'PRAYERS-APART: with no own actions the prayers decide it; all five is perfect.'),
  ('only_prayers', 'owes', '-', 'Not missed, so nothing owed.'),
  ('only_prayers', 'streak', '8', 'It counts like any perfect day.'),
  ('excused_nothing', '04:30 list', '5 to tick, 0 set aside', 'On her excused days the prayers stay on Today, as Remember Allaah.'),
  ('excused_nothing', 'day', 'perfect 100%', 'PRAYERS-APART: no prayer is due and nothing of her own: the same as a day with no own action and all five prayers.'),
  ('excused_nothing', 'owes', '-', 'Not missed, so nothing owed.'),
  ('excused_nothing', 'streak', '8', 'It counts like any day that counted, so nobody can tell.'),
  ('excused_nothing', 'told', 'Your day is ready', 'The morning plan only: no prayer is due, so no last call.');
-- ADMIN-FORM (20270222997590, before 20270222997900's revoke): where its patch is in, an admin sees one "compulsory" form.
update want set value = 'compulsory, shown: none', rule = 'An admin reads "a compulsory action was left undone", with no %, counts, list or prayer (20270222997590, ADMIN-FORM).'
 where member = 'prayer_left' and what = 'admin sees'
   and position('PRAYERS-APART: a day missed for a compulsory item (an own MUST or a prayer), one form'
                in pg_get_functiondef('public.missed_day_page(uuid, date, uuid)'::regprocedure)) > 0;
-- PRAYERS-APART: from its start date the % is the member's own actions (three, or five for missed_must), not eight or ten.
update want set value = 'missed 33%', rule = 'One of her three own actions is under 80% (PRAYERS-APART: the prayers aren''t in the %).'
 where member in ('misses_with_buddy', 'no_buddy', 'solo', 'solo_buddy_a') and what = 'day' and pg_temp.apart_in();
update want set value = 'missed 80%', rule = 'A MUST left undone makes the day missed, even at 80% of own actions (PRAYERS-APART).'
 where member = 'missed_must' and what = 'day' and pg_temp.apart_in();
update want set value = 'buddy at 33%, family: -', rule = 'Solo buddies see each other''s day, own actions only (PRAYERS-APART), and nothing names a family.'
 where member = 'solo_buddy_b' and what = '12:00 buddy' and pg_temp.apart_in();
update want set value = 'Your five daily prayers start today', rule = 'One notice that morning, carrying the plan (Reviewer, c702): the prayers "start", since "count" would read as the 80%; no "Your day is ready"; none in the evening.'
 where member = 'prayers_first_day' and what = 'told' and pg_temp.apart_in();
-- FEE-DEADLINE: "Ticking is still paused" is only for the days after the first; on the day it starts, "Ticking is paused" once.
update want set value = 'Ticking is paused', rule = 'They''re told why: "Ticking is paused" once on the first day; "still paused" only on later days (FEE-DEADLINE).'
 where member = 'fee_due' and what = 'told' and to_regproc('private.paused_started_before_today') is not null;

-- Live since 27 Dec (895000 SYNC-LATER, 897000 PAUSE-PRAYERS): no skip; a release without them fails (Reviewer, 08:18).
create temp table skip (member text, why text) on commit drop;
insert into skip select 'prayers_first_day', 'FIRST-PRAYERS (20270222898000) is not in this release' where to_regproc('private.is_first_prayer_day') is null;
insert into skip select 'ended_as_mistake', 'END-PAUSE (20270222899000) is not in this release' where to_regproc('public.admin_end_pause_preview') is null;
insert into skip select k, 'SOLO (20270222920000) is not in this release' from kinds where k in ('solo', 'solo_buddy_a', 'solo_buddy_b') and not pg_temp.solo_in();
insert into skip select k, 'NO-FEE (20270222930000) is not in this release' from kinds where k in ('no_fee', 'solo_no_fee') and not pg_temp.no_fee_in();
insert into skip select 'solo_no_fee', 'SOLO (20270222920000) is not in this release' where not pg_temp.solo_in() and pg_temp.no_fee_in();
insert into skip select 'fee_last_day', 'FEE-DEADLINE (20270222940000) is not in this release' where not pg_temp.deadline_in();
insert into skip select k, 'PRAYERS-APART is asleep (no date set) or not in this release: PRETEND_APART=1 switches it on' from kinds
 where k in ('prayer_left', 'only_prayers', 'excused_nothing') and not pg_temp.apart_in();
delete from skip where current_setting('pretend.no_skips') = '1';

select '1..' || count(*) from want;
select case when k.why is not null then 'ok ' || row_number() over (order by w.member, w.what) || ' - ' || w.member || ' · ' || w.what || ' # SKIP ' || k.why
            when s.value is not distinct from w.value then 'ok ' || row_number() over (order by w.member, w.what) || ' - ' || w.member || ' · ' || w.what || ': ' || w.value || '  (' || w.rule || ')'
            else 'not ok ' || row_number() over (order by w.member, w.what) || ' - ' || w.member || ' · ' || w.what || E'\n#   rule: ' || w.rule
                 || E'\n#   got:  ' || coalesce(s.value, '(nothing)') || E'\n#   want: ' || w.value end
  from want w left join seen s on s.member = w.member and s.what = w.what left join skip k on k.member = w.member
 order by w.member, w.what;
rollback;
