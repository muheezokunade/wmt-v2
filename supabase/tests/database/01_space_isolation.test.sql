-- F-05 done when: a member of Space A cannot read or write anything in Space B
-- (01 Engineering Design 5.5).
--
-- Space A: a1 owner, a2 member, a3 admin.  Space B: b1 owner, b2 member.
-- x is signed in but belongs to no Space.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(48);

-- Fixtures (as postgres) -------------------------------------------------------

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'a1@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'a2@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'a3@example.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'b1@example.test'),
  ('00000000-0000-0000-0000-0000000000b2', 'b2@example.test'),
  ('00000000-0000-0000-0000-0000000000ff', 'x@example.test');

insert into public.spaces (id, slug, name) values
  ('0000000a-0000-0000-0000-000000000000', 'space-a', 'Space A'),
  ('0000000b-0000-0000-0000-000000000000', 'space-b', 'Space B');

-- The backup test runs on a restored copy of staging. Seed only these two Spaces.
create temporary view fixture_spaces as
select id from public.spaces where id in (
  '0000000a-0000-0000-0000-000000000000',
  '0000000b-0000-0000-0000-000000000000'
);

insert into public.space_settings (space_id) values
  ('0000000a-0000-0000-0000-000000000000'),
  ('0000000b-0000-0000-0000-000000000000');

insert into public.memberships (space_id, user_id, role) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'owner'),
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a2', 'member'),
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a3', 'admin'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'owner'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b2', 'member');

insert into public.invites (space_id, created_by) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1');

insert into public.files (space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'reflection_note', 'audio/webm', 1000, 10),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'reflection_note', 'audio/webm', 1000, 10);

insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('0000000a-0000-0000-0000-0000000000a6', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1',
   date_trunc('month', now())::date, 'faith', 'Goal A', 10, 'days'),
  ('0000000b-0000-0000-0000-0000000000b6', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1',
   date_trunc('month', now())::date, 'work', 'Goal B', 10, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('0000000a-0000-0000-0000-0000000000a8', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '0000000a-0000-0000-0000-0000000000a6', 'Task A', current_date),
  ('0000000b-0000-0000-0000-0000000000b8', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '0000000b-0000-0000-0000-0000000000b6', 'Task B', current_date);
update public.goals set title = title || ' (edited)'
  where space_id in (select id from pg_temp.fixture_spaces);  -- one goal_revisions row per Space

insert into public.buddy_families (id, space_id, name) values
  ('0000000a-0000-0000-0000-0000000000f7', '0000000a-0000-0000-0000-000000000000', 'Family A'),
  ('0000000b-0000-0000-0000-0000000000f7', '0000000b-0000-0000-0000-000000000000', 'Family B');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('0000000a-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000a2', current_date - 1),
  ('0000000a-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000a3', current_date - 1),
  ('0000000b-0000-0000-0000-000000000000', '0000000b-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000b1', current_date - 1),
  ('0000000b-0000-0000-0000-000000000000', '0000000b-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000b2', current_date - 1);
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('0000000a-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-0000000000f7',
   '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3', 'support', current_date - 1),
  ('0000000b-0000-0000-0000-000000000000', '0000000b-0000-0000-0000-0000000000f7',
   '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2', 'support', current_date - 1);

insert into public.billing_customers (id, space_id, user_id, email) values
  ('0000000a-0000-0000-0000-0000000000c1', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'a1@example.test'),
  ('0000000b-0000-0000-0000-0000000000c1', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'b1@example.test');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('0000000a-0000-0000-0000-0000000000c2', '0000000a-0000-0000-0000-000000000000', 'Plan A', 500000, 10),
  ('0000000b-0000-0000-0000-0000000000c2', '0000000b-0000-0000-0000-000000000000', 'Plan B', 500000, 10);
insert into public.subscriptions (id, space_id, user_id, plan_id) values
  ('0000000a-0000-0000-0000-0000000000c3', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '0000000a-0000-0000-0000-0000000000c2'),
  ('0000000b-0000-0000-0000-0000000000c3', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '0000000b-0000-0000-0000-0000000000c2');
-- PAY-06: a cancellation each.
insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial, days_remaining, amount_kobo, voice_notes) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '0000000a-0000-0000-0000-0000000000c3', now(), now(), true, 0, 0, 0),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '0000000b-0000-0000-0000-0000000000c3', now(), now(), true, 0, 0, 0);
insert into public.invoices (id, space_id, user_id, subscription_id, amount_kobo) values
  ('0000000a-0000-0000-0000-0000000000c4', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '0000000a-0000-0000-0000-0000000000c3', 500000),
  ('0000000b-0000-0000-0000-0000000000c4', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '0000000b-0000-0000-0000-0000000000c3', 500000);
