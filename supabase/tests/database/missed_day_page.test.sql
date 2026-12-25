-- WHY-MISSED and MISSED-DAY-PAGE (#27, 23 Dec): one missed day in full, for the member's own day, or for an owner or
-- admin of that group and a member's missed day; and the reason in the admins' list. Own rows only (8d5*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(58);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('8d500000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.sp(n int) returns uuid language sql as $$ select ('8d500000-0000-4000-8000-0000000000a' || n)::uuid $$;
create function pg_temp.act(n int, aal text default 'aal2') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p || '+00', true) $$;

-- 1 owns the first group. 2 is the member whose days these are (a sister). 3 is her buddy and in her family, 4 a moderator,
-- 5 an admin, 6 owns the second group (its MUST rule is off), 7 its member, 8 has left the first group.
insert into auth.users (id, email) select pg_temp.u(n), 'missed-day-page-' || n || '@example.test' from generate_series(1, 8) n;
update public.profiles set time_zone = 'UTC', gender = 'sister', first_name = 'Synth' || right(id::text, 1) where id::text like '8d500000-%';
insert into public.spaces (id, slug, name) values (pg_temp.sp(1), 'missed-day-page-1', 'MUST rule on'), (pg_temp.sp(2), 'missed-day-page-2', 'MUST rule off');
insert into public.space_settings (space_id, non_negotiable_miss_is_missed_day, miss_reflection_note, miss_buddy_note)
values (pg_temp.sp(1), true, true, false), (pg_temp.sp(2), false, false, false);
insert into public.memberships (space_id, user_id, role, status, created_at)
select pg_temp.sp(g), pg_temp.u(n), r::public.space_role, st, '2027-03-01 12:00+00'
  from (values (1, 1, 'owner', 'active'), (1, 2, 'member', 'active'), (1, 3, 'member', 'active'), (1, 4, 'moderator', 'active'), (1, 5, 'admin', 'active'),
               (2, 6, 'owner', 'active'), (2, 7, 'member', 'active'), (1, 8, 'member', 'left')) v(g, n, r, st);
insert into public.buddy_families (id, space_id, name) values ('8d500000-0000-4000-8000-0000000000f1', pg_temp.sp(1), 'Synth family');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.sp(1), '8d500000-0000-4000-8000-0000000000f1', pg_temp.u(n), '2027-03-01' from generate_series(2, 3) n;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, started_on)
values (pg_temp.sp(1), '8d500000-0000-4000-8000-0000000000f1', pg_temp.u(2), pg_temp.u(3), '2027-03-01');
-- Five actions each, the first a MUST. Hers also has a sixth that excused days set aside, from the 16th.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('8d500000-0000-4000-8000-0000000000b' || g)::uuid, pg_temp.sp(g), pg_temp.u(m), '2027-03-01', 'faith', 'Goal', 30, 'days' from (values (1, 2), (2, 7)) v(g, m);
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('8d500000-0000-4000-8000-000000000c' || g || n)::uuid, pg_temp.sp(g), pg_temp.u(m), ('8d500000-0000-4000-8000-0000000000b' || g)::uuid,
       'Action ' || n, n = 1, '2027-03-10' from (values (1, 2), (2, 7)) v(g, m), generate_series(1, 5) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, excused, effective_from)
values ('8d500000-0000-4000-8000-000000000c16', pg_temp.sp(1), pg_temp.u(2), '8d500000-0000-4000-8000-0000000000b1', 'Private action', true, true, '2027-03-16');

create function pg_temp.task(g int, n int) returns uuid language sql as $$ select ('8d500000-0000-4000-8000-000000000c' || g || n)::uuid $$;
-- She (or 7, in the second group) ticks these at 9:34pm, the latest number first, and the day closes at 11pm.
create function pg_temp.tick(g int, p_day date, p_ticks int[]) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_day || ' 21:34');
  perform pg_temp.act(case g when 1 then 2 else 7 end);
  perform public.set_task_done(pg_temp.task(g, t), p_day, true, gen_random_uuid(), (p_day || ' 21:34+00')::timestamptz - make_interval(mins => t)) from unnest(p_ticks) t;
  execute 'reset role';
