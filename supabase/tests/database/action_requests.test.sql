-- CHANGE-REQUEST (Reviewer, 21 Dec 23:45; Muheez's decision): outside the month-end window a member asks to edit or
-- delete an action, with a reason; an admin approves or doesn't. Approved changes start her next day, on the existing
-- versioning. Synthetic people: member A (e1) with a goal of three actions from 10 March (Action 1 a MUST; Action 2
-- with a copy in her April plan), F in her family (e2), member B (e3) with one action, admin O (e4). Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(49);

insert into auth.users (id, email)
select ('e4c00000-0000-4000-8000-0000000000e' || n)::uuid, 'cr-' || n || '@example.test' from generate_series(1, 4) n;
update public.profiles set gender = 'sister' where id = 'e4c00000-0000-4000-8000-0000000000e1';
insert into public.spaces (id, slug, name) values ('e4c00000-0000-4000-8000-0000000000a1', 'change-req', 'Change requests');
insert into public.space_settings (space_id) values ('e4c00000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, created_at, role)
select 'e4c00000-0000-4000-8000-0000000000a1', ('e4c00000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-09 12:00+00',
       (case when n = 4 then 'admin' else 'member' end)::public.space_role
  from generate_series(1, 4) n;
insert into public.buddy_families (id, space_id, name) values ('e4c00000-0000-4000-8000-0000000000f1', 'e4c00000-0000-4000-8000-0000000000a1', 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000f1', 'e4c00000-0000-4000-8000-0000000000e1', '2027-03-01'),
  ('e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000f1', 'e4c00000-0000-4000-8000-0000000000e2', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('e4c00000-0000-4000-8000-0000000000b1', 'e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'faith', 'Closer to the Quran', 30, 'days'),
  ('e4c00000-0000-4000-8000-0000000000b4', 'e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e1',
   '2027-04-01', 'faith', 'Closer to the Quran', 30, 'days'),
  ('e4c00000-0000-4000-8000-0000000000b2', 'e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e3',
   '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, must, effective_from, effective_to)
select ('e4c00000-0000-4000-8000-0000000000c' || n)::uuid, 'e4c00000-0000-4000-8000-0000000000a1',
       'e4c00000-0000-4000-8000-0000000000e1', 'e4c00000-0000-4000-8000-0000000000b1',
       ('e4c00000-0000-4000-8000-0000000000d' || n)::uuid, 'Action ' || n, n = 1, '2027-03-10', '2027-03-31'
  from generate_series(1, 3) n;
-- Action 2's copy in her April plan (same series), not started yet.
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  ('e4c00000-0000-4000-8000-0000000000c9', 'e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e1',
   'e4c00000-0000-4000-8000-0000000000b4', 'e4c00000-0000-4000-8000-0000000000d2', 'Action 2', '2027-04-01');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('e4c00000-0000-4000-8000-0000000000c8', 'e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e3',
   'e4c00000-0000-4000-8000-0000000000b2', 'Walk', '2027-03-10');
insert into public.tasks (id, space_id, owner_id, title, builtin, anchor, effective_from) values
  ('e4c00000-0000-4000-8000-0000000000c7', 'e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e1',
   'Fajr', 'fajr', 'after_fajr', '2027-03-01');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'e4c00000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.t(p_n text) returns uuid language sql as $$ select ('e4c00000-0000-4000-8000-0000000000c' || p_n)::uuid $$;
create function pg_temp.ask(p_n text, p_kind text, p_after jsonb) returns uuid language sql as $$
  select public.request_action_change(pg_temp.t(p_n), p_kind, p_after, 'Work moved my mornings to the site office.')
$$;
create function pg_temp.versions(p_series text) returns text language sql security definer as $$
  select string_agg(title || ' ' || effective_from || '..' || coalesce(effective_to::text, 'open') || case when must then ' MUST' else '' end, '; '
                    order by effective_from)
    from public.tasks where series_id = ('e4c00000-0000-4000-8000-0000000000d' || p_series)::uuid
$$;
create function pg_temp.status(p_id uuid) returns text language sql security definer as $$
  select status || coalesce(' ' || effective_from, '') from public.action_requests where id = p_id $$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;

-- 15 March, mid-morning in Lagos: the window is closed. She ticked Action 1 this morning.
select pg_temp.at('2027-03-15 09:00+00');
select pg_temp.act_as('e1');
select lives_ok($$ select public.set_task_done(pg_temp.t('1'), '2027-03-15', true, gen_random_uuid(), null) $$, 'setup: A ticks Action 1 today');

-- Asking: what she must give.
select throws_ok($$ select public.request_action_change(pg_temp.t('1'), 'edit', '{"title":"Read 3 pages"}', 'too short') $$,
  '22023', 'reason_too_short', 'CHANGE-REQUEST-1: a reason of at least 20 characters');
select throws_ok($$ select pg_temp.ask('1', 'edit', '{"title":"Action 1"}') $$, '22023', 'no_change', 'CHANGE-REQUEST-2: an edit must change something');
select throws_ok($$ select pg_temp.ask('1', 'edit', '{"amount":0}') $$, '22023', 'bad_change', 'CHANGE-REQUEST-3: an amount of 0 is refused');
select throws_ok($$ select pg_temp.ask('1', 'edit', '{"schedule":"days","days":[]}') $$, '22023', 'bad_change', 'CHANGE-REQUEST-4: "on days" needs days');
select throws_ok($$ select pg_temp.ask('1', 'edit', '{"anchor":"at_time"}') $$, '22023', 'bad_change', 'CHANGE-REQUEST-5: "at a time" needs a time');
select throws_ok($$ select pg_temp.ask('7', 'edit', '{"title":"Dawn prayer"}') $$, 'P0002', 'not_found', 'CHANGE-REQUEST-6: never a built-in prayer');

-- An edit: Action 1 renamed and no longer a MUST.
insert into ids values ('e1', pg_temp.ask('1', 'edit', '{"title":"Read 3 pages","must":false}'));
select is(pg_temp.status((select v from ids where k = 'e1')), 'waiting', 'CHANGE-REQUEST-7: sent, it waits for an admin');
select is(pg_temp.versions('1'), 'Action 1 2027-03-10..2027-03-31 MUST', 'CHANGE-REQUEST-8: while it waits the action counts as it is (still a MUST)');
select throws_ok($$ select pg_temp.ask('1', 'delete', null) $$, 'P0001', 'already_waiting', 'CHANGE-REQUEST-9: one waiting request per action');
select is((select jsonb_array_length(public.my_action_requests('e4c00000-0000-4000-8000-0000000000a1'))), 1, 'CHANGE-REQUEST-10: she sees her request');
select throws_ok($$ insert into public.action_requests (space_id, user_id, kind, series_id, before, reason)
                    values ('e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e1', 'delete',
                            'e4c00000-0000-4000-8000-0000000000d3', '{}', 'Written straight into the table.') $$,
  '42501', null, 'CHANGE-REQUEST-11: nobody writes requests directly');
select throws_ok($$ select public.decide_action_request((select v from ids where k = 'e1'), true) $$, '42501', 'not_allowed',
  'CHANGE-REQUEST-12: a member can''t approve her own request');

-- Privacy: her family and other members can't see that a request exists.
select pg_temp.act_as('e2');
select is((select count(*)::int from public.action_requests), 0, 'CHANGE-REQUEST-13: her family sees no request (RLS)');
select pg_temp.act_as('e3');
select is((select count(*)::int from public.action_requests), 0, 'CHANGE-REQUEST-14: another member sees no request');
select throws_ok($$ select public.request_action_change(pg_temp.t('2'), 'delete', null, 'Not my action, but I am asking anyway.') $$,
  'P0002', 'not_found', 'CHANGE-REQUEST-15: nobody asks about someone else''s action');
select throws_ok($$ select public.action_requests_for_admin('e4c00000-0000-4000-8000-0000000000a1') $$, '42501', 'not_allowed',
  'CHANGE-REQUEST-16: members can''t open the admin list');

-- The admin: the card, then a decision.
select pg_temp.act_as('e4');
select is((select count(*)::int from public.action_requests), 1, 'CHANGE-REQUEST-17: the Space''s admin sees it');
select is((select r -> 'before' ->> 'title' || ' -> ' || (r -> 'after' ->> 'title') || ' · ' || (r ->> 'family') || ' · ' || (r ->> 'goal')
             from jsonb_array_elements(public.action_requests_for_admin('e4c00000-0000-4000-8000-0000000000a1')) r),
  'Action 1 -> Read 3 pages · Sabr · Closer to the Quran', 'CHANGE-REQUEST-18: the card shows before, after, her family and the goal');
select ok((select (r -> 'history') ?& array['pause_requests', 'change_requests', 'pauses', 'leave_days', 'pardons', 'missed_days']
             from jsonb_array_elements(public.action_requests_for_admin('e4c00000-0000-4000-8000-0000000000a1')) r),
  'CHANGE-REQUEST-19: with her 90-day history, requests of every kind included');
select is((select r -> 'member' ->> 'gender' from jsonb_array_elements(public.action_requests_for_admin('e4c00000-0000-4000-8000-0000000000a1')) r),
  'sister', 'CHANGE-REQUEST-42: the card knows the member''s gender, for the right pronouns');
select throws_ok($$ select public.decide_action_request((select v from ids where k = 'e1'), false, ' ') $$, '22023', 'note_required',
  'CHANGE-REQUEST-20: "Not approve" needs a note');
select lives_ok($$ select public.decide_action_request((select v from ids where k = 'e1'), true) $$, 'CHANGE-REQUEST-21: the admin approves');
select is(pg_temp.status((select v from ids where k = 'e1')), 'approved 2027-03-16', 'CHANGE-REQUEST-22: from her next day, never today');
select is(pg_temp.versions('1'), 'Action 1 2027-03-10..2027-03-15 MUST; Read 3 pages 2027-03-16..2027-03-31',
  'CHANGE-REQUEST-23: today''s version ends today, the new one starts tomorrow on the same series');
reset role;
select is((select count(*)::int from public.task_days where task_id = pg_temp.t('1') and day = '2027-03-15' and done), 1,
  'CHANGE-REQUEST-24: today''s tick stays on today''s version');
select is((select title from public.notifications where user_id = 'e4c00000-0000-4000-8000-0000000000e1'
            and dedupe_key = 'action-change-decided:' || (select v from ids where k = 'e1')), 'Your change is approved',
  'CHANGE-REQUEST-25: she is told in the app');
select is((select count(*)::int from public.audit_log where target_id = (select v from ids where k = 'e1')
            and action in ('action_change.requested', 'action_change.approved')), 2, 'CHANGE-REQUEST-26: asking and approving are audit-logged');

-- An edit to an action with a copy in her April plan: the copy changes in place.
select pg_temp.act_as('e1');
insert into ids values ('e2', pg_temp.ask('2', 'edit', '{"schedule":"days","days":[5,1,3],"anchor":"at_time","at_time":"06:30","amount":2}'));
select pg_temp.act_as('e4');
select lives_ok($$ select public.decide_action_request((select v from ids where k = 'e2'), true, 'Fine, good luck') $$, 'setup: approved');
reset role;
select is((select string_agg(effective_from || ' ' || schedule || ' ' || coalesce(days::text, '-') || ' ' || coalesce(to_char(at_time, 'HH24:MI'), '-') || ' x' || amount, '; ' order by effective_from)
             from public.tasks where series_id = 'e4c00000-0000-4000-8000-0000000000d2'),
  '2027-03-10 daily - - x1; 2027-03-16 days {1,3,5} 06:30 x2; 2027-04-01 days {1,3,5} 06:30 x2',
  'CHANGE-REQUEST-27: days, time and amount change from tomorrow, and the April copy changes in place');

-- A delete closes the series from tomorrow.
select pg_temp.act_as('e1');
insert into ids values ('d3', pg_temp.ask('3', 'delete', null));
select pg_temp.act_as('e4');
select lives_ok($$ select public.decide_action_request((select v from ids where k = 'd3'), true) $$, 'setup: delete approved');
select is(pg_temp.versions('3'), 'Action 3 2027-03-10..2027-03-15', 'CHANGE-REQUEST-28: a delete ends the action today and opens nothing');

-- Not approved: nothing changes, and she reads the note.
select pg_temp.act_as('e1');
insert into ids values ('n1', pg_temp.ask('1', 'delete', null));
select pg_temp.act_as('e4');
select lives_ok($$ select public.decide_action_request((select v from ids where k = 'n1'), false, 'Keep it for the rest of March') $$, 'setup: not approved');
select is(pg_temp.versions('1'), 'Action 1 2027-03-10..2027-03-15 MUST; Read 3 pages 2027-03-16..2027-03-31', 'CHANGE-REQUEST-29: not approved changes nothing');
select pg_temp.act_as('e1');
select is((select r ->> 'note' from jsonb_array_elements(public.my_action_requests('e4c00000-0000-4000-8000-0000000000a1')) r
            where r ->> 'id' = (select v::text from ids where k = 'n1')), 'Keep it for the rest of March', 'CHANGE-REQUEST-30: she reads the admin''s note');

-- Cancelling while it waits.
insert into ids values ('c1', pg_temp.ask('1', 'edit', '{"title":"Read 4 pages"}'));
select lives_ok($$ select public.cancel_action_request((select v from ids where k = 'c1')) $$, 'CHANGE-REQUEST-31: she cancels while it waits');
select throws_ok($$ select public.cancel_action_request((select v from ids where k = 'c1')) $$, 'P0001', 'already_decided', 'CHANGE-REQUEST-32: only once, and only while waiting');
select is(pg_temp.status((select v from ids where k = 'c1')), 'cancelled', 'CHANGE-REQUEST-33: it shows as cancelled');

-- The request no longer describes the action (changed since): approving is refused, nothing changes.
insert into ids values ('s1', pg_temp.ask('1', 'edit', '{"title":"Read 5 pages"}'));
reset role;
update public.tasks set title = 'Read 6 pages' where series_id = 'e4c00000-0000-4000-8000-0000000000d1' and effective_from = '2027-03-16';
select pg_temp.act_as('e4');
select throws_ok($$ select public.decide_action_request((select v from ids where k = 's1'), true) $$, 'P0001', 'action_changed',
  'CHANGE-REQUEST-34: an action changed since she asked isn''t overwritten');

-- Her goal's last action: the goal stays, with no actions.
select pg_temp.act_as('e3');
insert into ids values ('w1', public.request_action_change(pg_temp.t('8'), 'delete', null, 'My knee is injured, walking is out for now.'));
select pg_temp.act_as('e4');
select lives_ok($$ select public.decide_action_request((select v from ids where k = 'w1'), true) $$, 'setup: last action deleted');
reset role;
select is((select count(*)::int from public.goals where id = 'e4c00000-0000-4000-8000-0000000000b2' and dropped_from is null), 1,
  'CHANGE-REQUEST-35: the goal stays');
select is((select count(*)::int from public.tasks where goal_id = 'e4c00000-0000-4000-8000-0000000000b2' and coalesce(effective_to, '2027-03-16') >= '2027-03-16'), 0,
  'CHANGE-REQUEST-36: with no actions from tomorrow');

-- In the month-end window she edits directly, so a request is refused.
select pg_temp.at('2027-03-31 12:30+00');
select pg_temp.act_as('e1');
select throws_ok($$ select public.request_action_change((select id from public.tasks where series_id = 'e4c00000-0000-4000-8000-0000000000d2'
                      and effective_from = '2027-03-16'), 'delete', null, 'Work moved my mornings to the site office.') $$,
  'P0001', 'edit_directly', 'CHANGE-REQUEST-37: refused in the month-end window (last day)');
select pg_temp.at('2027-03-01 09:00+00');
select throws_ok($$ select pg_temp.ask('2', 'delete', null) $$, 'P0001', 'edit_directly', 'CHANGE-REQUEST-38: and on the 1st before noon');

-- Who may call what, and Download my data.
reset role;
select ok(not has_function_privilege('anon', 'public.request_action_change(uuid, text, jsonb, text, uuid)', 'execute'),
  'CHANGE-REQUEST-39: signed-out visitors can''t ask');
select ok(not has_table_privilege('authenticated', 'public.action_requests', 'insert,update,delete'),
  'CHANGE-REQUEST-40: members can only read the table');
select ok(position('action_requests' in pg_get_functiondef('public.export_my_data()'::regprocedure)) > 0,
  'CHANGE-REQUEST-41: Download my data includes her change requests');

-- Reviewer, 22 Dec: a refused request's photo can be thrown away, but never one a change request or a pause request
-- uses, waiting or decided. Photos: 1 waiting change, 2 cancelled change, 3 a pause request, 4 unused, 5 another member's.
select set_config('request.jwt.claims', '', true);
insert into public.files (id, space_id, owner_id, kind, r2_key, mime, size_bytes)
select ('e4c00000-0000-4000-8000-00000000090' || n)::uuid, 'e4c00000-0000-4000-8000-0000000000a1',
       ('e4c00000-0000-4000-8000-0000000000e' || case when n = 5 then 3 else 1 end)::uuid, 'pause_photo', 'change-req/discard-' || n, 'image/png', 10
  from generate_series(1, 5) n;
insert into public.action_requests (space_id, user_id, kind, series_id, before, reason, status, photo_file_id)
select 'e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e1', 'delete', gen_random_uuid(), '{}', 'Work moved my mornings to the site office.', st,
       ('e4c00000-0000-4000-8000-00000000090' || n)::uuid
  from (values (1, 'waiting'), (2, 'cancelled')) v (n, st);
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason, photo_file_id) values
  ('e4c00000-0000-4000-8000-0000000000a1', 'e4c00000-0000-4000-8000-0000000000e1', '2027-05-01', '2027-05-02', true, 'Travelling for a family emergency.', 'e4c00000-0000-4000-8000-000000000903');
select pg_temp.act_as('e1');
select public.discard_pause_photo(('e4c00000-0000-4000-8000-00000000090' || n)::uuid) from generate_series(1, 5) n;
reset role;
select is((select string_agg(right(id::text, 1), ',' order by id) from public.files where id::text like 'e4c00000-%-00000000090_' and removed_at is null), '1,2,3,5',
  'CHANGE-REQUEST-42: only her own photo that no request uses is discarded');
select ok(not has_function_privilege('anon', 'public.discard_pause_photo(uuid)', 'execute'), 'CHANGE-REQUEST-43: signed-out visitors can''t discard one');

select * from finish();
rollback;