insert into public.payments (id, space_id, user_id, invoice_id, reference, amount_kobo) values
  ('0000000a-0000-0000-0000-0000000000c5', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '0000000a-0000-0000-0000-0000000000c4', 'ref-iso-a', 500000),
  ('0000000b-0000-0000-0000-0000000000c5', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '0000000b-0000-0000-0000-0000000000c4', 'ref-iso-b', 500000);
insert into public.refunds (space_id, payment_id, amount_kobo) values
  ('0000000a-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-0000000000c5', 1000),
  ('0000000b-0000-0000-0000-000000000000', '0000000b-0000-0000-0000-0000000000c5', 1000);

-- D-03: one row per Space in each day-engine table. Ticks need a clock before the cutoff.
select set_config('wmt.test_now', (current_date + time '08:00')::text || '+00', true);
insert into public.free_days (space_id, day, reason) values
  ('0000000a-0000-0000-0000-000000000000', current_date + 30, 'Eid'),
  ('0000000b-0000-0000-0000-000000000000', current_date + 30, 'Eid');
insert into public.leave_days (space_id, user_id, day) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', current_date + 2),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', current_date + 2);
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select space_id, id, owner_id, current_date, true, now(), gen_random_uuid() from public.tasks
   where title in ('Task A', 'Task B') and space_id in (select id from pg_temp.fixture_spaces);
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', current_date - 1, 'perfect', 1, 1, 100),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', current_date - 1, 'perfect', 1, 1, 100);
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 3, 'test', 'iso'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 3, 'test', 'iso');
insert into public.xp_ledger (space_id, user_id, amount, reason, key) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 20, 'test', 'iso'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 20, 'test', 'iso');
insert into public.family_posts (space_id, family_id, author_id, body) values
  ('0000000a-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000a2', 'Hello A'),
  ('0000000b-0000-0000-0000-000000000000', '0000000b-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000b2', 'Hello B');
insert into public.family_nudges (space_id, family_id, from_id, to_id) values
  ('0000000a-0000-0000-0000-000000000000', '0000000a-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-0000000000a3'),
  ('0000000b-0000-0000-0000-000000000000', '0000000b-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000b1');
insert into public.journal_entries (space_id, user_id, day, client_id) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', current_date - 1, gen_random_uuid()),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', current_date - 1, gen_random_uuid());
-- G-02: a season each.
insert into public.seasons (space_id, title, starts_on, ends_on) values
  ('0000000a-0000-0000-0000-000000000000', 'Season A', current_date, current_date + 30),
  ('0000000b-0000-0000-0000-000000000000', 'Season B', current_date, current_date + 30);
-- G-13: a month review each.
insert into public.month_reviews (space_id, user_id, month, worked) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', date_trunc('month', current_date)::date, 'A'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', date_trunc('month', current_date)::date, 'B');
-- G-WR: a weekly review each (private, like the month review).
insert into public.weekly_reviews (space_id, user_id, week, reflection) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '2026-11-02', 'Fixture week'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '2026-11-02', 'Fixture week');
-- COACH: a chat each (private, like the month review).
insert into public.coach_sessions (id, space_id, user_id, month) values
  ('0000000a-0000-0000-0000-00000000c0ac', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', date_trunc('month', current_date)::date),
  ('0000000b-0000-0000-0000-00000000c0ac', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', date_trunc('month', current_date)::date);
insert into public.coach_turns (id, session_id, space_id, user_id, said) values
  ('0000000a-0000-0000-0001-00000000c0ac', '0000000a-0000-0000-0000-00000000c0ac', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'Fixture words'),
  ('0000000b-0000-0000-0001-00000000c0ac', '0000000b-0000-0000-0000-00000000c0ac', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'Fixture words');
-- G-06: a certificate each (codes made up for the test).
insert into public.certificates (space_id, user_id, kind, subject, title, code) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'belt', 'yellow', 'Yellow belt', 'WMT-AAAA-AA'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'belt', 'yellow', 'Yellow belt', 'WMT-BBBB-BB');
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'system', 'Test', 'A', 'iso'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'system', 'Test', 'B', 'iso');
insert into public.onboarding (space_id, user_id, step) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 2),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 2);
insert into public.covenant_acceptances (space_id, user_id, version) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'test'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'test');
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a1',
   current_date - 1, 'reflection_note', now() + interval '1 day', 300),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b1',
   current_date - 1, 'reflection_note', now() + interval '1 day', 300);
