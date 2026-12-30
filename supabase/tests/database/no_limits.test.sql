-- NO-LIMITS: what a person writes keeps every letter up to 20,000, past that it's refused and never cut, and a notice that
-- quotes an admin's note ends with "…". The short things (titles, names, units, notices, the coach's 1,000) stay short.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(56);

create temp table boxes (tab regclass, con text, col text, most int);
insert into boxes values
  ('public.goals', 'goals_why_check', 'why', 20000),
  ('public.miss_items', 'miss_items_note_check', 'note', 20000),
  ('public.journal_entries', 'journal_entries_gratitude_check', 'gratitude', 20000),
  ('public.journal_entries', 'journal_entries_reflection_check', 'reflection', 20000),
  ('public.family_posts', 'family_posts_body_check', 'body', 20000),
  ('public.community_posts', 'community_posts_body_check', 'body', 20000),
  ('public.community_replies', 'community_replies_body_check', 'body', 20000),
  ('public.community_reports', 'community_reports_reason_check', 'reason', 20000),
  ('public.family_reports', 'family_reports_reason_check', 'reason', 20000),
  ('public.month_reviews', 'month_reviews_worked_check', 'worked', 20000),
  ('public.month_reviews', 'month_reviews_fell_short_check', 'fell_short', 20000),
  ('public.month_reviews', 'month_reviews_change_check', 'change', 20000),
  ('public.weekly_reviews', 'weekly_reviews_reflection_check', 'reflection', 20000),
  ('public.action_requests', 'action_requests_reason_check', 'reason', 20000),
  ('public.action_requests', 'action_requests_note_check', 'note', 20000),
  ('public.pause_requests', 'pause_requests_reason_check', 'reason', 20000),
  ('public.pause_requests', 'pause_requests_note_check', 'note', 20000),
  ('public.pause_requests', 'pause_requests_end_reason_check', 'end_reason', 20000),
  ('public.extension_requests', 'extension_requests_reason_check', 'reason', 20000),
  ('public.extension_requests', 'extension_requests_note_check', 'note', 20000),
  ('public.member_deactivations', 'member_deactivations_reason_check', 'reason', 20000),
  ('private.fee_free', 'fee_free_reason_check', 'reason', 20000),
  ('public.membership_exits', 'membership_exits_settlement_note_check', 'settlement_note', 20000),
  ('public.problem_reports', 'problem_reports_message_check', 'message', 20000),
  ('public.money_entries', 'money_entries_note_check', 'note', 20000),
  ('public.money_months', 'money_months_note_check', 'note', 20000),
  ('public.money_goals', 'money_goals_note_check', 'note', 20000),
  ('public.quran_focus_notes', 'quran_focus_notes_body_check', 'body', 20000),
  ('public.quran_peer_notes', 'quran_peer_notes_body_check', 'body', 20000),
  ('public.quran_recitations', 'quran_recitations_feedback_check', 'feedback', 20000),
  ('public.shop_rewards', 'shop_rewards_description_check', 'description', 20000),
  ('public.shop_redemptions', 'shop_redemptions_note_check', 'note', 20000),
  ('public.store_products', 'store_products_description_check', 'description', 20000),
  ('public.events', 'events_description_check', 'description', 20000),
  ('public.learn_courses', 'learn_courses_provider_check', 'provider', 2000);

-- Runs one of a table's own rules on a made-up row with that many letters in the column (Arabic: two bytes a letter).
create function pg_temp.rule_says(p_tab regclass, p_con text, p_col text, p_letters int) returns boolean language plpgsql as $$
declare
  v_rule text := (select pg_get_expr(conbin, conrelid) from pg_constraint where conrelid = p_tab and conname = p_con);
  v_says boolean;
begin
  execute format('select coalesce((%s), true) from jsonb_populate_record(null::%s, %L::jsonb)', v_rule, p_tab,
                 jsonb_build_object(p_col, repeat('ب', p_letters), 'moved_from_old', false)) into v_says;
  return v_says;
end $$;
select ok(pg_temp.rule_says(tab, con, col, most) and not pg_temp.rule_says(tab, con, col, most + 1),
          format('%s %s: %s letters go in, one more doesn''t', tab, col, most)) from boxes;

-- The short things, as they were. -----------------------------------------------------------------
select ok(not pg_temp.rule_says('public.goals', 'goals_title_check', 'title', 121)
  and not pg_temp.rule_says('public.tasks', 'tasks_title_check', 'title', 121)
  and not pg_temp.rule_says('public.profiles', 'profiles_first_name_check', 'first_name', 41)
  and not pg_temp.rule_says('public.notifications', 'notifications_body_check', 'body', 201)
  and not pg_temp.rule_says('public.notifications', 'notifications_title_check', 'title', 81)
  and not pg_temp.rule_says('public.coach_turns', 'coach_turns_said_check', 'said', 1001), 'titles, names, notices and the coach keep their limits');
select ok(not pg_temp.rule_says('public.pause_requests', 'pause_requests_reason_check', 'reason', 19)
  and not pg_temp.rule_says('public.action_requests', 'action_requests_reason_check', 'reason', 19)
  and not pg_temp.rule_says('public.member_deactivations', 'member_deactivations_reason_check', 'reason', 9), 'and the minimums stay');