end $$;
create function pg_temp.close(g int, p_day date) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_day || ' 23:05');
  perform private.close_member_day(pg_temp.sp(g), pg_temp.u(case g when 1 then 2 else 7 end), p_day);
end $$;
-- What person n reads of person m's day (null: their own).
create function pg_temp.page(n int, p_day date, m int default null, g int default 1) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act(n);
  v := public.missed_day_page(pg_temp.sp(g), p_day, case when m is not null then pg_temp.u(m) end);
  execute 'reset role';
  return v;
end $$;
create function pg_temp.score(v jsonb) returns text language sql as $$ select concat_ws(' ', v ->> 'status', v ->> 'reason', v ->> 'done', v ->> 'total', v ->> 'pct') $$;
create function pg_temp.titles(v jsonb, st text) returns text language sql as $$
  select string_agg(t ->> 'title', ', ' order by n) from jsonb_array_elements(v -> 'tasks') with ordinality x(t, n) where t ->> 'state' = st $$;

-- 10 March: 80% with the MUST left. ---------------------------------------------------------------
select pg_temp.tick(1, '2027-03-10', '{2,3,4,5}'), pg_temp.close(1, '2027-03-10');
select pg_temp.at('2027-03-11 08:00');
-- The one who has left has a missed day too, so what refuses it is that they left.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values (pg_temp.sp(1), pg_temp.u(8), '2027-03-10', 'missed', 5, 1, 20);
select is(pg_temp.score(pg_temp.page(2, '2027-03-10')), 'missed must 4 5 80', 'exactly 80% with the MUST left: it was the MUST');
select is(pg_temp.titles(pg_temp.page(2, '2027-03-10'), 'left'), 'Action 1', 'and she reads which');
select is(pg_temp.titles(pg_temp.page(2, '2027-03-10'), 'done'), 'Action 5, Action 4, Action 3, Action 2', 'what was done is in the order it was ticked');
select is((pg_temp.page(2, '2027-03-10') #>> '{tasks,0,ticked_at}')::timestamptz, '2027-03-10T21:29:00+00:00'::timestamptz, 'with the moment they tapped');
select ok(not (pg_temp.page(2, '2027-03-10') #> '{tasks,0}') ? 'saved_at', 'and nothing about saving, when it was saved then');
select is(pg_temp.page(2, '2027-03-10') #>> '{owed,kind}', 'reflection_note', 'she still owes the voice note');
select is((pg_temp.page(2, '2027-03-10') ->> 'lock_at')::timestamptz, '2027-03-10 23:00+00'::timestamptz, 'and when ticking closed');
-- (The rows refuse a change after the close, so with their triggers off.)
set local session_replication_role = replica;
update public.task_days set synced_at = '2027-03-10 22:10+00' where task_id = pg_temp.task(1, 5) and day = '2027-03-10';
set local session_replication_role = origin;
select is((pg_temp.page(2, '2027-03-10') #>> '{tasks,0,saved_at}')::timestamptz, '2027-03-10T22:10:00+00:00'::timestamptz, 'a tick that reached us much later says when');

-- The two ways in, and nobody else. ----------------------------------------------------------------
select is((select count(*)::int from public.audit_log where space_id = pg_temp.sp(1) and action = 'missed_day.opened'), 0, 'reading your own day isn''t written to the audit log');
select is(pg_temp.score(pg_temp.page(1, '2027-03-10', 2)), 'missed must 4 5 80', 'the owner reads the same day');
select is(pg_temp.titles(pg_temp.page(5, '2027-03-10', 2), 'left'), 'Action 1', 'so does an admin, with the MUST named');
select is((select string_agg(actor_id::text || ' ' || target_id || ' ' || details::text, ', ' order by actor_id) from public.audit_log where space_id = pg_temp.sp(1) and action = 'missed_day.opened'),
  pg_temp.u(1) || ' ' || pg_temp.u(2) || ' {"day": "2027-03-10"}, ' || pg_temp.u(5) || ' ' || pg_temp.u(2) || ' {"day": "2027-03-10"}', 'each opening is in the audit log: who, whose and which day, nothing else');
select is(pg_temp.page(3, '2027-03-10', 2), null, 'her buddy, in her family, reads nothing');
select is(pg_temp.page(4, '2027-03-10', 2), null, 'nor a moderator');
select is(pg_temp.page(6, '2027-03-10', 2), null, 'nor the owner of another group');
select is(pg_temp.page(6, '2027-03-10', 2, 2), null, 'nor through their own group');
select pg_temp.act(1, 'aal1');
select is(public.missed_day_page(pg_temp.sp(1), '2027-03-10', pg_temp.u(2)), null, 'nor the owner without the second step');
reset role;
select is(pg_temp.page(8, '2027-03-10'), null, 'nor someone who left the group');
select ok(not has_function_privilege('anon', 'public.missed_day_page(uuid, date, uuid)', 'execute'), 'nor anyone signed out');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.missed_day_page('8d500000-0000-4000-8000-0000000000a1', '2027-03-10') $$, '42501', 'not_signed_in', 'or without an account');
select is((select count(*)::int from public.audit_log where space_id = pg_temp.sp(1) and action = 'missed_day.opened'), 2, 'and nobody refused is in the audit log');

-- 11 March: 60%, nothing overdue yet (the note for the 10th was sent). ------------------------------
update public.miss_items set status = 'submitted', submitted_at = '2027-03-11 08:00+00' where member_id = pg_temp.u(2) and day = '2027-03-10';
select pg_temp.tick(1, '2027-03-11', '{1,2,3}'), pg_temp.close(1, '2027-03-11');
select is(pg_temp.score(pg_temp.page(2, '2027-03-11')), 'missed under 3 5 60', 'under 80% with the MUST done: it was the %');
select is(pg_temp.page(2, '2027-03-10') -> 'owed', 'null'::jsonb, 'a note already sent isn''t asked for again');
-- 12 March: a day that counted, and one that hasn't come: the same answer. --------------------------
update public.miss_items set status = 'submitted', submitted_at = '2027-03-12 08:00+00' where member_id = pg_temp.u(2) and day = '2027-03-11';
select pg_temp.tick(1, '2027-03-12', '{1,2,3,4}'), pg_temp.close(1, '2027-03-12');
select is(array[pg_temp.page(2, '2027-03-12'), pg_temp.page(1, '2027-03-12', 2), pg_temp.page(1, '2027-04-30', 2), pg_temp.page(1, '2027-03-12', 7), pg_temp.page(1, '2027-03-10', 8)],
  array[null, null, null, null, null]::jsonb[], 'a day that counted, no such day, another group''s member, or one who left: nothing, and no way to tell which');
-- 13 March: all done, but something was overdue when ticking closed. --------------------------------
select pg_temp.tick(1, '2027-03-13', '{1,2,3,4,5}');
insert into public.miss_items (space_id, owner_id, member_id, day, kind, status, min_seconds, due_at)
values (pg_temp.sp(1), pg_temp.u(2), pg_temp.u(3), '2027-03-12', 'buddy_note', 'open', 120, '2027-03-13 22:00+00');
select pg_temp.close(1, '2027-03-13');
select is(pg_temp.score(pg_temp.page(2, '2027-03-13')), 'missed overdue 5 5 100', 'everything done, but something overdue');
select is(pg_temp.page(2, '2027-03-13') -> 'overdue', '[{"to": "Synth3", "day": "2027-03-12", "kind": "buddy_note"}]'::jsonb, 'and it says what');
-- What was overdue then stays named, whatever became of it since: cleared, undone or pardoned.
create function pg_temp.named() returns text language sql as $$
  select pg_temp.score(pg_temp.page(2, '2027-03-13')) || ' ' || (pg_temp.page(2, '2027-03-13') -> 'overdue')::text || ' ' || (pg_temp.page(2, '2027-03-13') ->> 'status') $$;
savepoint s0;
update public.miss_items set status = 'void', voided_at = '2027-03-14 07:00+00', cleared_at = '2027-03-14 07:00+00' where owner_id = pg_temp.u(2) and kind = 'buddy_note';
select is(pg_temp.named(), 'missed overdue 5 5 100 [{"to": "Synth3", "day": "2027-03-12", "kind": "buddy_note"}] missed', 'cleared by an admin since: it still says what was overdue');
select is(pg_temp.page(1, '2027-03-13', 2) -> 'overdue', pg_temp.page(2, '2027-03-13') -> 'overdue', 'and so does an admin''s page');
update public.miss_items set voided_at = '2027-03-13 22:30+00', cleared_at = '2027-03-13 22:30+00' where owner_id = pg_temp.u(2) and kind = 'buddy_note';
select is(pg_temp.page(2, '2027-03-13') -> 'overdue', '[]'::jsonb, 'cleared before ticking closed: it wasn''t overdue then');
update public.miss_items set voided_at = '2027-03-14 07:00+00', submitted_at = '2027-03-13 22:30+00' where owner_id = pg_temp.u(2) and kind = 'buddy_note';
select is(pg_temp.page(2, '2027-03-13') -> 'overdue', '[]'::jsonb, 'nor sent before it');
rollback to s0;
-- The other's day is undone, and this one with it: its MUST wasn't ticked either, but ticking was paused.
update public.task_days set done = false where task_id = pg_temp.task(1, 1) and day = '2027-03-13';
insert into public.missed_day_undos (space_id, user_id, day, undone_at, followed) values
  (pg_temp.sp(1), pg_temp.u(3), '2027-03-12', '2027-03-14 07:00+00', false), (pg_temp.sp(1), pg_temp.u(2), '2027-03-13', '2027-03-14 07:00+00', true);
update public.miss_items set status = 'void', voided_at = '2027-03-14 07:00+00' where owner_id = pg_temp.u(2) and kind = 'buddy_note';
select private.close_member_day(pg_temp.sp(1), pg_temp.u(2), '2027-03-13');
select is((select status || ' ' || blocked from public.day_results where user_id = pg_temp.u(2) and day = '2027-03-13'), 'pardoned false', '(undone, and counted again without what blocked it)');
select is(pg_temp.named(), 'pardoned overdue 4 5 80 [{"to": "Synth3", "day": "2027-03-12", "kind": "buddy_note"}] pardoned', 'undone with the day that blocked it: still why it was missed, never the MUST');
rollback to s0;
-- Their own note, held while a pardon was being decided, blocked nothing, so it isn't named.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, status, min_seconds, due_at, voided_at)
values (pg_temp.sp(1), pg_temp.u(2), pg_temp.u(2), '2027-03-12', 'reflection_note', 'void', 300, '2027-03-13 09:00+00', '2027-03-14 07:00+00');
select is(jsonb_array_length(pg_temp.page(2, '2027-03-13') -> 'overdue'), 2, 'their own, voided since: named too');
insert into public.pardon_requests (space_id, member_id, day, status, created_at, decided_at) values (pg_temp.sp(1), pg_temp.u(2), '2027-03-12', 'granted', '2027-03-13 08:00+00', '2027-03-14 07:00+00');
select is(jsonb_array_length(pg_temp.page(2, '2027-03-13') -> 'overdue'), 1, 'but not if a pardon was being decided when ticking closed: it blocked nothing then');
delete from public.pardon_requests where member_id = pg_temp.u(2) and day = '2027-03-12';
insert into public.slept_off_uses (space_id, user_id, day, month, used_at, open_until) values (pg_temp.sp(1), pg_temp.u(2), '2027-03-12', '2027-03-01', '2027-03-13 10:00+00', '2027-03-13 23:00+00');
select is(jsonb_array_length(pg_temp.page(2, '2027-03-13') -> 'overdue'), 1, 'or while I slept off held it');
delete from public.slept_off_uses where user_id = pg_temp.u(2) and day = '2027-03-12';
insert into private.note_checks (item_id, sent_at, until_at) select id, '2027-03-13 08:00+00', '2027-03-14 06:00+00' from public.miss_items where owner_id = pg_temp.u(2) and member_id = pg_temp.u(2) and day = '2027-03-12' and kind = 'reflection_note';
select is(jsonb_array_length(pg_temp.page(2, '2027-03-13') -> 'overdue'), 1, 'or while an admin was checking it');
delete from private.note_checks where sent_at = '2027-03-13 08:00+00';
update public.miss_items set due_at = '2027-03-14 06:00+00' where owner_id = pg_temp.u(2) and member_id = pg_temp.u(2) and day = '2027-03-12' and kind = 'reflection_note';
select is(jsonb_array_length(pg_temp.page(2, '2027-03-13') -> 'overdue'), 1, 'or if it only fell due later');
rollback to s0;
update public.miss_items set status = 'submitted', submitted_at = '2027-03-14 08:00+00' where owner_id = pg_temp.u(2) and status = 'open';
-- 14 March: nothing ticked. An action renamed since, and one removed since, keep that day's list as it was.
select pg_temp.close(1, '2027-03-14');
update public.tasks set effective_to = '2027-03-14' where id in (pg_temp.task(1, 4), pg_temp.task(1, 5));
insert into public.tasks (space_id, owner_id, goal_id, series_id, title, effective_from)
select space_id, owner_id, goal_id, series_id, 'Renamed action', '2027-03-15' from public.tasks where id = pg_temp.task(1, 4);
select is(pg_temp.score(pg_temp.page(2, '2027-03-14')), 'missed must 0 5 0', 'nothing ticked at all');
select is(pg_temp.titles(pg_temp.page(2, '2027-03-14'), 'left'), 'Action 1, Action 2, Action 3, Action 4, Action 5', 'the actions as they were that day, with their old names');
-- Undone, then pardoned: she can still see it, an admin can't. ---------------------------------------
savepoint s1;
insert into public.missed_day_undos (space_id, user_id, day) values (pg_temp.sp(1), pg_temp.u(2), '2027-03-14');
select private.close_member_day(pg_temp.sp(1), pg_temp.u(2), '2027-03-14');
select is(pg_temp.score(pg_temp.page(2, '2027-03-14')) || ' ' || (pg_temp.page(2, '2027-03-14') ->> 'undone'), 'pardoned must 0 5 0 true', 'a day an admin undid: still why it was missed, and that it was undone');
select is(pg_temp.page(2, '2027-03-14') -> 'owed', 'null'::jsonb, 'with nothing owed');
select is(pg_temp.page(1, '2027-03-14', 2), null, 'an admin no longer opens it: it isn''t missed');
rollback to s1;
insert into public.pardon_requests (space_id, member_id, day, status, decided_at) values (pg_temp.sp(1), pg_temp.u(2), '2027-03-14', 'granted', now());
select private.close_member_day(pg_temp.sp(1), pg_temp.u(2), '2027-03-14');
select is(pg_temp.score(pg_temp.page(2, '2027-03-14')) || ' ' || (pg_temp.page(2, '2027-03-14') ->> 'undone'), 'pardoned must 0 5 0 false', 'or one that was pardoned');
rollback to s1;
update public.miss_items set status = 'submitted', submitted_at = '2027-03-15 08:00+00' where owner_id = pg_temp.u(2) and status = 'open';

-- Excused days. Four actions now, and from the 16th the private MUST. ---------------------------------
-- 16 March: ticked first, then set aside the same day.
select pg_temp.tick(1, '2027-03-16', '{6,2}');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(2), '2027-03-16', '2027-03-18');
select pg_temp.close(1, '2027-03-16');
select is(pg_temp.score(pg_temp.page(1, '2027-03-16', 2)), 'missed must 1 4 25', 'an action set aside after it was ticked isn''t in an admin''s count');
select unalike(pg_temp.page(1, '2027-03-16', 2)::text, '%Private action%', 'nor in the rows');
select is((select array_agg(k order by k) from jsonb_object_keys(pg_temp.page(1, '2027-03-16', 2)) k),
  '{day,done,first_name,lock_at,overdue,own,pct,reason,standard_pct,status,tasks,time_zone,total}'::text[], 'and nothing in the answer says that something was left out');
select is((select array_agg(distinct k order by k) from jsonb_array_elements(pg_temp.page(1, '2027-03-16', 2) -> 'tasks') t, jsonb_object_keys(t) k),
  '{anchor,must,state,ticked_at,title}'::text[], 'or that an action could be');
select is(pg_temp.page(2, '2027-03-16') -> 'set_aside', '[{"why": "excused", "title": "Private action"}]'::jsonb, 'she reads it herself');
update public.miss_items set status = 'submitted', submitted_at = '2027-03-17 08:00+00' where owner_id = pg_temp.u(2) and status = 'open';
-- 17 March: excused at the close, and she ends it at 11:30pm, so the private action counts again from that day.
select pg_temp.tick(1, '2027-03-17', '{1,2}'), pg_temp.close(1, '2027-03-17');
update public.excused_periods set ended_early_on = '2027-03-17' where user_id = pg_temp.u(2);
select is(pg_temp.score(pg_temp.page(1, '2027-03-17', 2)), 'missed under 2 4 50', 'excused days that end after the close don''t bring it back for an admin');
select unalike(pg_temp.page(1, '2027-03-17', 2)::text, '%Private action%', 'or name it');
update public.miss_items set status = 'submitted', submitted_at = '2027-03-18 08:00+00' where owner_id = pg_temp.u(2) and status = 'open';
-- 18 March: only the private MUST is left at the close (80%), and she starts excused days at 11:30pm. The counts differ.
select pg_temp.tick(1, '2027-03-18', '{1,2,3}');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select space_id, id, owner_id, '2027-03-18', true, '2027-03-18 21:00+00', gen_random_uuid() from public.tasks where title = 'Renamed action' and owner_id = pg_temp.u(2);
select pg_temp.close(1, '2027-03-18');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(2), '2027-03-18', '2027-03-20');
select is((select pct || ' ' || must_missed from public.day_results where user_id = pg_temp.u(2) and day = '2027-03-18'), '80 true', '(the close counted it)');
select is(pg_temp.score(pg_temp.page(1, '2027-03-18', 2)), 'missed 4 4 100', 'then an admin''s count is the rows'' own, and no MUST is spoken of that isn''t there');
select is(pg_temp.page(2, '2027-03-18') ->> 'reason', 'must', 'and she still reads why');

-- A tick saved after ticking had closed, that the close didn't count. --------------------------------
select pg_temp.at('2027-03-19 08:00');
set local session_replication_role = replica;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
values (pg_temp.sp(1), pg_temp.task(1, 3), pg_temp.u(2), '2027-03-17', true, '2027-03-17 23:20+00', gen_random_uuid());
set local session_replication_role = origin;
select is(pg_temp.titles(pg_temp.page(1, '2027-03-17', 2), 'late') || ' ' || pg_temp.score(pg_temp.page(1, '2027-03-17', 2)), 'Action 3 missed under 2 4 50', 'it isn''t among what was done, and isn''t in the score');

-- The second group, and the admins' list. ------------------------------------------------------------
select pg_temp.tick(2, '2027-03-10', '{2,3,4}'), pg_temp.close(2, '2027-03-10');
select is(pg_temp.score(pg_temp.page(7, '2027-03-10', null, 2)), 'missed under 3 5 60', 'where the MUST rule is off, it is only ever the %');
create function pg_temp.list(n int, g int) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act(n);
  select string_agg(concat_ws(' ', d ->> 'day', d ->> 'reason'), ', ' order by d ->> 'day', d ->> 'reason') into v from jsonb_array_elements(public.missed_days_for_admin(pg_temp.sp(g)) -> 'missed') d;
  execute 'reset role';
  return v;
end $$;
select is(pg_temp.list(1, 1), '2027-03-10 must, 2027-03-10 under, 2027-03-11 under, 2027-03-13 overdue, 2027-03-14 must, 2027-03-16 must, 2027-03-17 under, 2027-03-18 must', 'the admins'' list says why, in one word');
select is(pg_temp.list(6, 2), '2027-03-10 under', 'by that group''s own rule');
select ok(not has_function_privilege('authenticated', 'private.missed_reason(public.day_results)', 'execute'), 'the helper stays closed to signed-in people');

select * from finish();
rollback;
