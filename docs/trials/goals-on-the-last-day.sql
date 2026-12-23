-- Trial only, for reading (Claude 6, 23 Dec). Two changes on top of 20270222420000_goals_carry_on.sql.
-- 1. A goal added on the month's last day: its actions start on the 1st (DEC-29), so "started by the last day" left them
--    behind and the goal arrived in the new month with nothing to tick. The same when the member keeps it by hand.
--    An action that ends as a newer version starts is still copied once: only the newest version counts.
-- 2. One member whose goals can't be copied no longer stops the notifications job, and the copying, for everyone.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) <> length(p_old) then raise exception '% has changed', p_fn; end if;
  execute replace(def, p_old, p_new);
end $$;
select pg_temp.patch('private.carry_goals(uuid,uuid,date,date,date)',
  $o$(t.effective_to is null or t.effective_to >= v_last) and t.effective_from <= v_last;$o$,
  $n$(t.effective_to is null or t.effective_to >= v_last) and t.effective_from <= v_last + 1
       and not exists (select 1 from public.tasks n where n.goal_id = t.goal_id and n.series_id = t.series_id and n.effective_from > t.effective_from and n.effective_from <= v_last + 1);$n$);
select pg_temp.patch('public.confirm_month_plan(uuid,date,jsonb)',
  $o$         and t.effective_from < p_month;$o$,
  $n$         and t.effective_from <= p_month
         and not exists (select 1 from public.tasks n where n.goal_id = t.goal_id and n.series_id = t.series_id and n.effective_from > t.effective_from and n.effective_from <= p_month);$n$);
select pg_temp.patch('private.queue_due_notifications()',
  $o$    v_queued := v_queued + private.carry_month(m.space_id, m.user_id, v_now);$o$,
  $n$    begin
      v_queued := v_queued + private.carry_month(m.space_id, m.user_id, v_now);
    exception when others then
      raise warning 'goals_carry_failed %', sqlstate;   -- no name or id: logs are read by others
    end;$n$);
drop function pg_temp.patch(regprocedure, text, text);