insert into public.pardon_reviewers (space_id, user_id) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1');
insert into public.pardon_requests (id, space_id, member_id, day, requested_by) values
  ('0000000a-0000-0000-0000-0000000000d1', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', current_date - 1, '00000000-0000-0000-0000-0000000000a2'),
  ('0000000b-0000-0000-0000-0000000000d1', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', current_date - 1, '00000000-0000-0000-0000-0000000000b2');
insert into public.pardon_votes (request_id, space_id, reviewer_id, yes) values
  ('0000000a-0000-0000-0000-0000000000d1', '0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', true),
  ('0000000b-0000-0000-0000-0000000000d1', '0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', true);
insert into public.comeback_plans (space_id, user_id, start_day, end_day, task_ids) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', current_date, current_date + 2, array['0000000a-0000-0000-0000-0000000000a8']::uuid[]),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', current_date, current_date + 2, array['0000000b-0000-0000-0000-0000000000b8']::uuid[]);
insert into public.pauses (space_id, user_id, start_day, end_day) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', current_date + 40, current_date + 46),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', current_date + 40, current_date + 46);
-- PAUSE-REQUEST: a request to pause, in each Space.
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', current_date + 60, current_date + 62, true, 'A family wedding out of town this week.'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', current_date + 60, current_date + 62, true, 'A family wedding out of town this week.');
-- CHANGE-REQUEST: a request to delete an action, in each Space.
insert into public.action_requests (space_id, user_id, kind, series_id, before, reason) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'delete', gen_random_uuid(), '{"title":"Walk"}', 'My knee is injured, walking is out for now.'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'delete', gen_random_uuid(), '{"title":"Walk"}', 'My knee is injured, walking is out for now.');
-- UNDO-MISS: a missed day an admin undid, in each Space.
insert into public.missed_day_undos (space_id, user_id, day) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', current_date - 3),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', current_date - 3);
-- DEACTIVATE: a member who was away and came back, in each Space.
insert into public.member_deactivations (space_id, user_id, reason, deactivated_at, from_day, reactivated_at, until_day) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'Asked for a break.', now() - interval '90 days', current_date - 90, now() - interval '80 days', current_date - 80),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'Asked for a break.', now() - interval '90 days', current_date - 90, now() - interval '80 days', current_date - 80);
insert into public.support_plans (space_id, user_id) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1');
select set_config('wmt.test_now', '', true);

-- F-13: each Space has its own switch.
insert into public.feature_flags (space_id, key, enabled, reason) values
  ('0000000a-0000-0000-0000-000000000000', 'file_uploads', true, 'test fixture'),
  ('0000000b-0000-0000-0000-000000000000', 'file_uploads', true, 'test fixture');

insert into public.audit_log (space_id, action) values
  ('0000000a-0000-0000-0000-000000000000', 'test.fixture'),
  ('0000000b-0000-0000-0000-000000000000', 'test.fixture');

-- AUD-06: each Space has its own nightly check with Paystack.
insert into public.payment_reconciliations (space_id, window_from, window_to, paystack_count, wmt_count, ok) values
  ('0000000a-0000-0000-0000-000000000000', now() - interval '1 day', now(), 0, 0, true),
  ('0000000b-0000-0000-0000-000000000000', now() - interval '1 day', now(), 0, 0, true);

