-- SLOW-LIST: real arguments for the calls that matter most, where made-up ones stop at a check (read by time.sql).
-- Member: Member 2 (a sister, in a family, with a buddy). Admin: the owner. "other" is Member 1, in another family;
-- "misser" is Member 10, who missed 10 January; "newcomer" joined yesterday and has no family yet.
create temp table o (fn text, who text, sql text);
insert into o
select f, w, format(s, i.space, i.member, i.other, i.family, i.goal, i.task, i.task_undone, i.other_family, i.newcomer, i.misser)
from perf.ids i, (values
  -- Member: ticking, goals, family, reports.
  ('set_task_done', 'member', $$select public.set_task_done(%7$L::uuid, '2027-01-20', true, gen_random_uuid(), '2027-01-20 21:00+01', '2027-01-20 21:00+01')$$),
  ('save_goal', 'member', $$select public.save_goal(jsonb_build_object('id', '', 'space_id', %1$L, 'month', '2027-02-01', 'pillar', 'faith',
      'title', 'Read Qur''an every day', 'why', '', 'target_value', 28, 'target_unit', 'days',
      'actions', jsonb_build_array(jsonb_build_object('id', '', 'title', 'Read 2 pages of Qur''an', 'schedule', 'daily', 'days', null,
        'anchor', 'after_fajr', 'at_time', '', 'must', false, 'amount', 1))))$$),
  ('add_goal_actions', 'member', $$select public.add_goal_actions(%5$L::uuid, jsonb_build_array(jsonb_build_object('id', '', 'title', 'Walk 20 minutes',
      'schedule', 'daily', 'days', null, 'anchor', 'after_asr', 'at_time', '', 'must', false, 'amount', 1)))$$),
  ('nudge_family_member', 'member', $$select public.nudge_family_member(%1$L::uuid, (select user_id from public.buddy_family_members
      where family_id = %4$L::uuid and user_id <> %2$L::uuid limit 1))$$),
  ('report_problem', 'member', $$select public.report_problem(%1$L::uuid, 'Made-up report for the timing run', 'today', 'perf')$$),
  ('request_pause', 'member', $$select public.request_pause(%1$L::uuid, '2027-01-22', '2027-01-24', true, '{}'::uuid[], 'Made-up reason for the timing run', null)$$),
  ('save_push_subscription', 'member', $$select public.save_push_subscription('https://push.invalid/perf', 'made-up-key', 'made-up-auth', 'perf')$$),
  ('save_year_goals', 'member', $$select public.save_year_goals(%1$L::uuid, 2027, '[]'::jsonb)$$),
  ('set_action_time', 'member', $$select public.set_action_time(%6$L::uuid, 'after_fajr', null)$$),
  ('set_action_target', 'member', $$select public.set_action_target(%6$L::uuid, '2 pages')$$),
  ('set_salah_must', 'member', $$select public.set_salah_must(%1$L::uuid, 'fajr', true)$$),
  ('start_excused', 'member', $$select public.start_excused('2027-01-25')$$),
  ('season_standings', 'member', $$select count(*) from public.season_standings('5f300000-0000-4000-8000-000000000001')$$),
  ('season_standings', 'admin', $$select count(*) from public.season_standings('5f300000-0000-4000-8000-000000000001')$$),
  ('book_leave', 'member', $$select public.book_leave(%1$L::uuid, '2027-01-27')$$),
  -- Admin: the lists and the changes made from them.
  ('admin_event_registrations', 'admin', $$select public.admin_event_registrations('goal-setting-night-2027')$$),
  ('deactivate_member', 'admin', $$select public.deactivate_member(%1$L::uuid, %3$L::uuid, 'Made-up reason for the timing run')$$),
  ('create_family', 'admin', $$select public.create_family(%1$L::uuid, 'Made-up family')$$),
  ('add_family_member', 'admin', $$select public.add_family_member(%4$L::uuid, %9$L::uuid)$$),
  ('move_family_member', 'admin', $$select public.move_family_member(%3$L::uuid, %4$L::uuid, 'Made-up reason for the timing run', false)$$),
  ('remove_family_member', 'admin', $$select public.remove_family_member(%8$L::uuid, %3$L::uuid, false)$$),
  ('set_member_role', 'admin', $$select public.set_member_role(%1$L::uuid, %3$L::uuid, 'admin')$$),
  ('undo_missed_day', 'admin', $$select public.undo_missed_day(%1$L::uuid, %10$L::uuid, '2027-01-10', 'Made-up reason for the timing run')$$),
  ('admin_create_pause', 'admin', $$select public.admin_create_pause(%1$L::uuid, %3$L::uuid, '2027-01-22', '2027-01-24', true, '{}'::uuid[], 'Made-up reason for the timing run')$$),
  ('pair_buddies', 'admin', $$select public.pair_buddies(%1$L::uuid, %9$L::uuid, '5f400000-0000-4000-8000-000000000002', '{}'::uuid[])$$)
) v(f, w, s);
update perf.calls c set sql = o.sql from o where split_part(c.name, '(', 1) = o.fn and c.who = o.who;
-- pair_buddies needs both newcomers in one family first: the call does that, then pairs them.
update perf.calls set sql = format($$select public.add_family_member(%1$L::uuid, '5f400000-0000-4000-8000-000000000001'),
  public.add_family_member(%1$L::uuid, '5f400000-0000-4000-8000-000000000002'), %2$s$$, (select family from perf.ids),
  regexp_replace(sql, '^select ', ''))
where split_part(name, '(', 1) = 'pair_buddies' and who = 'admin';
