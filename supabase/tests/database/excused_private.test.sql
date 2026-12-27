-- EXCUSED-PRIVATE (Fable audit H1, 21 Dec): nobody but the sister can tell she was excused: members can't read
-- tasks.excused or day_results.tasks_total / tasks_done; she reads her own marks through my_excused_actions().
begin;
select plan(8);

select ok(not has_column_privilege('authenticated', 'public.tasks', 'excused', 'select'), 'EXCUSED-PRIVATE-1: members can''t read tasks.excused');
select ok(not has_column_privilege('authenticated', 'public.day_results', 'tasks_total', 'select'), 'EXCUSED-PRIVATE-2: or a day''s total');
select ok(not has_column_privilege('authenticated', 'public.day_results', 'tasks_done', 'select'), 'EXCUSED-PRIVATE-3: or its count done');
-- PRAYERS-APART (20270222997500): the % is the member's alone now, through my_day_results and admin_day_pcts.
select ok(not has_column_privilege('authenticated', 'public.day_results', 'pct', 'select'), 'EXCUSED-PRIVATE-4: the % is read through the member''s own functions');
select ok(has_column_privilege('authenticated', 'public.tasks', 'title', 'select'), 'EXCUSED-PRIVATE-5: as do the other task columns');
select ok(not has_table_privilege('authenticated', 'public.tasks', 'select'), 'EXCUSED-PRIVATE-6: no table-wide read of tasks');
select is(
  (select array_agg(column_name::text order by column_name) from information_schema.columns c
    where c.table_schema = 'public' and c.table_name in ('tasks', 'day_results')
      and not has_column_privilege('authenticated', format('public.%I', c.table_name), c.column_name, 'select')),
  array['excused', 'must_missed', 'pct', 'tasks_done', 'tasks_total'],
  'EXCUSED-PRIVATE-7: exactly these five are hidden (pct and must_missed since PRAYERS-APART; a new column must be granted on purpose)');
select ok(has_function_privilege('authenticated', 'public.my_excused_actions()', 'execute'), 'EXCUSED-PRIVATE-8: she can read her own marks');

select * from finish();
rollback;