-- G-07: each Space has its own course, schedule, lesson, log, break and milestone.
insert into public.learn_courses (space_id, user_id, title, starts_on)
select space_id, user_id, 'Course isolation', current_date from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.learn_schedules (space_id, user_id, course_id, effective_on, frequency, weekdays, target_minutes, due_time)
select space_id, user_id, id, current_date, 1, array[1], 30, time '21:00' from public.learn_courses
where space_id in (select id from pg_temp.fixture_spaces);
insert into public.learn_lessons (space_id, user_id, course_id, position, title, study_on)
select space_id, user_id, id, 1, 'Lesson', current_date from public.learn_courses
where space_id in (select id from pg_temp.fixture_spaces);
insert into public.learn_study_days (space_id, user_id, course_id, study_on, minutes)
select space_id, user_id, id, current_date, 15 from public.learn_courses
where space_id in (select id from pg_temp.fixture_spaces);
insert into public.learn_breaks (space_id, user_id, course_id, starts_on, ends_on)
select space_id, user_id, id, current_date + 2, current_date + 4 from public.learn_courses
where space_id in (select id from pg_temp.fixture_spaces);
insert into public.learn_milestones (space_id, user_id, course_id, title, due_on)
select space_id, user_id, id, 'Project', current_date + 8 from public.learn_courses
where space_id in (select id from pg_temp.fixture_spaces);

-- G-08: two independent circles with private logs and circle activity.
insert into public.quran_circles (space_id,name)
select space_id,'Hifdh circle' from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_profiles (space_id,user_id,reader_page,reader_ayah,reader_bookmarks)
select space_id,user_id,1,'1:1','{"1:1":1}'::jsonb from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_reading_days (space_id,user_id,day,pages)
select space_id,user_id,current_date,10 from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_revision_ayahs (space_id,user_id,ayah_key,page)
select space_id,user_id,'1:1',1 from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_hifdh_logs (id,space_id,user_id,day,portion,units,unit,firmness)
select gen_random_uuid(),space_id,user_id,current_date,'A portion',4,'ayat',3 from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_focus_sessions (id,space_id,user_id,started_at,ended_at,mode,goal,verses,pages,seconds,reached,khatm_page)
select gen_random_uuid(),space_id,user_id,now(),now(),'verses',10,10,1,0,true,2 from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_focus_notes (space_id,user_id,ayah,body)
select space_id,user_id,'1:1','Private note' from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
-- FOCUS-NIGHT: tonight's Al-Mulk for each owner, and how far she has read. quran_reading_marks has
-- no space_id, so rows_in_space can't see it: its own checks below use these fixed ids.
insert into public.quran_readings (id,space_id,owner_id,kind,from_ayah,to_ayah,starts_on,position)
select md5('space-isolation:quran-reading:' || space_id)::uuid,space_id,user_id,'night',
       (select n from private.quran_ayahs where surah = 67 and ayah = 1),
       (select n from private.quran_ayahs where surah = 67 and ayah = 30),current_date,1
from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_reading_marks (reading_id,user_id,day,upto_ayah)
select r.id,r.owner_id,current_date,r.from_ayah + 9 from public.quran_readings r
where r.space_id in (select id from pg_temp.fixture_spaces);
-- FOCUS-CHALLENGES: who reads it (here, the owner herself).
insert into public.quran_reading_people (reading_id,space_id,user_id,invited_by,joined_on)
select r.id,r.space_id,r.owner_id,r.owner_id,current_date from public.quran_readings r
where r.space_id in (select id from pg_temp.fixture_spaces);
-- RAMADAN: a juz for each owner, on the same reading (rows_in_space needs one row in each Space table).
insert into public.quran_khatm_juz (reading_id,space_id,user_id,juz,taken_on,upto_page)
select r.id,r.space_id,r.owner_id,1,current_date,0 from public.quran_readings r
where r.space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_circle_members (circle_id,space_id,user_id,status,role,joined_on)
select c.id,m.space_id,m.user_id,'active',
  case m.role when 'owner' then 'facilitator' else 'checker' end,current_date
