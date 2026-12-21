-- EXCUSED-PRIVATE (Fable audit H1, 21 Dec): EXCUSED-2 promised "nothing stored or shown to anyone else says she
-- was excused", but two things did:
--   * tasks.excused: the owner, admins and consenting family can read her tasks (tasks_select), every column.
--   * day_results.tasks_total / tasks_done: a set-aside action leaves the day's total, so a run of days whose
--     total drops by exactly her marked actions shows her period. Family and admins can read her day_results.
-- Fix: members (the authenticated role) may no longer read those three columns at all. Every count and score is
-- made by definer functions, which keep full access; the app reads only day, status and pct from day_results,
-- and a sister reads her own marked actions through my_excused_actions(). Her % stays as it was: it is the share
-- of the actions that count that day, which says nothing about why.
-- A column added to tasks or day_results later is not readable by members until granted (the guard test lists them).

do $$
declare
  cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'tasks' and column_name <> 'excused';
  revoke select on public.tasks from authenticated;
  execute format('grant select (%s) on public.tasks to authenticated', cols);

  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'day_results' and column_name not in ('tasks_total', 'tasks_done');
  revoke select on public.day_results from authenticated;
  execute format('grant select (%s) on public.day_results to authenticated', cols);
end $$;

-- A sister's own marked actions, for her goal editor. Nobody else's: it reads only the caller's tasks.
create function public.my_excused_actions()
returns setof uuid
language sql
stable security definer
set search_path = ''
as $$
  select t.id from public.tasks t
   where t.owner_id = private.current_user_id() and t.excused and t.effective_to is null
$$;
revoke all on function public.my_excused_actions() from public, anon;
grant execute on function public.my_excused_actions() to authenticated;
