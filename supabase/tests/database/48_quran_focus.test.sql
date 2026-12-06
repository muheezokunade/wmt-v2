begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-000000007601', 'reader-user@example.test'),
  ('00000000-0000-0000-0000-000000007602', 'reader-other@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-000000007603', 'reader-test', 'Reader test');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('00000000-0000-0000-0000-000000007603', 'Africa/Lagos', false);
insert into public.memberships (space_id, user_id) values
  ('00000000-0000-0000-0000-000000007603', '00000000-0000-0000-0000-000000007601'),
  ('00000000-0000-0000-0000-000000007603', '00000000-0000-0000-0000-000000007602');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('00000000-0000-0000-0000-000000007604', '00000000-0000-0000-0000-000000007603',
   '00000000-0000-0000-0000-000000007601', '2026-12-01', 'faith', 'Read Qur’an', 20, 'pages');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  ('00000000-0000-0000-0000-000000007605', '00000000-0000-0000-0000-000000007603',
   '00000000-0000-0000-0000-000000007601', '00000000-0000-0000-0000-000000007604',
   '00000000-0000-0000-0000-000000007606', 'Read a page', '2026-12-01');

select set_config('wmt.test_now', '2026-12-07T12:00:00Z', true);
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds) values
  ('00000000-0000-0000-0000-000000007603', '00000000-0000-0000-0000-000000007602',
  '00000000-0000-0000-0000-000000007602', '2026-12-05', 'reflection_note', '2026-12-06 08:00+00', 300);
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007601","role":"authenticated"}', true);
set local role authenticated;

select public.link_quran_reader_action('00000000-0000-0000-0000-000000007603', '00000000-0000-0000-0000-000000007606');

create function pg_temp.finish_focus(p_id integer, p_page integer, p_goal integer default 10)
returns public.quran_focus_sessions language sql as $$
  select public.finish_quran_focus('00000000-0000-0000-0000-000000007603',
    ('00000000-0000-0000-0000-00000000' || p_id)::uuid,
    private.rules_now() - interval '2 minutes', 'verses', p_goal, 10, 1, 0, p_page)
$$;
grant execute on function pg_temp.finish_focus(integer, integer, integer) to authenticated;

select results_eq('select reached, seconds, khatm_page from pg_temp.finish_focus(7607, 1)',
  'values (true,120,2)', 'Ten verses reach the goal, advance the khatm and record time');
select is((select pages from public.quran_reading_days), 1, 'The session adds the covered page to the reading day');
select is((select done from public.task_days), true, 'The linked action is ticked');
select is((pg_temp.finish_focus(7607, 1)).khatm_page, 2, 'A retry returns the original result');
select is((select pages from public.quran_reading_days), 1, 'Retry does not log pages again');

select public.save_quran_focus_note('00000000-0000-0000-0000-000000007603', '1:1', 'A private reflection');
select is((select body from public.quran_focus_notes), 'A private reflection', 'The member can read their own note');
select is(jsonb_array_length(public.export_my_data()->'quran_focus_sessions'), 1, 'Own sessions appear in the export');
select is(jsonb_array_length(public.export_my_data()->'quran_focus_notes'), 1, 'Own notes appear in the export');

select is_empty('select id from public.xp_ledger', 'Dec-51: a completed Focus goal does not award XP');
reset role;
select is_empty($$select rule from public.reward_rules where space_id = '00000000-0000-0000-0000-000000007603' and rule = 'quran_focus_session'$$, 'Dec-51 does not seed a Focus reward rule');
select private.award_xp('00000000-0000-0000-0000-000000007603', '00000000-0000-0000-0000-000000007601',
  'quiet_check', 'focus-fixture:quiet');
set local role authenticated;
select is((pg_temp.finish_focus(7608, 2)).verses, 10, 'A second session still records its verses');
select is((select sum(amount)::integer from public.xp_ledger), 10, 'Focus does not change the normal reward total');

select set_config('wmt.test_now', '2026-12-08T22:30:00Z', true);
select is((pg_temp.finish_focus(7611, 3)).khatm_page, 4, 'A session after the lock advances the reader');
select is_empty($$select task_id from public.task_days where day = '2026-12-08'$$, 'After 11pm Lagos time the action stays unticked');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000007602","role":"authenticated"}', true);
select set_config('wmt.test_now', '2026-12-09T12:00:00Z', true);
select is_empty('select id from public.quran_focus_sessions', 'Same-Space peers cannot read sessions');
select is_empty('select id from public.quran_focus_notes', 'Same-Space peers cannot read private notes');
select is((pg_temp.finish_focus(7612, 1)).khatm_page, 2, 'Overdue items leave personal reading available');

select * from finish();
rollback;