from public.memberships m join public.quran_circles c on c.space_id = m.space_id
where m.role in ('owner','member') and m.space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_recitations (circle_id,space_id,member_id,checker_id,portion)
select f.circle_id,f.space_id,f.user_id,k.user_id,'A portion'
from public.quran_circle_members f join public.quran_circle_members k using (circle_id)
where f.role = 'facilitator' and k.role = 'checker' and f.space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_meetings (circle_id,space_id,title,starts_at)
select id,space_id,'Practice meeting',now() from public.quran_circles
where space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_attendance (meeting_id,circle_id,space_id,user_id)
select mt.id,mt.circle_id,mt.space_id,m.user_id from public.quran_meetings mt
join public.quran_circle_members m using (circle_id)
where m.role = 'facilitator' and mt.space_id in (select id from pg_temp.fixture_spaces);
insert into public.quran_peer_notes (circle_id,space_id,sender_id,recipient_id,kind,body)
select member.circle_id,member.space_id,member.user_id,checker.user_id,'encouragement','Keep practising'
from public.quran_circle_members member join public.quran_circle_members checker using (circle_id)
where member.role = 'facilitator' and checker.role = 'checker' and member.space_id in (select id from pg_temp.fixture_spaces);

-- D-20: a request for more time each.
insert into public.extension_requests (space_id, user_id, kind, subscription_id, reason, deadline) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'renewal', '0000000a-0000-0000-0000-0000000000c3', 'Fixture reason', now() + interval '1 day'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'renewal', '0000000b-0000-0000-0000-0000000000c3', 'Fixture reason', now() + interval '1 day');
-- MG-04: a "Move me" request each (as the mover would see them; Space B's can't exist in
-- production, since only WMT had an old app, but the row proves the policy).
insert into public.move_requests (space_id, user_id) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1');
-- D-21: an "I slept off" use each.
insert into public.slept_off_uses (space_id, user_id, day, month, used_at, open_until) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '2027-03-10', '2027-03-01', '2027-03-11 08:00+00', '2027-03-11 22:00+00'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '2027-03-10', '2027-03-01', '2027-03-11 08:00+00', '2027-03-11 22:00+00');
-- INVITE-1: the owner's friend code, and a member she invited, in each Space.
insert into public.friend_codes (space_id, user_id, code) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'AAAAAAAA'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'BBBBBBBB');
insert into public.friend_invites (space_id, inviter_id, invitee_id) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000a2'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');
-- CARD-02: a goal for the year each.
insert into public.year_goals (space_id, user_id, year, position, pillar, title) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 2027, 1, 'faith', 'Fixture year goal'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 2027, 1, 'faith', 'Fixture year goal');
-- G-05: a reward and a redemption each.
insert into public.shop_rewards (id, space_id, name, coins) values
  ('0000000a-0000-0000-0000-000000000905', '0000000a-0000-0000-0000-000000000000', 'Fixture reward', 1000),
  ('0000000b-0000-0000-0000-000000000905', '0000000b-0000-0000-0000-000000000000', 'Fixture reward', 1000);
insert into public.shop_redemptions (space_id, user_id, reward_id, reward_name, coins, month) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', '0000000a-0000-0000-0000-000000000905', 'Fixture reward', 1000, '2027-03-01'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', '0000000b-0000-0000-0000-000000000905', 'Fixture reward', 1000, '2027-03-01');
-- MT-04: a platform plan each.
insert into public.space_platform_plans (space_id, plan_key) values
  ('0000000a-0000-0000-0000-000000000000', 'starter'),
  ('0000000b-0000-0000-0000-000000000000', 'starter');
-- MT-03: a bank account, a payout and what it covers each.
insert into public.space_payout_accounts (space_id, bank_name, account_name, account_last4, recipient_code, usable_from) values
  ('0000000a-0000-0000-0000-000000000000', 'Test Bank', 'Space A', '0001', 'RCP_spacea01', now()),
  ('0000000b-0000-0000-0000-000000000000', 'Test Bank', 'Space B', '0002', 'RCP_spaceb01', now());
insert into public.space_payouts (space_id, amount_kobo, prepared_by)
select space_id, 1000, user_id from public.memberships where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.space_payout_items (payout_id, space_id, payment_id, amount_kobo)
select o.id, o.space_id, p.id, 1000 from public.space_payouts o
join lateral (select id from public.payments where space_id = o.space_id limit 1) p on true
where o.space_id in (select id from pg_temp.fixture_spaces);
-- Dec-58: a problem report each.
insert into public.problem_reports (space_id, user_id, message, screen) values
  ('0000000a-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'Fixture problem', '/today'),
  ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'Fixture problem', '/today');