-- The functions: no old limit left in any of them. ------------------------------------------------
select is((select string_agg(p.proname, ', ') from pg_proc p
            where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
              and p.prosrc ~ '(reason|note)_too_long' and p.prosrc !~ '> 20000 then raise exception ''(reason|note)_too_long'''), null,
  'every "too long" answer is at 20,000');
select is(private.notice_cut(repeat('a', 200), 200), repeat('a', 200), 'a notice that fits is left alone');
select is(private.notice_cut(repeat('a', 201), 200), repeat('a', 199) || '…', 'a longer one ends with …');
select is(private.notice_cut(null, 200), null, 'and no words stay no words');
select ok(not has_function_privilege('authenticated', 'private.notice_cut(text, integer)', 'execute')
  and not has_function_privilege('anon', 'private.notice_cut(text, integer)', 'execute'), 'members can''t call it');

-- A member writes a lot, through the app's own functions. -----------------------------------------
select set_config('wmt.test_now', '2027-03-31 12:00+00', true);
insert into auth.users (id, email) select ('a6400000-0000-4000-8000-0000000000e' || n)::uuid, 'nolim-' || n || '@example.test' from generate_series(1, 2) n;
update public.profiles set first_name = 'Amina', time_zone = 'Africa/Lagos' where id::text like 'a6400000-%';
insert into public.spaces (id, slug, name) values ('a6400000-0000-4000-8000-0000000000a1', 'no-limits', 'No limits');
insert into public.space_settings (space_id) values ('a6400000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role) values
  ('a6400000-0000-4000-8000-0000000000a1', 'a6400000-0000-4000-8000-0000000000e1', 'owner'),
  ('a6400000-0000-4000-8000-0000000000a1', 'a6400000-0000-4000-8000-0000000000e2', 'member');
insert into public.buddy_families (id, space_id, name) values ('a6400000-0000-4000-8000-0000000000f1', 'a6400000-0000-4000-8000-0000000000a1', 'Ihsan');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('a6400000-0000-4000-8000-0000000000a1', 'a6400000-0000-4000-8000-0000000000f1', 'a6400000-0000-4000-8000-0000000000e2', '2027-03-01');
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, amount_kobo) values
  ('a6400000-0000-4000-8000-0000000000d1', 'a6400000-0000-4000-8000-0000000000a1', 'a6400000-0000-4000-8000-0000000000e2',
   'a6400000-0000-4000-8000-0000000000e2', '2027-03-30', 'donation', '2027-04-02 08:00+00', 500000);
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'a6400000-0000-4000-8000-0000000000e' || n, 'role', 'authenticated', 'aal', 'aal2')::text, true) $$;
create function pg_temp.long(n int) returns text language sql immutable as $$ select repeat('ب', n) $$;

select pg_temp.act_as(2);
set local role authenticated;
select lives_ok($$ select public.post_family_message('a6400000-0000-4000-8000-0000000000a1', pg_temp.long(20000)) $$, 'a family message of 20,000 letters goes');
select throws_ok($$ select public.post_family_message('a6400000-0000-4000-8000-0000000000a1', pg_temp.long(20001)) $$, '23514', null, 'one more is refused, not cut');
select lives_ok($$ select public.save_month_review('a6400000-0000-4000-8000-0000000000a1', '2027-03-01', pg_temp.long(20000), pg_temp.long(1001), null) $$, 'so does a month review');
select throws_ok($$ select public.save_month_review('a6400000-0000-4000-8000-0000000000a1', '2027-03-01', pg_temp.long(20001), null, null) $$, '23514', null, 'one more is refused, and the review saved before stays');
select lives_ok($$ select public.report_problem('a6400000-0000-4000-8000-0000000000a1', pg_temp.long(20000), '/today', '1') $$, 'and a problem report');
select throws_ok($$ select public.report_problem('a6400000-0000-4000-8000-0000000000a1', pg_temp.long(20001), '/today', '1') $$, '23514', null, 'one more is refused');
select throws_ok($$ select public.request_extension('donation', 'a6400000-0000-4000-8000-0000000000d1', pg_temp.long(20001)) $$, '22023', 'reason_too_long', 'a reason past the ceiling says so');
select lives_ok($$ select public.request_extension('donation', 'a6400000-0000-4000-8000-0000000000d1', pg_temp.long(20000)) $$, 'a reason at the ceiling is asked');
select pg_temp.act_as(1);
select lives_ok($$ select public.decide_extension((select id from public.extension_requests where miss_item_id = 'a6400000-0000-4000-8000-0000000000d1'), true, '2027-04-10', pg_temp.long(20000)) $$,
  'and answered with a long note');
reset role;

select is((select char_length(body) from public.family_posts where author_id = 'a6400000-0000-4000-8000-0000000000e2'), 20000, 'the family message is whole');
select is((select array[char_length(worked), char_length(fell_short)] from public.month_reviews where user_id = 'a6400000-0000-4000-8000-0000000000e2'), array[20000, 1001], 'the review is whole');
select is((select char_length(message) from public.problem_reports where user_id = 'a6400000-0000-4000-8000-0000000000e2'), 20000, 'the problem report is whole');
select is((select char_length(note) from public.extension_requests where user_id = 'a6400000-0000-4000-8000-0000000000e2'), 20000, 'the admin''s note is whole');
select ok((select char_length(body) = 200 and body like '%…' from public.notifications
            where user_id = 'a6400000-0000-4000-8000-0000000000e2' and title = 'You have more time'), 'its notice holds 200 letters and ends with …');
select * from finish();
rollback;