-- G-09: personal money is independent per Space, including preserved legacy rows.
insert into public.money_entries (id,space_id,user_id,kind,amount_kobo,category,entry_on)
select gen_random_uuid(),space_id,user_id,'income',100000,'Salary',current_date from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.money_months (space_id,user_id,month,budget_kobo)
select space_id,user_id,date_trunc('month',current_date::timestamp)::date,60000 from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.money_budget_items (space_id,user_id,month,category,amount_kobo)
select space_id,user_id,month,'Food',30000 from public.money_months
where space_id in (select id from pg_temp.fixture_spaces);
insert into public.money_goals (id,space_id,user_id,kind,title,target_kobo)
select gen_random_uuid(),space_id,user_id,'saving','Emergency fund',100000 from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);
insert into public.money_legacy_rows (space_id,user_id,source_table,source_id,payload)
select space_id,user_id,'fin_accounts',gen_random_uuid(),'{}'::jsonb from public.memberships
where role = 'owner' and space_id in (select id from pg_temp.fixture_spaces);

-- Test helpers -------------------------------------------------------------------

create schema tests;
grant usage on schema tests to authenticated, anon;

create function tests.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

create function tests.act_as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  execute 'set local role anon';
end $$;

-- Rows the current user can see in p_space, for every table in public that has
-- a space_id column and that the current role may select from. Runs as the
-- caller, so RLS applies. New Space tables are covered without editing this test.
create function tests.rows_in_space(p_space uuid)
returns table (tbl text, n bigint)
language plpgsql as $$
declare r record;
begin
  for r in
    select c.relname
      from pg_catalog.pg_class c
      join pg_catalog.pg_namespace ns on ns.oid = c.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attname = 'space_id' and not a.attisdropped
     where ns.nspname = 'public' and c.relkind in ('r', 'p')
       and has_table_privilege(c.oid, 'select')
     order by c.relname
  loop
    tbl := r.relname;
    execute format('select count(*) from public.%I where space_id = $1', r.relname) into n using p_space;
    return next;
  end loop;
end $$;

grant execute on all functions in schema tests to authenticated, anon;

-- a1, owner of Space A ---------------------------------------------------------------
update public.platform_flags set enabled = true where key = 'owner_settings';
select tests.act_as('00000000-0000-0000-0000-0000000000a1');

select is_empty(
  $$ select tbl from tests.rows_in_space('0000000a-0000-0000-0000-000000000000') where n = 0 $$,
  'A owner sees their own rows in every Space table (the fixtures are real)');
select is_empty(
  $$ select tbl from tests.rows_in_space('0000000b-0000-0000-0000-000000000000') where n > 0 $$,
  'A owner sees no Space B rows in any Space table');
select results_eq(
  $$ select id from public.spaces $$,
  $$ values ('0000000a-0000-0000-0000-000000000000'::uuid) $$,
  'A owner sees only Space A in spaces');
select is_empty(
  $$ select id from public.profiles
      where id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2') $$,
  'A owner cannot read the profiles of Space B members');
select ok(
  not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-0000000000a2'),
  'names in Space A come from functions, not from the profile row');
select is(private.is_member('0000000b-0000-0000-0000-000000000000'), false,
  'is_member(B) is false for A owner');
select is(private.has_role('0000000b-0000-0000-0000-000000000000',
            '{owner,admin,mentor,moderator,member}'), false,
  'has_role(B, any role) is false for A owner');

select is_empty(
  $$ select reader_page, reader_ayah, reader_bookmarks from public.quran_profiles
       where space_id = '0000000b-0000-0000-0000-000000000000' $$,
  'A owner cannot read the last place or bookmarks of Space B members');
select is((select count(*) from public.quran_reading_marks
            where reading_id = md5('space-isolation:quran-reading:0000000a-0000-0000-0000-000000000000')::uuid),
  1::bigint, 'A owner sees how far she has read tonight');
select is((select count(*) from public.quran_reading_marks
            where reading_id = md5('space-isolation:quran-reading:0000000b-0000-0000-0000-000000000000')::uuid),
  0::bigint, 'A owner cannot see how far the Space B owner has read');

-- Writes into Space B: filtered out by RLS (updates) or refused (the rest).
-- AUD2-07: nobody signed in updates space_settings directly; owners go through save_owner_settings.
select throws_ok(
  $$ update public.space_settings set lock_time = '20:00'
      where space_id = '0000000b-0000-0000-0000-000000000000' $$,
  '42501', null, 'A owner cannot change Space B settings');
select throws_ok(
  $$ update public.memberships set status = 'removed'
      where space_id = '0000000b-0000-0000-0000-000000000000' $$, '42501', null,
  'A owner cannot change Space B memberships');
select throws_ok(
  $$ update public.invites set revoked_at = now()
      where space_id = '0000000b-0000-0000-0000-000000000000' $$, '42501', null,
  'A owner cannot revoke Space B invites');
select is_empty(
  $$ update public.profiles set first_name = 'Hacked'
      where id = '00000000-0000-0000-0000-0000000000b2' returning 1 $$,
  'A owner cannot edit a Space B member''s profile');
select throws_ok(
  $$ insert into public.invites (space_id, role)
     values ('0000000b-0000-0000-0000-000000000000', 'admin') $$,
  '42501', null, 'A owner cannot create an invite to Space B');
select throws_ok(
  $$ insert into public.memberships (space_id, user_id)
     values ('0000000b-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1') $$,
  '42501', null, 'A owner cannot add themselves to Space B');
select throws_ok(
  $$ delete from public.memberships where space_id = '0000000b-0000-0000-0000-000000000000' $$,
  '42501', null, 'A owner cannot delete Space B memberships');
select throws_ok(
  $$ delete from public.spaces where id = '0000000b-0000-0000-0000-000000000000' $$,
  '42501', null, 'A owner cannot delete Space B');
select throws_ok(
  $$ update public.spaces set name = 'Taken' where id = '0000000b-0000-0000-0000-000000000000' $$,
  '42501', null, 'A owner cannot rename Space B');
select throws_ok(
  $$ insert into public.audit_log (space_id, action)
     values ('0000000b-0000-0000-0000-000000000000', 'forged') $$,
  '42501', null, 'A owner cannot write to the audit log');
select throws_ok(
  $$ select public.set_task_done('0000000b-0000-0000-0000-0000000000b8', current_date, true, gen_random_uuid()) $$,
  '42501', null, 'A owner cannot tick a Space B member''s action');

-- What A owner may do in their own Space (the policies are not just "deny all").
-- AUD2-07: not her own Space's settings directly either; that goes through save_owner_settings
-- (behind the owner settings switch), tested in aud2_07_owner_settings_only.test.sql.
select throws_ok(
  $$ update public.space_settings set lock_time = '22:00'
      where space_id = '0000000a-0000-0000-0000-000000000000' $$,
  '42501', null, 'AUD2-07: A owner cannot change Space A settings directly through the data API');
select ok(
  not exists (select 1 from public.audit_log
               where space_id = '0000000a-0000-0000-0000-000000000000'
                 and action = 'space_settings.update'),
  'AUD2-07: so no settings change was made or logged');
select lives_ok(
  $$ select public.make_space_invite('0000000a-0000-0000-0000-000000000000', 10, 7) $$,
  'A owner can create a Space A invite');

-- b1, owner of Space B: the same isolation the other way round -----------------------
reset role;
select tests.act_as('00000000-0000-0000-0000-0000000000b1');

select is_empty(
  $$ select tbl from tests.rows_in_space('0000000a-0000-0000-0000-000000000000') where n > 0 $$,
  'B owner sees no Space A rows in any Space table');
select results_eq(
  $$ select id from public.spaces $$,
  $$ values ('0000000b-0000-0000-0000-000000000000'::uuid) $$,
  'B owner sees only Space B in spaces');
select is((select count(*) from public.quran_reading_marks
            where reading_id = md5('space-isolation:quran-reading:0000000a-0000-0000-0000-000000000000')::uuid),
  0::bigint, 'B owner cannot see how far the Space A owner has read');

-- Space B is untouched (checked as postgres, without RLS) ----------------------------
reset role;

select is((select lock_time from public.space_settings
            where space_id = '0000000b-0000-0000-0000-000000000000'), '23:00'::time,
  'Space B lock time is unchanged');
select is((select count(*) from public.memberships
            where space_id = '0000000b-0000-0000-0000-000000000000' and role = 'admin'), 0::bigint,
  'Space B memberships are unchanged');
select is((select count(*) from public.invites
            where space_id = '0000000b-0000-0000-0000-000000000000' and revoked_at is not null), 0::bigint,
  'Space B invites are unchanged');
select is((select first_name from public.profiles where id = '00000000-0000-0000-0000-0000000000b2'), null,
  'Space B member''s profile is unchanged');

-- a2, plain member of Space A --------------------------------------------------------
select tests.act_as('00000000-0000-0000-0000-0000000000a2');

select throws_ok(
  $$ update public.space_settings set lock_time = '21:00'
      where space_id = '0000000a-0000-0000-0000-000000000000' $$,
  '42501', null, 'a member cannot change their Space''s settings');
select throws_ok(
  $$ insert into public.invites (space_id) values ('0000000a-0000-0000-0000-000000000000') $$,
  '42501', null, 'a member cannot create invites');
select is_empty($$ select id from public.invites $$, 'a member cannot see invites');
select is_empty($$ select id from public.audit_log $$, 'a member cannot read the audit log');
select results_eq(
  $$ update public.profiles set first_name = 'Amina'
      where id = '00000000-0000-0000-0000-0000000000a2' returning first_name $$,
  $$ values ('Amina'::text) $$,
  'a member can edit their own profile');

-- a3, admin of Space A: never roles (A-07) or ownership -----------------------------
reset role;
select tests.act_as('00000000-0000-0000-0000-0000000000a3');

select throws_ok(
  $$ update public.memberships set role = 'moderator'
      where user_id = '00000000-0000-0000-0000-0000000000a2'
        and space_id = '0000000a-0000-0000-0000-000000000000' $$,
  '42501', null, 'an admin cannot change a member''s role (A-07: owner only, through set_member_role)');
select throws_ok(
  $$ update public.memberships set role = 'owner'
      where user_id = '00000000-0000-0000-0000-0000000000a2'
        and space_id = '0000000a-0000-0000-0000-000000000000' $$,
  '42501', null, 'an admin cannot make anyone owner');
select throws_ok(
  $$ update public.memberships set status = 'removed'
      where user_id = '00000000-0000-0000-0000-0000000000a1' $$, '42501', null,
  'an admin cannot change the owner''s membership');
select throws_ok(
  $$ update public.space_settings set lock_time = '21:00'
      where space_id = '0000000a-0000-0000-0000-000000000000' $$,
  '42501', null, 'an admin cannot change the rules (owner only, 01 5.3, and only through save_owner_settings)');

-- x: signed in, in no Space ----------------------------------------------------------
reset role;
select tests.act_as('00000000-0000-0000-0000-0000000000ff');

select is_empty(
  $$ select tbl from tests.rows_in_space('0000000a-0000-0000-0000-000000000000') where n > 0
     union all
     select tbl from tests.rows_in_space('0000000b-0000-0000-0000-000000000000') where n > 0 $$,
  'someone in no Space sees no Space rows');
select results_eq(
  $$ select id from public.profiles $$,
  $$ values ('00000000-0000-0000-0000-0000000000ff'::uuid) $$,
  'someone in no Space sees only their own profile');

-- anon: nothing at all ---------------------------------------------------------------
reset role;
select tests.act_as_anon();

select throws_ok($$ select 1 from public.spaces $$, '42501', null, 'anon cannot read spaces');
select throws_ok($$ select 1 from public.profiles $$, '42501', null, 'anon cannot read profiles');
select throws_ok(
  $$ select private.is_member('0000000a-0000-0000-0000-000000000000') $$,
  '42501', null, 'anon cannot call the policy helpers');

-- audit_log is append-only, even for the table owner ---------------------------------
reset role;

select throws_ok(
  $$ update public.audit_log set action = 'edited' $$,
  '42501', null, 'audit_log rows cannot be changed');

select ok(not exists (
  select 1 from unnest(array['community_posts','community_replies','community_reactions','community_reports','community_preferences']) t
    where has_table_privilege('authenticated','public.'||t,'select')
),'Community raw rows are private; member-facing RPCs project active Space and family data');
-- G-14: site registration data is not visible to any authenticated member or Space owner.
select ok(not has_table_privilege('authenticated','public.website_registrations','select'),
  'Website registrations cannot be selected from any Space by members');

select * from finish();
rollback;
